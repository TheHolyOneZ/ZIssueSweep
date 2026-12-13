use std::{
    collections::{BTreeSet, HashMap},
    sync::Arc,
};

use tokio::sync::broadcast::error::RecvError;
use zis_model::{
    Action, Change, ChangeKind, ChangeReason, ItemAccess, ItemId, ItemKind, Lens, QueryCtx, RuleAction,
    RuleTrigger, Scope,
};
use zis_store::{ChangeSet, Submit};

use crate::engine::{Engine, EngineEvent};

const REMOTE_LIMIT: usize = 25;

impl Engine {
    pub(crate) async fn run_automation(self: Arc<Self>) {
        let mut rx = self.store.subscribe();
        let mut clock = tokio::time::interval(std::time::Duration::from_secs(30));
        clock.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            let set = tokio::select! {
                _ = self.shutdown.cancelled() => return,
                _ = clock.tick() => {
                    self.planning_tick().await;
                    continue;
                }
                r = rx.recv() => r,
            };
            match set {
                Ok(set) => {
                    if set.reason == ChangeReason::Sync && !set.changes.is_empty() {
                        self.apply_rules(&set).await;
                        self.notify(&set).await;
                    }
                }
                Err(RecvError::Lagged(_)) => continue,
                Err(RecvError::Closed) => return,
            }
        }
    }

    pub(crate) async fn apply_rules(&self, set: &ChangeSet) {
        let Ok(rules) = self.store.rules().await else { return };
        let new_items: BTreeSet<ItemId> =
            set.changes.iter().filter(|c| c.kind == ChangeKind::NewItem).map(|c| c.item_id).collect();
        let updated: BTreeSet<ItemId> = set.changes.iter().map(|c| c.item_id).collect();
        for rule in rules.into_iter().filter(|r| r.enabled) {
            let candidates: Vec<ItemId> = match rule.trigger {
                RuleTrigger::NewItem => new_items.iter().copied().collect(),
                RuleTrigger::AnyUpdate => updated.iter().copied().collect(),
            };
            if candidates.is_empty() {
                continue;
            }
            let Ok(matches) = self.store.rule_matches(rule.clone(), candidates).await else { continue };
            if matches.is_empty() {
                continue;
            }
            let ids: Vec<ItemId> = matches.iter().map(|m| m.0).collect();
            let remote = rule.actions.iter().any(RuleAction::is_remote);
            if remote && ids.len() > REMOTE_LIMIT {
                let mut paused = rule.clone();
                paused.enabled = false;
                let _ = self.store.save_rule(paused).await;
                self.emit(EngineEvent::RulePaused {
                    rule_id: rule.id.clone(),
                    rule_name: rule.name.clone(),
                    reason: format!("It would have changed {} items at once, so it was paused", ids.len()),
                });
                continue;
            }
            let access: HashMap<ItemId, ItemAccess> = if remote {
                let items = self.store.summaries(ids.clone()).await.unwrap_or_default();
                items.into_iter().map(|i| (i.id, i.can)).collect()
            } else {
                HashMap::new()
            };
            let allowed = |check: fn(&ItemAccess) -> bool| -> Vec<ItemId> {
                ids.iter().copied().filter(|id| access.get(id).is_some_and(check)).collect()
            };
            for action in &rule.actions {
                let act = match action {
                    RuleAction::MarkRead => Some(Action::MarkRead { ids: ids.clone() }),
                    RuleAction::Snooze { hours } => Some(Action::Snooze {
                        ids: ids.clone(),
                        until: zis_store::now_ms() + hours * 3_600_000,
                    }),
                    RuleAction::AddLabel { name } => Some(Action::Labels {
                        ids: allowed(|c| c.triage),
                        add: vec![name.clone()],
                        remove: vec![],
                    }),
                    RuleAction::Assign { login } => Some(Action::Assignees {
                        ids: allowed(|c| c.triage),
                        add: vec![login.clone()],
                        remove: vec![],
                    }),
                    RuleAction::Close { reason } => {
                        Some(Action::Close { ids: allowed(|c| c.close), reason: *reason })
                    }
                    RuleAction::Plan { in_days, hide } => Some(Action::PlanDay {
                        ids: ids.clone(),
                        day: Some(zis_store::add_days(
                            &zis_store::local_day(zis_store::now_ms()),
                            (*in_days).clamp(0, 365),
                        )),
                        hide: *hide && *in_days > 0,
                    }),
                    RuleAction::Notify => {
                        if let Ok(items) = self.store.summaries(ids.clone()).await {
                            for item in items.iter().take(3) {
                                self.emit(EngineEvent::Notify {
                                    title: format!("{} matched", rule.name),
                                    body: format!("{}#{} {}", item.repo_full_name, item.number, item.title),
                                    item_id: Some(item.id),
                                    section: None,
                                });
                            }
                        }
                        None
                    }
                    RuleAction::MuteRepo => None,
                };
                if let Some(act) = act.filter(|a| !crate::outbox::affected(a).is_empty()) {
                    let undo_ms = if act.is_local() { 0 } else { 30_000 };
                    if self.store.submit(Submit { action: act, account: None, undo_ms }).await.is_ok() {
                        self.outbox_wake.notify_one();
                    }
                }
            }
            let _ = self.store.record_rule_runs(rule.id.clone(), matches, rule.actions.clone()).await;
            self.emit(EngineEvent::RulesFired { rule_id: rule.id, rule_name: rule.name, item_ids: ids });
        }
    }

    async fn notify(&self, set: &ChangeSet) {
        let settings = self.store.settings();
        let candidates: Vec<&Change> = set
            .changes
            .iter()
            .filter(|c| match c.kind {
                ChangeKind::NewItem => settings.notify_new_items,
                ChangeKind::NewComment => settings.notify_comments,
                ChangeKind::ReviewRequested | ChangeKind::ReviewSubmitted | ChangeKind::ChecksFailed => {
                    settings.notify_reviews
                }
                ChangeKind::Assigned => true,
                _ => false,
            })
            .filter(|c| {
                !settings.notify_mentions_only || c.mentions_me || c.kind == ChangeKind::ReviewRequested
            })
            .collect();
        if candidates.is_empty() {
            return;
        }
        let ids: Vec<ItemId> = candidates.iter().map(|c| c.item_id).collect();
        let attention = self
            .store
            .matching(QueryCtx::new(Scope::All, Lens::Inbox, ""), Some(ids), 1000)
            .await
            .unwrap_or_default();
        let visible: Vec<&&Change> = candidates.iter().filter(|c| attention.contains(&c.item_id)).collect();
        if visible.len() > 3 {
            self.emit(EngineEvent::Notify {
                title: format!("{} new updates", visible.len()),
                body: visible
                    .iter()
                    .take(3)
                    .map(|c| format!("{}#{}", short(&c.repo_full_name), c.number))
                    .collect::<Vec<_>>()
                    .join(", "),
                item_id: None,
                section: None,
            });
            return;
        }
        for c in visible {
            let what = if c.item_kind == ItemKind::Pr { "pull request" } else { "issue" };
            let title = match c.kind {
                ChangeKind::NewItem => format!("New {what} in {}", short(&c.repo_full_name)),
                ChangeKind::NewComment => format!(
                    "{} replied on {}#{}",
                    c.actor.as_deref().unwrap_or("Someone"),
                    short(&c.repo_full_name),
                    c.number
                ),
                ChangeKind::ReviewRequested => {
                    format!("Review requested on {}#{}", short(&c.repo_full_name), c.number)
                }
                ChangeKind::ReviewSubmitted => format!(
                    "{} reviewed {}#{}",
                    c.actor.as_deref().unwrap_or("Someone"),
                    short(&c.repo_full_name),
                    c.number
                ),
                ChangeKind::ChecksFailed => {
                    format!("Checks failed on {}#{}", short(&c.repo_full_name), c.number)
                }
                ChangeKind::Assigned => format!("Assigned to you: {}#{}", short(&c.repo_full_name), c.number),
                _ => continue,
            };
            let body = match (&c.kind, &c.detail) {
                (ChangeKind::NewComment, Some(d)) => d.clone(),
                _ => c.title.clone(),
            };
            self.emit(EngineEvent::Notify { title, body, item_id: Some(c.item_id), section: None });
        }
    }
}

