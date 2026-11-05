import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { Repo } from "@/bindings/Repo";
import { api, errorMessage, openExternal } from "@/lib/api";
import { qk, refreshLists, useRepoFlags, useRepos, useSettings } from "@/lib/queries";
import { ago } from "@/lib/time";
import { toast, useUi } from "@/stores/ui";
import { RepoDot, Skeleton } from "@/ui/Bits";
import { Button, IconButton } from "@/ui/Button";
import { Segmented, Switch, TextField } from "@/ui/Controls";
import { Icon } from "@/ui/icons";
import p from "../Page.module.css";
import s from "./Repos.module.css";

type Scope = "all" | "owner" | "member" | "contributor" | "muted" | "excluded";

export function ReposPage() {
  const { data: repos, isLoading } = useRepos();
  const flags = useRepoFlags();
  const { data: settings } = useSettings();
  const historyOff = settings?.closedHistory === "off";
  const client = useQueryClient();
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState<"add" | "discover" | null>(null);
  const list = useMemo(() => {
    return (repos ?? []).filter((r) => {
      if (q && !r.fullName.toLowerCase().includes(q.toLowerCase())) return false;
      if (scope === "owner") return r.affiliation === "owner";
      if (scope === "member") return r.affiliation === "member" || r.affiliation === "collaborator";
      if (scope === "contributor")
        return r.affiliation === "contributor" || r.affiliation === "manual";
      if (scope === "muted") return r.muted;
      if (scope === "excluded") return r.excluded;
      return true;
    });
  }, [repos, q, scope]);
  const swept = (repos ?? []).filter((r) => !r.excluded).length;
  const add = async () => {
    if (!adding.trim()) return;
    setBusy("add");
    try {
      const repo = await api.addRepo(adding.trim());
      toast({
        tone: "success",
        title: "Repository added",
        body: `${repo.fullName} joins the next sweep.`,
      });
      setAdding("");
      client.invalidateQueries({ queryKey: qk.repos });
    } catch (e) {
      toast({ tone: "danger", title: "Could not add repository", body: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  };
  const discover = async () => {
    setBusy("discover");
    try {
      const n = await api.discoverRepos();
      toast({ tone: "success", title: "Discovery finished", body: `${n} repositories found.` });
      refreshLists(client);
    } catch (e) {
      toast({ tone: "danger", title: "Discovery failed", body: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  };
  const row = (r: Repo) => (
    <div key={r.id} className={s.row} data-excluded={r.excluded}>
      <div className={s.name}>
        <RepoDot fullName={r.fullName} size={9} />
        <div className={s.nameText}>
          <button
            type="button"
            className={s.full}
            style={{ textAlign: "left" }}
            onClick={() =>
              useUi.setState({
                section: "inbox",
                lens: "open",
                query: `repo:${r.fullName}`,
                viewId: null,
              })
            }
          >
            <span>{r.owner}/</span>
            {r.name}
          </button>
          {r.description && <span className={s.desc}>{r.description}</span>}
        </div>
        <span className={s.tags}>
          {r.isPrivate && (
            <span className={s.tag}>
              <Icon name="lock" size={10} />
              private
            </span>
          )}
          {r.isFork && <span className={s.tag}>fork</span>}
          {r.isArchived && <span className={s.tag}>archived</span>}
        </span>
      </div>
      <span className={s.aff}>{r.affiliation}</span>
      <span className={s.num}>{r.cachedOpen}</span>
      <span className={`${s.num} ${s.closedNum}`}>{r.cachedClosed}</span>
      <span className={`${s.num} ${r.unread ? s.unread : ""}`}>{r.unread || "—"}</span>
      <span className={s.swept}>
        {r.lastSweptAt ? `${ago(r.lastSweptAt)} ago` : "never"}
        <span className={s.history} data-state={historyOff ? "off" : r.history}>
          {historyOff ? "history off" : r.history === "done" ? "history ✓" : "history loading"}
        </span>
      </span>
      <div className={s.controls}>
        <IconButton
          small
          icon="pin"
          label={r.pinned ? "Unpin" : "Pin"}
          active={r.pinned}
          onClick={() => flags.mutate({ id: r.id, flags: { pinned: !r.pinned } })}
        />
        <IconButton
          small
          icon={r.muted ? "bellOff" : "bell"}
          label={r.muted ? "Unmute" : "Mute in inbox"}
          active={r.muted}
          onClick={() => flags.mutate({ id: r.id, flags: { muted: !r.muted } })}
        />
        <IconButton
          small
          icon="external"
          label="Open on GitHub"
          onClick={() => openExternal(r.url)}
        />
        <Switch
          on={!r.excluded}
          label={r.excluded ? "Include in sweeps" : "Exclude from sweeps"}
          onChange={(on) => flags.mutate({ id: r.id, flags: { excluded: !on } })}
        />
      </div>
    </div>
  );
  return (
    <div className={p.page}>
      <div className={p.head}>
        <div>
          <div className={p.kicker}>Repositories</div>
          <h1 className={p.title}>{swept} repos on the radar.</h1>
          <p className={p.lede}>
            Everything you own, maintain or contribute to is discovered automatically. Pin the
            important ones, mute the noisy ones, and switch off anything you never want swept.
          </p>
        </div>
        <div className={p.headActions}>
          <Button variant="secondary" icon="refresh" busy={busy === "discover"} onClick={discover}>
            Rediscover
          </Button>
        </div>
      </div>
      <div className={s.toolbar}>
        <TextField
          icon="search"
          placeholder="Search repositories"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Segmented
          value={scope}
          onChange={setScope}
          options={[
            { value: "all", label: "All" },
            { value: "owner", label: "Owned" },
            { value: "member", label: "Member" },
            { value: "contributor", label: "Contributed" },
            { value: "muted", label: "Muted" },
            { value: "excluded", label: "Off" },
          ]}
        />
        <div className={s.add}>
          <TextField
            icon="plus"
            placeholder="owner/name"
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
          />
          <Button
            variant="primary"
            busy={busy === "add"}
            disabled={!adding.includes("/")}
            onClick={add}
          >
            Add
          </Button>
        </div>
      </div>
      <div className={p.card}>
        <div className={s.table}>
          <div className={`${s.row} ${s.headRow}`}>
            <span>Repository</span>
            <span>Role</span>
            <span>Open</span>
            <span>Closed</span>
            <span>Unread</span>
            <span>Swept</span>
            <span style={{ textAlign: "right" }}>Sweep</span>
          </div>
          {isLoading &&
            Array.from({ length: 8 }, (_, i) => (
              <div key={i} className={s.row}>
                <Skeleton width="60%" />
              </div>
            ))}
          {list.map(row)}
          {!isLoading && list.length === 0 && (
            <div className={s.row}>
              <span className={p.muted}>No repositories match.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
