import { SHORTCUTS } from "@/lib/hotkeys";
import { modKey } from "@/lib/platform";
import { useUi } from "@/stores/ui";
import { Kbd } from "@/ui/Bits";
import { Dialog } from "@/ui/Dialog";
import s from "./Palette.module.css";

export function ShortcutSheet() {
  const open = useUi((st) => st.shortcutsOpen);
  const setOpen = useUi((st) => st.setShortcutsOpen);
  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      title="Keyboard shortcuts"
      width={720}
      top="8vh"
    >
      <div className={s.sheet}>
        {SHORTCUTS.map((g) => (
          <div key={g.group} className={s.sheetGroup}>
            <h4>{g.group}</h4>
            {g.items.map((i) => (
              <div key={i.label} className={s.sheetRow}>
                <span>{i.label}</span>
                <span style={{ display: "inline-flex", gap: 4 }}>
                  {i.keys.split(" / ").map((k) => (
                    <Kbd key={k}>{k.replace("Ctrl", modKey()).replace(" ", "+")}</Kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </Dialog>
  );
}