impl Engine {
    async fn planning_tick(&self) {
        let now = zis_store::now_ms();
        if let Ok(due) = self.store.take_due_reminders(now).await {
            for r in due {
                self.emit(EngineEvent::Notify {
                    title: format!("Reminder: {}", r.reference),
                    body: r.title,
                    item_id: Some(r.item_id),
                    section: None,
                });
            }
        }
        let settings = self.store.settings();
        if !settings.plan_morning_summary || zis_store::local_minutes(now) < settings.plan_morning_at {
            return;
        }
        let today = zis_store::local_day(now);
        let workday = zis_store::iso_weekday(&today).is_some_and(|d| settings.plan_workdays.contains(&d));
        if !workday {
            return;
        }
        if self.store.kv("plan_summary_day").await.ok().flatten().as_deref() == Some(today.as_str()) {
            return;
        }
        let _ = self.store.set_kv("plan_summary_day", today.clone()).await;
        let Ok(items) = self.store.planned_today().await else { return };
        if items.is_empty() {
            return;
        }
        let late = items
            .iter()
            .filter(|i| i.plan.as_ref().and_then(|p| p.day.as_deref()) < Some(today.as_str()))
            .count();
        let title = match (items.len(), late) {
            (1, 0) => "1 issue planned for today".to_string(),
            (n, 0) => format!("{n} issues planned for today"),
            (n, l) => format!("{n} issues planned for today, {l} carried over"),
        };
        let body = items.iter().take(3).map(|i| i.title.as_str()).collect::<Vec<_>>().join(", ");
        self.emit(EngineEvent::Notify { title, body, item_id: None, section: Some("plan".into()) });
    }
}

fn short(full: &str) -> &str {
    full.split('/').nth(1).unwrap_or(full)
}
