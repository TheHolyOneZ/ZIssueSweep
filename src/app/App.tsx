import { useEffect, useRef } from "react";
import { installHotkeys } from "@/actions/hotkeys";
import { setOverrides } from "@/actions/registry";
import { useAccounts, useSettings } from "@/data/hooks";
import { startLive } from "@/data/live";
import { SignInAgain } from "@/features/accounts/SignInAgain";
import { ActivityScreen } from "@/features/activity/Activity";
import { BoardScreen } from "@/features/board/Board";
import { InboxScreen } from "@/features/inbox/InboxScreen";
import { Lightbox } from "@/features/item/Lightbox";
import { ItemPickers } from "@/features/item/Pickers";
import { FollowLink } from "@/features/newissue/FollowLink";
import { NewIssue } from "@/features/newissue/NewIssue";
import { Onboarding } from "@/features/onboarding/Onboarding";
import { OverviewScreen } from "@/features/overview/Overview";
import { Palette } from "@/features/palette/Palette";
import { Shortcuts } from "@/features/palette/Shortcuts";
import { AutoPlan } from "@/features/plan/AutoPlan";
import { PlanScreen } from "@/features/plan/PlanScreen";
import { RecipeEditor } from "@/features/plan/Recipes";
import { ReposScreen } from "@/features/repos/Repos";
import { SessionScreen } from "@/features/session/Session";
import { SettingsScreen } from "@/features/settings/Settings";
import { Tour } from "@/features/tour/Tour";
import { ConfirmHost } from "@/ui/Confirm";
import { SparkHost } from "@/ui/Spark";
import { Toasts } from "@/ui/Toasts";
import { Boot } from "./Boot";
import { installMouseFocusRelease } from "./focus";
import { go, useNav } from "./nav";
import { Rail } from "./Rail";
import { Stage } from "./Stage";
import { primeAudio } from "./sound";
import { Titlebar } from "./Titlebar";
import { useApplySettings } from "./theme";
import { installZoomKeys } from "./zoom";

function Screen({ section }: { section: string }) {
  switch (section) {
    case "pulls":
    case "inbox":
      return <InboxScreen />;
    case "board":
      return <BoardScreen />;
    case "overview":
      return <OverviewScreen />;
    case "plan":
      return <PlanScreen />;
    case "activity":
      return <ActivityScreen />;
    case "repos":
      return <ReposScreen />;
    case "settings":
      return <SettingsScreen />;
    case "session":
      return <SessionScreen />;
    default:
      return <InboxScreen />;
  }
}

export function App() {
  const { data: settings } = useSettings();
  const { data: accounts, isFetched } = useAccounts();
  const section = useNav((s) => s.route.section);
  useApplySettings(settings);

  useEffect(() => {
    let off: (() => void) | undefined;
    void startLive().then((f) => {
      off = f;
    });
    const unhook = installHotkeys();
    const unzoom = installZoomKeys();
    const unfocus = installMouseFocusRelease();
    primeAudio();
    return () => {
      off?.();
      unhook();
      unzoom();
      unfocus();
    };
  }, []);

  useEffect(() => {
    const map: Record<string, string> = {};
    for (const k of settings?.keybindings ?? []) map[k.action] = k.keys;
    setOverrides(map);
  }, [settings?.keybindings]);

  const noAccounts = isFetched && (accounts?.length ?? 0) === 0;
  const onboarding = useRef(false);
  useEffect(() => {
    if (noAccounts) onboarding.current = true;
    if (noAccounts && section !== "onboarding") go({ section: "onboarding" }, { replace: true });
    if (!noAccounts && isFetched && section === "onboarding" && !onboarding.current)
      go({ section: "inbox" }, { replace: true });
  }, [noAccounts, section, isFetched]);

  const reduced =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const bootLevel =
    settings?.motion === "off" ? "off" : settings?.motion === "calm" || reduced ? "calm" : "full";
  const boot = (
    <Boot
      ready={!!settings && isFetched}
      enabled={settings?.bootAnimation ?? true}
      level={bootLevel}
      sound={(settings?.sounds ?? "actions") !== "off" && (settings?.soundVolume ?? 45) > 0}
    />
  );

  if (!settings || !isFetched)
    return (
      <>
        <div className="h-full bg-ground" />
        {boot}
      </>
    );

  if (section === "onboarding" || noAccounts)
    return (
      <>
        <div className="flex h-full flex-col bg-ground">
          <Titlebar minimal />
          <Onboarding />
          <Toasts />
          <SparkHost />
        </div>
        {boot}
      </>
    );

  return (
    <>
      <div className="flex h-full flex-col bg-ground text-text-1">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[100] focus:rounded-sm focus:bg-signal focus:px-3 focus:py-1.5 focus:text-signal-ink"
        >
          Skip to content
        </a>
        <Titlebar />
        <div className="flex min-h-0 flex-1">
          <Rail />
          <main id="main" className="flex min-h-0 min-w-0 flex-1">
            <Stage sectionKey={section === "pulls" ? "pulls" : section}>
              <Screen section={section} />
            </Stage>
          </main>
        </div>
        <Palette />
        <Shortcuts />
        <NewIssue />
        <FollowLink />
        <SignInAgain />
        <AutoPlan />
        <RecipeEditor />
        <ItemPickers />
        <Lightbox />
        <Tour />
        <ConfirmHost />
        <Toasts />
        <SparkHost />
      </div>
      {boot}
    </>
  );
}
