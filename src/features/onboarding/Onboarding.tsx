import { useLayoutEffect, useRef, useState } from "react";
import { Logo } from "@/app/Logo";
import { go } from "@/app/nav";
import { useHints } from "@/app/stores";
import { useSyncState } from "@/data/hooks";
import { commands } from "@/data/ipc";
import { AddAccount } from "@/features/accounts/AddAccount";
import { startTour } from "@/features/tour/Tour";
import { gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cx";
import { LampField } from "@/ui/LampField";
import { Ticks } from "@/ui/Ticks";

type Step = "welcome" | "connect" | "sweep";

const PHASES: Record<string, string> = {
  idle: "Getting ready",
  discover: "Finding your repositories",
  probe: "Checking which ones changed",
  fetch: "Fetching issues and pull requests",
  reconcile: "Tidying up",
  history: "Loading closed history",
  prefetch: "Preloading unread items",
};

function FirstSweep() {
  const { data: sync } = useSyncState();
  const done = !!sync?.last && !sync.running;
  const frac = sync?.running ? (sync.total ? sync.done / sync.total : 0.04) : done ? 1 : 0;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="display text-3xl text-text-1">{done ? "Your inbox is ready" : "Sweeping GitHub"}</h2>
        <p className="mt-2 text-md text-text-2">
          {done
            ? `Checked ${sync?.last?.reposChecked ?? 0} repositories. From now on ZIssueSweep sweeps every few minutes in the background.`
            : `${PHASES[sync?.phase ?? "idle"]}${sync?.current ? `: ${sync.current}` : ""}. The first sweep takes a minute or two with many repositories.`}
        </p>
      </div>
      <Ticks value={frac} count={64} height={10} stretch />
      <div className="flex items-center gap-3">
        <Button
          tone="signal"
          size="lg"
          icon="inbox"
          disabled={!done && !sync?.last}
          onClick={() => {
            go({ section: "inbox", lens: "inbox", q: "", view: null, item: null }, { replace: true });
            if (!useHints.getState().seen.tour) window.setTimeout(startTour, 700);
          }}
        >
          Open my inbox
        </Button>
        {!done && (
          <span className="text-sm text-text-3">
            You can open it now. Items keep arriving while the sweep runs.
          </span>
        )}
      </div>
    </div>
  );
}

export function Onboarding() {
  const [step, setStep] = useState<Step>("welcome");
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!panel.current || !moving()) return;
    gsap.fromTo(
      panel.current.children,
      { autoAlpha: 0, y: 12 },
      {
        autoAlpha: 1,
        y: 0,
        duration: dur(0.4),
        stagger: 0.06,
        ease: "sweep",
        clearProps: "transform,opacity,visibility",
      },
    );
  }, [step]);
  const steps: Step[] = ["welcome", "connect", "sweep"];
  return (
    <div className="relative grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="relative z-[1] flex min-h-0 flex-col overflow-y-auto px-[8vw] py-12 [&>:first-child]:mt-auto [&>:last-child]:mb-auto">
        <div
          role="group"
          className="mb-10 flex items-center gap-2"
          aria-label={`Step ${steps.indexOf(step) + 1} of 3`}
        >
          {steps.map((s, i) => (
            <span
              key={s}
              data-lit={i <= steps.indexOf(step) ? "" : undefined}
              className={cn(
                "lamp transition-[width] duration-300",
                i <= steps.indexOf(step) ? "w-8!" : "w-4!",
              )}
            />
          ))}
        </div>
        <div ref={panel} className="flex max-w-[520px] flex-col gap-6">
          {step === "welcome" && (
            <>
              <Logo size={44} />
              <h1 className="display text-4xl text-text-1">Every issue and pull request, in one inbox.</h1>
              <p className="text-md leading-relaxed text-text-2">
                ZIssueSweep checks every repository you own, maintain or contribute to, and keeps what changed
                in one list on this computer. You sweep it with the keyboard, reply, label and merge without
                opening GitHub.
              </p>
              <Button
                tone="signal"
                size="lg"
                icon="key"
                onClick={() => setStep("connect")}
                className="self-start"
              >
                Connect GitHub
              </Button>
            </>
          )}
          {step === "connect" && (
            <>
              <div>
                <h1 className="display text-3xl text-text-1">Connect your GitHub account</h1>
                <p className="mt-2 text-md text-text-2">
                  The token stays in your system keychain. Requests go straight from this app to GitHub.
                </p>
              </div>
              <AddAccount
                onDone={() => {
                  setStep("sweep");
                  void commands.sweepNow(false);
                }}
              />
            </>
          )}
          {step === "sweep" && <FirstSweep />}
        </div>
      </div>
      <div aria-hidden className="pointer-events-none absolute inset-0 lg:relative">
        <LampField
          lit={step === "welcome" ? 0.12 : step === "connect" ? 0.2 : 0.34}
          alive
          columns={9}
          rows={18}
          className="absolute inset-0 px-8 opacity-25 lg:opacity-100"
        />
      </div>
    </div>
  );
}
