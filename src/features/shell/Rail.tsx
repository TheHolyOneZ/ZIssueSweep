import { motion } from "motion/react";
import { useCounts } from "@/lib/queries";
import { type Section, useUi } from "@/stores/ui";
import { Icon, type IconName } from "@/ui/icons";
import { Tooltip } from "@/ui/Tooltip";
import s from "./Rail.module.css";

const ITEMS: { key: Section; label: string; icon: IconName; kbd: string }[] = [
  { key: "inbox", label: "Inbox", icon: "inbox", kbd: "G+I" },
  { key: "overview", label: "Overview", icon: "radar", kbd: "G+O" },
  { key: "activity", label: "Activity", icon: "pulse", kbd: "G+A" },
  { key: "repos", label: "Repositories", icon: "stack", kbd: "G+R" },
];

function RailButton({
  item,
  active,
  badge,
  onClick,
}: {
  item: { label: string; icon: IconName; kbd: string };
  active: boolean;
  badge?: number;
  onClick: () => void;
}) {
  return (
    <Tooltip label={item.label} kbd={item.kbd} side="right">
      <motion.button
        type="button"
        className={s.item}
        data-active={active}
        onClick={onClick}
        aria-label={item.label}
        whileTap={{ scale: 0.9 }}
      >
        {active && (
          <>
            <motion.span
              layoutId="rail-pill"
              className={s.pill}
              transition={{ type: "spring", stiffness: 500, damping: 36 }}
            />
            <motion.span
              layoutId="rail-notch"
              className={s.notch}
              transition={{ type: "spring", stiffness: 500, damping: 36 }}
            />
          </>
        )}
        <motion.span
          animate={active ? { scale: [1, 1.18, 1] } : { scale: 1 }}
          transition={{ duration: 0.35 }}
        >
          <Icon name={item.icon} size={20} stroke={active ? 1.9 : 1.6} />
        </motion.span>
        {!!badge && (
          <motion.span
            className={s.badge}
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", stiffness: 600, damping: 20 }}
            key={badge}
          >
            {badge > 99 ? "99+" : badge}
          </motion.span>
        )}
      </motion.button>
    </Tooltip>
  );
}

export function Rail() {
  const section = useUi((st) => st.section);
  const setSection = useUi((st) => st.setSection);
  const setNewIssueOpen = useUi((st) => st.setNewIssueOpen);
  const toggleSidebar = useUi((st) => st.toggleSidebar);
  const { data: counts } = useCounts();
  const inbox = counts?.find((c) => c.lens === "inbox")?.count ?? 0;
  return (
    <nav className={s.rail} aria-label="Sections">
      {ITEMS.map((item) => (
        <RailButton
          key={item.key}
          item={item}
          active={section === item.key}
          badge={item.key === "inbox" ? inbox : undefined}
          onClick={() => setSection(item.key)}
        />
      ))}
      <span className={s.sep} />
      <Tooltip label="New issue" kbd="N" side="right">
        <motion.button
          type="button"
          className={`${s.item} ${s.new}`}
          onClick={() => setNewIssueOpen(true)}
          aria-label="New issue"
          whileHover={{ rotate: 90 }}
          whileTap={{ scale: 0.9 }}
          transition={{ type: "spring", stiffness: 400, damping: 18 }}
        >
          <Icon name="plus" size={20} stroke={2.2} />
        </motion.button>
      </Tooltip>
      <span className={s.spacer} />
      {section === "inbox" && (
        <RailButton
          item={{ label: "Toggle sidebar", icon: "sidebar", kbd: "[" }}
          active={false}
          onClick={toggleSidebar}
        />
      )}
      <RailButton
        item={{ label: "Settings", icon: "gear", kbd: "G+S" }}
        active={section === "settings"}
        onClick={() => setSection("settings")}
      />
    </nav>
  );
}
