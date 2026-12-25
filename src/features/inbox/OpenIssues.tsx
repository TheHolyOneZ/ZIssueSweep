import { useEffect, useMemo } from "react";
import { run } from "@/actions/run";
import { go, useRoute } from "@/app/nav";
import type { ChipSpec } from "@/bindings";
import { useCounts } from "@/data/hooks";
import { listRef } from "@/features/item/listref";
import { narrowed, useActiveRecipe, useQueue } from "@/features/plan/data";
import { QueueView } from "@/features/plan/QueueView";
import { RecipeMenu } from "@/features/plan/Recipes";
import { Count, SectionTitle } from "@/ui/Flair";
import { IconButton } from "@/ui/IconButton";
import { BulkBar } from "./BulkBar";
import { FilterBar } from "./FilterBar";
import { QuickChips } from "./QuickChips";

const CHIPS: ChipSpec[] = [
  { key: "unread", q: "is:unread" },
  { key: "needs-reply", q: "is:needs-reply" },
  { key: "mentioned", q: "is:mentioned" },
  { key: "mine", q: "involves:@me" },
];

export function OpenIssuesPane() {
  const route = useRoute();
  const recipe = useActiveRecipe();
  const effective = useMemo(() => narrowed(recipe, route.q), [recipe, route.q]);
  const { data: queue } = useQueue(effective);
  const scope = recipe?.scope ?? "issues";
  const { data: counts } = useCounts({ scope, lens: "open", q: route.q }, CHIPS);
  useEffect(() => {
    listRef.lens = "open";
  }, []);

  return (
    <section aria-label="Open issues" className="relative flex h-full min-w-0 flex-col">
      <header className="chrome flex shrink-0 flex-col gap-2.5 px-4 pt-3.5 pb-3">
        <div className="flex min-h-9 items-center gap-3">
          <SectionTitle text="Open issues" className="min-w-0" />
          <Count value={queue?.total ?? 0} />
          <span className="flex-1" />
          <IconButton
            icon="calendar"
            label="Auto-plan the coming days"
            tone="default"
            action="plan.auto"
            onClick={() => run("plan.auto")}
          />
        </div>
        <div className="min-w-0" data-tour="filter">
          <FilterBar
            value={route.q}
            scope={scope}
            placeholder="Filter, like label:bug repo:lumen"
            onChange={(q) => go({ q, item: route.item }, { replace: true })}
          />
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2" data-tour="quick">
          <RecipeMenu />
          <QuickChips
            chips={CHIPS}
            q={route.q}
            count={(k) => counts?.chips.find((c) => c.key === k)?.count}
          />
        </div>
      </header>
      <QueueView
        recipe={effective}
        empty={
          route.q
            ? {
                title: "Nothing matches",
                body: "No open issue matches this filter. Clear it to see them all.",
              }
            : undefined
        }
      />
      <BulkBar />
    </section>
  );
}
