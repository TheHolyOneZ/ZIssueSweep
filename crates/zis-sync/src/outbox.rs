use std::{sync::Arc, time::Duration};

use zis_github::GhError;
use zis_model::{Action, ErrorKind, ItemId, ItemKind, OpState, OpStatus, RepoId};
use zis_store::OpRow;

use crate::engine::{Engine, EngineEvent, ItemNode};

const SIGNED_OUT_RETRY_MS: i64 = 5 * 60_000;

enum Outcome {
    Done,
    Retry(GhError),
    SignedOut,
    Verify,
    Failed(String),
}

fn classify(e: GhError, idempotent: bool) -> Outcome {
    match e {
        GhError::Timeout { maybe_applied: true } if !idempotent => Outcome::Verify,
        e if e.retryable() || matches!(e, GhError::Deferred { .. } | GhError::Timeout { .. }) => {
            Outcome::Retry(e)
        }
        GhError::Unauthorized => Outcome::SignedOut,
        e => Outcome::Failed(e.to_string()),
    }
}

impl Engine {
    pub(crate) async fn run_outbox(self: Arc<Self>) {
        let _ = self.store.resend_ops_after_restart().await;
        loop {
            let due = self.store.due_ops(20).await.unwrap_or_default();
            for op in due {
                self.execute(op).await;
            }
            let next = self.store.next_op_due().await.ok().flatten();
            let wait = match next {
                Some(at) => (at - zis_store::now_ms()).clamp(50, 60_000) as u64,
                None => 60_000,
            };
            tokio::select! {
                _ = self.shutdown.cancelled() => return,
                _ = self.outbox_wake.notified() => {}
                _ = tokio::time::sleep(Duration::from_millis(wait)) => {}
            }
        }
    }

    pub async fn resume_outbox(&self) {
        let _ = self.store.retry_waiting_ops().await;
        self.outbox_wake.notify_one();
    }

    async fn waits_for_sign_in(&self, repo: RepoId) -> bool {
        let Ok(target) = self.store.repo_target(repo).await else { return false };
        self.store
            .accounts()
            .await
            .is_ok_and(|all| all.iter().any(|a| a.enabled && a.signed_out && a.host == target.host))
    }

    fn emit_op(&self, op: &OpRow, state: OpState, error: Option<String>) {
        let lost_text = match (&op.action, state) {
            (Action::Comment { body, .. }, OpState::Failed) => Some(body.clone()),
            _ => None,
        };
        self.emit(EngineEvent::Op(OpStatus {
            op_id: op.id.clone(),
            kind: op.kind,
            state,
            item_ids: op.item_id.into_iter().collect(),
            error,
            lost_text,
            undo_until: op.undo_until,
            created_at: op.created_at,
        }));
    }

    async fn execute(&self, op: OpRow) {
        let verify = op.state == OpState::Sending;
        let _ = self.store.op_state(op.id.clone(), "sending", None, None).await;
        self.emit_op(&op, OpState::Sending, None);
        let outcome = self.perform(&op, verify).await;
        match outcome {
            Outcome::Done => {
                let _ = self.store.finish_op(op.id.clone(), true, None).await;
                self.emit_op(&op, OpState::Done, None);
                let ids = affected(&op.action);
                if !ids.is_empty() {
                    let _ = self.refresh_items(ids).await;
                }
            }
            Outcome::Retry(e) => {
                if op.attempts >= 8 {
                    let msg = format!("Gave up after several tries: {e}");
                    let _ = self.store.finish_op(op.id.clone(), false, Some(msg.clone())).await;
                    self.emit_op(&op, OpState::Failed, Some(msg));
                    return;
                }
                let backoff = 2_000i64 * 2i64.pow(op.attempts.min(8) as u32);
                let at = e.retry_at().unwrap_or(zis_store::now_ms() + backoff.min(600_000));
                let _ = self.store.op_state(op.id.clone(), "retry", Some(e.to_string()), Some(at)).await;
                self.emit_op(&op, OpState::Pending, Some(e.to_string()));
            }
            Outcome::SignedOut => {
                let msg = "Waiting for you to sign in to GitHub again".to_string();
                let at = zis_store::now_ms() + SIGNED_OUT_RETRY_MS;
                let _ = self.store.op_wait(op.id.clone(), msg.clone(), at).await;
                self.kick();
                self.emit_op(&op, OpState::Pending, Some(msg));
            }
            Outcome::Verify => {
                let _ = self
                    .store
                    .op_state(
                        op.id.clone(),
                        "verify",
                        Some("Checking whether GitHub got it".into()),
                        Some(zis_store::now_ms() + 3000),
                    )
                    .await;
            }
            Outcome::Failed(msg) => {
                let _ = self.store.finish_op(op.id.clone(), false, Some(msg.clone())).await;
                self.emit_op(&op, OpState::Failed, Some(msg));
                let ids = affected(&op.action);
                if !ids.is_empty() {
                    let _ = self.refresh_items(ids).await;
                }
            }
        }
    }

