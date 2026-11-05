import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { buildFilter, effectiveState, type IssueState, withState } from "@/lib/filter-lang";
import { useUi } from "@/stores/ui";
import { Segmented } from "@/ui/Controls";
import s from "./Stream.module.css";

const STATES: { value: IssueState; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "closed", label: "Closed" },
  { value: "all", label: "All" },
];

export function StateSwitch() {
  const lens = useUi((st) => st.lens);
  const query = useUi((st) => st.query);
  const setQuery = useUi((st) => st.setQuery);
  const state = effectiveState(lens, query);
  const { data: counts } = useQuery({
    queryKey: ["chipcounts", "state", lens, query],
    queryFn: async () => {
      const entries = await Promise.all(
        STATES.map(async (st) => {
          const page = await api.listIssues(
            buildFilter({ lens }, withState(query, lens, st.value)),
            1,
            0,
          );
          return [st.value, page.total] as const;
        }),
      );
      return Object.fromEntries(entries) as Record<IssueState, number>;
    },
    staleTime: 15_000,
    placeholderData: (prev) => prev,
  });
  return (
    <Segmented
      size="sm"
      value={state}
      onChange={(next) => setQuery(withState(query, lens, next))}
      options={STATES.map((st) => ({
        value: st.value,
        icon: st.value === "open" ? "issueOpen" : st.value === "closed" ? "issueDone" : "layers",
        label: (
          <>
            {st.label}
            {counts && <span className={s.stateCount}>{counts[st.value].toLocaleString()}</span>}
          </>
        ),
      }))}
    />
  );
}
