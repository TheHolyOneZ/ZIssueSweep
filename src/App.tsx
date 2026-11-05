import { MotionConfig, motion } from "motion/react";
import { useEffect } from "react";
import s from "./App.module.css";
import { Onboarding } from "./features/onboarding/Onboarding";
import { Shell } from "./features/shell/Shell";
import { useAuth, useSettings, useSweepEvents } from "./lib/queries";
import { Logo } from "./ui/icons";
import { Toasts } from "./ui/Toasts";

function useTheme() {
  const { data: settings } = useSettings();
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const pref = settings?.theme ?? "ink";
      const theme =
        pref === "system"
          ? window.matchMedia("(prefers-color-scheme: light)").matches
            ? "paper"
            : "ink"
          : pref;
      root.dataset.theme = theme;
      root.dataset.accent = settings?.accent ?? "lime";
      root.dataset.density = settings?.density ?? "cozy";
      root.dataset.reduceMotion = String(settings?.reduceMotion ?? false);
    };
    apply();
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [settings]);
  return settings;
}

export function App() {
  const settings = useTheme();
  const { data: auth, isLoading } = useAuth();
  useSweepEvents();
  return (
    <MotionConfig reducedMotion={settings?.reduceMotion ? "always" : "user"}>
      {isLoading || !auth ? (
        <div className={s.splash}>
          <motion.div
            className={s.splashMark}
            animate={{ opacity: [0.4, 1, 0.4] }}
            transition={{ duration: 1.6, repeat: Number.POSITIVE_INFINITY }}
          >
            <Logo size={44} />
          </motion.div>
        </div>
      ) : auth.signedIn ? (
        <Shell />
      ) : (
        <Onboarding />
      )}
      <Toasts />
    </MotionConfig>
  );
}
