import { useEffect, useRef, useState } from "react";
import { useNav } from "@/app/nav";
import { useLayout } from "@/app/stores";
import { DetailPane } from "@/features/item/Detail";
import { Splitter } from "@/ui/Splitter";
import { ListPane } from "./ListPane";
import { activeLens } from "./lenses";
import { OpenIssuesPane } from "./OpenIssues";
import { InboxSidebar } from "./Sidebar";

export function InboxScreen() {
  const item = useNav((s) => s.route.item);
  const queue = useNav(
    (s) => s.route.section === "inbox" && !!activeLens(s.route.section, s.route.lens, s.route.view)?.queue,
  );
  const sidebar = useLayout((s) => s.sidebar);
  const listWidth = useLayout((s) => s.listWidth);
  const setListWidth = useLayout((s) => s.setListWidth);
  const root = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(1400);
  useEffect(() => {
    const ro = new ResizeObserver(() => setW(root.current?.clientWidth ?? 1400));
    if (root.current) ro.observe(root.current);
    return () => ro.disconnect();
  }, []);
  const showSidebar = sidebar && w >= 1180;
  const sheet = w < 1000;
  return (
    <div ref={root} className="flex min-h-0 min-w-0 flex-1">
      {showSidebar && <InboxSidebar />}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-tl-lg bg-panel shadow-[inset_0_1px_0_var(--line-1),inset_1px_0_0_var(--line-1)]">
        <div style={{ width: sheet ? "100%" : listWidth }} className="flex min-h-0 shrink-0 flex-col">
          {queue ? <OpenIssuesPane /> : <ListPane />}
        </div>
        {!sheet && (
          <Splitter
            onResize={(dx) => setListWidth(useLayout.getState().listWidth + dx)}
            label="Resize the list"
          />
        )}
        {sheet ? (
          item != null && (
            <div className="absolute inset-0 z-[15] flex flex-col bg-panel">
              <DetailPane id={item} />
            </div>
          )
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <DetailPane id={item} />
          </div>
        )}
      </div>
    </div>
  );
}