    async fn nodes(&self, ids: &[ItemId]) -> Result<Vec<ItemNode>, Outcome> {
        let mut out = Vec::new();
        for id in ids {
            match self.item_node(*id).await {
                Ok(n) => out.push(n),
                Err(e) => return Err(Outcome::Failed(e.message)),
            }
        }
        Ok(out)
    }

    async fn perform(&self, op: &OpRow, verifying: bool) -> Outcome {
        let ids = affected(&op.action);
        let nodes = match self.nodes(&ids).await {
            Ok(n) => n,
            Err(o) => return o,
        };
        let Some(first) = nodes.first() else { return Outcome::Failed("Nothing to change".into()) };
        let (_, rt) = match self.runtime_for_repo(first.repo_id, op.account_id).await {
            Ok(x) => x,
            Err(e) if e.kind == ErrorKind::NoAccount && self.waits_for_sign_in(first.repo_id).await => {
                return Outcome::SignedOut;
            }
            Err(e) => return Outcome::Failed(e.message),
        };
        let c = &rt.client;
        let cancel = &rt.cancel;
        let res: Result<(), GhError> = match &op.action {
            Action::Comment { item_id, body, .. } => {
                let temp = self.pending_comment_node(*item_id).await;
                if verifying {
                    match c.recent_comments_by(&first.node_id, cancel).await {
                        Ok(comments) => {
                            let since = op.created_at - 60_000;
                            let found = comments.into_iter().any(|cm| {
                                cm.viewer_did_author
                                    && cm.body.trim() == body.trim()
                                    && cm.created_at >= since
                            });
                            if found {
                                if let Some(t) = temp {
                                    let _ = self.store.replace_pending_comment(*item_id, t).await;
                                }
                                return Outcome::Done;
                            }
                        }
                        Err(e) => return classify(e, false),
                    }
                }
                match c.add_comment(&first.node_id, body, cancel).await {
                    Ok(_) => {
                        if let Some(t) = temp {
                            let _ = self.store.replace_pending_comment(*item_id, t).await;
                        }
                        Ok(())
                    }
                    Err(e) => Err(e),
                }
            }
            Action::EditComment { comment_id, body, .. } => c.update_comment(comment_id, body, cancel).await,
            Action::DeleteComment { comment_id, .. } => c.delete_comment(comment_id, cancel).await,
            Action::React { subject_id, content, on, .. } => c.react(subject_id, *content, *on, cancel).await,
            Action::Labels { add, remove, .. } => {
                let mut r = Ok(());
                for n in &nodes {
                    if let Err(e) = c.add_labels(&n.repo_full, n.number, add, cancel).await {
                        r = Err(e);
                        break;
                    }
                    for name in remove {
                        if let Err(e) = c.remove_label(&n.repo_full, n.number, name, cancel).await {
                            r = Err(e);
                            break;
                        }
                    }
                }
                r
            }
            Action::Assignees { add, remove, .. } => {
                let mut r = Ok(());
                for n in &nodes {
                    let add: Vec<String> = add.iter().map(|l| self.resolve_me(l, &rt.login)).collect();
                    let remove: Vec<String> = remove.iter().map(|l| self.resolve_me(l, &rt.login)).collect();
                    if let Err(e) = c.assignees(&n.repo_full, n.number, &add, true, cancel).await {
                        r = Err(e);
                        break;
                    }
                    if let Err(e) = c.assignees(&n.repo_full, n.number, &remove, false, cancel).await {
                        r = Err(e);
                        break;
                    }
                }
                r
            }
            Action::Close { reason, .. } => {
                let mut r = Ok(());
                for n in &nodes {
                    if let Err(e) = c
                        .set_state(&n.node_id, n.kind == ItemKind::Pr, false, Some(reason.graphql()), cancel)
                        .await
                    {
                        r = Err(e);
                        break;
                    }
                }
                r
            }
            Action::Reopen { .. } => {
                let mut r = Ok(());
                for n in &nodes {
                    if let Err(e) = c.set_state(&n.node_id, n.kind == ItemKind::Pr, true, None, cancel).await
                    {
                        r = Err(e);
                        break;
                    }
                }
                r
            }
            Action::EditItem { title, body, .. } => {
                c.edit_text(
                    &first.node_id,
                    first.kind == ItemKind::Pr,
                    title.as_deref(),
                    body.as_deref(),
                    cancel,
                )
                .await
            }
            Action::SetMilestone { milestone_id, .. } => {
                let mut r = Ok(());
                for n in &nodes {
                    if let Err(e) = c
                        .set_milestone(&n.node_id, n.kind == ItemKind::Pr, milestone_id.as_deref(), cancel)
                        .await
                    {
                        r = Err(e);
                        break;
                    }
                }
                r
            }
            Action::SetIssueType { issue_type, .. } => {
                let mut r = Ok(());
                for n in nodes.iter().filter(|n| n.kind == ItemKind::Issue) {
                    if let Err(e) =
                        c.set_issue_type(&n.node_id, issue_type.as_ref().map(|t| t.id.as_str()), cancel).await
                    {
                        r = Err(e);
                        break;
                    }
                }
                r
            }
            Action::SubIssue { add, .. } => match nodes.get(1) {
                Some(child) => c.sub_issue(&first.node_id, &child.node_id, *add, cancel).await,
                None => Err(GhError::Validation("Pick an issue".into())),
            },
            Action::Review { event, body, .. } => c.review(&first.node_id, *event, body, cancel).await,
            Action::Merge { method, expected_head, .. } => {
                c.merge(&first.repo_full, first.number, *method, expected_head, cancel).await
            }
            Action::ReadyForReview { .. } => c.ready_for_review(&first.node_id, cancel).await,
            Action::RequestReviews { logins, .. } => {
                c.request_reviews(&first.repo_full, first.number, logins, cancel).await
            }
            Action::MarkRead { .. }
            | Action::MarkUnread { .. }
            | Action::MarkQueryRead { .. }
            | Action::Snooze { .. }
            | Action::Unsnooze { .. }
            | Action::PlanDay { .. }
            | Action::PlanDays { .. }
            | Action::PlanRemind { .. }
            | Action::PlanRank { .. } => Ok(()),
        };
        let idempotent = !matches!(op.action, Action::Comment { .. } | Action::Review { .. });
        match res {
            Ok(()) => Outcome::Done,
            Err(e) => classify(e, idempotent),
        }
    }

