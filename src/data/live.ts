import { SECTIONS, type Section, useNav } from "@/app/nav";
import { draftKey, useDrafts, useUi } from "@/app/stores";
import type { SyncState } from "@/bindings";
import { stripReplyMarker } from "@/lib/reply";
import { queryClient } from "./client";
import { events } from "./ipc";
import { qk } from "./keys";
import { invalidateCounts, invalidateLists } from "./patch";
import { useToasts } from "./toasts";

const DOMAIN_KEYS: Record<string, readonly unknown[][]> = {
  repos: [qk.repos() as unknown as unknown[]],
  accounts: [qk.accounts() as unknown as unknown[], qk.repos() as unknown as unknown[]],
  settings: [qk.settings() as unknown as unknown[]],
  views: [qk.views() as unknown as unknown[]],
  boards: [qk.boards() as unknown as unknown[]],
  snippets: [qk.snippets() as unknown as unknown[]],
  rules: [qk.rules() as unknown as unknown[]],
  outbox: [qk.ops() as unknown as unknown[], qk.cache() as unknown as unknown[]],
};

function openTarget(itemId: number | null, section: string | null) {
  const nav = useNav.getState();
  if (itemId != null) nav.go({ section: "inbox", lens: "all", q: "", view: null, item: itemId });
  else if (section === "accounts") nav.go({ section: "settings", tab: "accounts" });
  else if (section && (SECTIONS as readonly string[]).includes(section))
    nav.go({ section: section as Section });
}

export async function startLive(): Promise<() => void> {
  const offs = await Promise.all([
    events.itemsChangedEvent.listen(({ payload }) => {
      invalidateLists(payload.reason === "sync" ? 250 : 400);
      const open = useNav.getState().route.item;
      const touched = new Set([...payload.details, ...payload.ids]);
      for (const id of payload.details) {
        void queryClient.invalidateQueries({
          queryKey: qk.detail(id),
          refetchType: id === open ? "active" : "none",
        });
      }
      if (open != null && touched.has(open)) {
        void queryClient.invalidateQueries({ queryKey: qk.detail(open) });
      }
      if (payload.removed.length) {
        for (const id of payload.removed) queryClient.removeQueries({ queryKey: qk.detail(id) });
      }
      void queryClient.invalidateQueries({ queryKey: qk.activityAll() });
    }),
    events.countsChangedEvent.listen(() => invalidateCounts(0)),
    events.syncStateEvent.listen(({ payload }) => {
      queryClient.setQueryData<SyncState>(qk.sync(), payload.state);
    }),
    events.syncFinishedEvent.listen(({ payload }) => {
      queryClient.setQueryData<SyncState>(qk.sync(), (s) =>
        s ? { ...s, running: false, last: payload.report } : s,
      );
      void queryClient.invalidateQueries({ queryKey: qk.repos() });
      void queryClient.invalidateQueries({ queryKey: qk.accounts() });
      void queryClient.invalidateQueries({ queryKey: qk.overview() });
      void queryClient.invalidateQueries({ queryKey: qk.activityAll() });
    }),
    events.domainsChangedEvent.listen(({ payload }) => {
      for (const d of payload.domains) {
        for (const key of DOMAIN_KEYS[d] ?? []) void queryClient.invalidateQueries({ queryKey: key });
      }
      if (payload.domains.includes("repos") || payload.domains.includes("accounts")) {
        invalidateLists(0);
        invalidateCounts(0);
      }
    }),
    events.opEvent.listen(({ payload }) => {
      void queryClient.invalidateQueries({ queryKey: qk.ops() });
      if (payload.op.state === "failed") {
        const lost = payload.op.lostText;
        const itemId = payload.op.itemIds[0];
        if (lost && itemId != null) useDrafts.getState().giveBack(draftKey(itemId), stripReplyMarker(lost));
        useToasts.getState().push({
          title: lost ? "GitHub didn't take your comment" : "GitHub rejected a change",
          detail: [
            payload.op.error ?? (lost ? null : "The change was rolled back."),
            lost ? "Your text is back in the reply box." : null,
          ]
            .filter(Boolean)
            .join(" "),
          tone: "danger",
          ms: lost ? 12000 : undefined,
          action: lost && itemId != null ? { label: "Open", run: () => openTarget(itemId, null) } : undefined,
        });
        invalidateLists(0);
        for (const id of payload.op.itemIds) void queryClient.invalidateQueries({ queryKey: qk.detail(id) });
      }
    }),
    events.rulesFiredEvent.listen(({ payload }) => {
      void queryClient.invalidateQueries({ queryKey: qk.rules() });
      if (payload.paused) {
        useToasts.getState().push({
          title: `Rule paused: ${payload.ruleName}`,
          detail: payload.reason ?? undefined,
          tone: "danger",
        });
      }
    }),
    events.authInvalidEvent.listen(({ payload }) => {
      void queryClient.invalidateQueries({ queryKey: qk.accounts() });
      useToasts.getState().push({
        title: `GitHub signed ${payload.login} out`,
        detail: "Sign in again to keep sweeping this account. Everything it swept is still here.",
        tone: "danger",
        ms: 12000,
        action: {
          label: "Sign in again",
          run: () => useUi.getState().open("signIn", payload.accountId),
        },
      });
    }),
    events.navigateEvent.listen(({ payload }) => openTarget(payload.itemId, payload.section)),
    events.noticeEvent.listen(({ payload }) => {
      void import("@/app/sound").then((m) => m.play("notify"));
      const target = payload.itemId != null || payload.section != null;
      useToasts.getState().push({
        title: payload.title,
        detail: payload.body,
        tone: "signal",
        ms: 9000,
        action: target
          ? { label: "Open", run: () => openTarget(payload.itemId, payload.section) }
          : undefined,
      });
    }),
  ]);
  return () => {
    for (const off of offs) off();
  };
}
