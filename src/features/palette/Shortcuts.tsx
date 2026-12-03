import { allActions, keysFor } from "@/actions/registry";
import { go } from "@/app/nav";
import { useUi } from "@/app/stores";
import { startTour } from "@/features/tour/Tour";
import { Button } from "@/ui/Button";
import { Dialog } from "@/ui/Dialog";
import { Kbd } from "@/ui/Kbd";

const ORDER = ["Sweep", "Items", "Plan", "Pull requests", "List", "Navigate", "Session", "App"];

export function Shortcuts() {
  const open = useUi((s) => s.overlay === "shortcuts");
  const close = useUi((s) => s.close);
  const groups = ORDER.map((g) => ({
    g,
    list: allActions().filter((a) => a.group === g && keysFor(a.id).length),
  })).filter((x) => x.list.length);
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Keyboard shortcuts"
      description="Every action in the app has a key. Pressing one makes its button flash, so you learn them as you go."
      width={760}
      footer={
        <>
          <Button
            size="sm"
            tone="quiet"
            onClick={() => {
              close();
              startTour();
            }}
          >
            Take the tour
          </Button>
          <Button
            size="sm"
            onClick={() => {
              close();
              go({ section: "settings", tab: "shortcuts" });
            }}
          >
            Change shortcuts
          </Button>
        </>
      }
    >
      <div className="columns-2 gap-8">
        {groups.map(({ g, list }) => (
          <section key={g} className="mb-5 break-inside-avoid">
            <h3 className="mb-1.5 text-xs font-[650] text-text-3">{g}</h3>
            <ul>
              {list.map((a) => (
                <li key={a.id} className="flex h-8 items-center justify-between gap-4 text-sm text-text-2">
                  <span className="truncate">{a.title.replace("…", "")}</span>
                  <span className="flex gap-1.5">
                    {keysFor(a.id)
                      .slice(0, 2)
                      .map((k) => (
                        <Kbd key={k} keys={k} />
                      ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