    fn resolve_me(&self, login: &str, me: &str) -> String {
        if login.eq_ignore_ascii_case("@me") || login.eq_ignore_ascii_case("me") {
            me.to_string()
        } else {
            login.trim_start_matches('@').to_string()
        }
    }

    async fn pending_comment_node(&self, item: ItemId) -> Option<String> {
        let detail = self.store.detail(item).await.ok()?;
        detail.comments.into_iter().rev().find(|c| c.pending).map(|c| c.id)
    }
}

pub(crate) fn affected(action: &Action) -> Vec<ItemId> {
    match action {
        Action::Labels { ids, .. }
        | Action::Assignees { ids, .. }
        | Action::Close { ids, .. }
        | Action::Reopen { ids }
        | Action::SetMilestone { ids, .. }
        | Action::SetIssueType { ids, .. }
        | Action::MarkRead { ids }
        | Action::MarkUnread { ids }
        | Action::Snooze { ids, .. }
        | Action::Unsnooze { ids }
        | Action::PlanDay { ids, .. }
        | Action::PlanRemind { ids, .. }
        | Action::PlanRank { ids } => ids.clone(),
        Action::PlanDays { entries } => entries.iter().map(|e| e.item_id).collect(),
        Action::Comment { item_id, .. }
        | Action::EditComment { item_id, .. }
        | Action::DeleteComment { item_id, .. }
        | Action::React { item_id, .. }
        | Action::EditItem { item_id, .. }
        | Action::Review { item_id, .. }
        | Action::Merge { item_id, .. }
        | Action::ReadyForReview { item_id }
        | Action::RequestReviews { item_id, .. } => vec![*item_id],
        Action::SubIssue { parent_id, child_id, .. } => vec![*parent_id, *child_id],
        Action::MarkQueryRead { .. } => Vec::new(),
    }
}
