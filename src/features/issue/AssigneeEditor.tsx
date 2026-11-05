import { type ReactElement, useEffect, useState } from "react";
import type { Actor } from "@/bindings/Actor";
import type { AssignableUser } from "@/bindings/AssignableUser";
import { useAssignable, useAuth } from "@/lib/queries";
import { Avatar, Skeleton } from "@/ui/Bits";
import { Checkbox, TextField } from "@/ui/Controls";
import { Popover } from "@/ui/Popover";
import s from "./Editors.module.css";

export function AssigneeEditor({
  repoId,
  current,
  onApply,
  trigger,
  open,
  onOpenChange,
}: {
  repoId: string;
  current: Actor[];
  onApply: (add: AssignableUser[], remove: string[]) => void;
  trigger: ReactElement;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [picked, setPicked] = useState<Map<string, AssignableUser | Actor>>(new Map());
  const [active, setActive] = useState(0);
  const { data: auth } = useAuth();
  const { data: users, isLoading } = useAssignable(open ? repoId : null, debounced);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 220);
    return () => clearTimeout(t);
  }, [query]);
  useEffect(() => {
    if (open) {
      setPicked(new Map(current.map((a) => [a.login.toLowerCase(), a])));
      setQuery("");
      setActive(0);
    }
  }, [open, current]);
  const me = auth?.viewer?.login.toLowerCase();
  const list = [...(users ?? [])].sort(
    (a, b) => Number(b.login.toLowerCase() === me) - Number(a.login.toLowerCase() === me),
  );
  const toggle = (u: AssignableUser) =>
    setPicked((p) => {
      const n = new Map(p);
      const k = u.login.toLowerCase();
      if (n.has(k)) n.delete(k);
      else n.set(k, u);
      return n;
    });
  const close = (next: boolean) => {
    if (!next) {
      const before = new Set(current.map((a) => a.login.toLowerCase()));
      const add = [...picked.entries()]
        .filter(([k, v]) => !before.has(k) && "id" in v)
        .map(([, v]) => v as AssignableUser);
      const remove = current.filter((a) => !picked.has(a.login.toLowerCase())).map((a) => a.login);
      if (add.length || remove.length) onApply(add, remove);
    }
    onOpenChange(next);
  };
  return (
    <Popover open={open} onOpenChange={close} trigger={trigger} placement="bottom-start">
      <div className={s.editor} style={{ width: 290 }}>
        <div className={s.head}>
          <div className={s.title}>
            <span>Assignees</span>
            <span>{picked.size} / 10</span>
          </div>
          <TextField
            autoFocus
            icon="search"
            placeholder="Search people with access"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(list.length - 1, a + 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              }
              if (e.key === "Enter") {
                e.preventDefault();
                const u = list[active];
                if (u) toggle(u);
              }
            }}
          />
        </div>
        <div className={s.list}>
          {isLoading &&
            Array.from({ length: 4 }, (_, i) => (
              <div key={i} className={s.option}>
                <Skeleton width={24} height={24} style={{ borderRadius: 12 }} />
                <Skeleton width={`${40 + i * 10}%`} height={12} />
              </div>
            ))}
          {list.map((u, i) => (
            <div
              key={u.id}
              role="option"
              aria-selected={picked.has(u.login.toLowerCase())}
              tabIndex={-1}
              className={s.option}
              data-active={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => toggle(u)}
            >
              <span className={s.hl} />
              <Checkbox
                on={picked.has(u.login.toLowerCase())}
                onChange={() => toggle(u)}
                label={u.login}
              />
              <Avatar login={u.login} url={u.avatarUrl} size={24} />
              <span className={s.optMain}>
                <span className={s.login}>
                  {u.login}
                  {u.login.toLowerCase() === me && (
                    <span style={{ color: "var(--accent-text)", fontWeight: 500 }}> · you</span>
                  )}
                </span>
                {u.name && <span className={s.desc}>{u.name}</span>}
              </span>
            </div>
          ))}
          {!isLoading && list.length === 0 && (
            <div className={s.empty}>Nobody matches “{query}”.</div>
          )}
        </div>
      </div>
    </Popover>
  );
}
