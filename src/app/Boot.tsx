import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MotionLevel } from "@/bindings";
import { gsap } from "@/motion/gsap";
import { play, warmAudio } from "./sound";

const SIGNAL = "var(--signal)";
const NAME = "ZIssueSweep";

const BLIPS: [number, number][] = [
  [24, 150],
  [71, 196],
  [118, 122],
  [163, 182],
  [212, 140],
  [251, 205],
  [298, 168],
  [337, 116],
];
const SWEEP_AT = 0.1;
const SWEEP_FOR = 1.05;

function whenCalm(minMs = 250, maxMs = 1200, streak = 5): Promise<void> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let last = t0;
    let calm = 0;
    const tick = (t: number) => {
      calm = t - last < 22 ? calm + 1 : 0;
      last = t;
      if ((t - t0 >= minMs && calm >= streak) || t - t0 >= maxMs) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

function beamTime(angle: number): number {
  const y = ((((angle + 90) % 360) + 360) % 360) / 360;
  const p = y < 0.5 ? Math.sqrt(y / 2) : 1 - Math.sqrt((1 - y) * 2) / 2;
  return SWEEP_AT + p * SWEEP_FOR;
}

export function Boot({
  ready,
  enabled,
  level,
  sound,
}: {
  ready: boolean;
  enabled: boolean;
  level: MotionLevel;
  sound: boolean;
}) {
  const forced = new URLSearchParams(window.location.search).has("boot");
  const skip = !forced && (navigator.webdriver || document.visibilityState === "hidden");
  const [done, setDone] = useState(skip);
  const root = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setTimedOut(true), 500);
    return () => window.clearTimeout(t);
  }, []);
  const go = ready || timedOut;

  useLayoutEffect(() => {
    if (done || !go || started.current || !root.current) return;
    started.current = true;
    const el = root.current;
    const q = gsap.utils.selector(el);
    if (!enabled || level === "off") {
      setDone(true);
      return;
    }
    if (level === "calm") {
      gsap.set(q("[data-part], [data-corner]"), { autoAlpha: 1 });
      const tl = gsap.timeline({ onComplete: () => setDone(true) });
      tl.fromTo(q("[data-mark]"), { autoAlpha: 0, scale: 0.92 }, { autoAlpha: 1, scale: 1, duration: 0.25 })
        .to({}, { duration: 0.2 })
        .to(el, { autoAlpha: 0, duration: 0.3, ease: "power1.out" });
      return () => {
        tl.kill();
      };
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    const corners = q("[data-corner]");
    const unit = 590 / 176;
    const away = [
      { x: -w * 0.42 * unit, y: -h * 0.42 * unit },
      { x: w * 0.42 * unit, y: -h * 0.42 * unit },
      { x: w * 0.42 * unit, y: h * 0.42 * unit },
      { x: -w * 0.42 * unit, y: h * 0.42 * unit },
    ];
    gsap.set(q("[data-part]"), { autoAlpha: 0 });
    gsap.set(q("[data-stroke]"), { drawSVG: "0% 0%" });
    gsap.set(corners, { x: (i) => away[i]!.x, y: (i) => away[i]!.y, scale: 2.4, autoAlpha: 0 });
    gsap.set(q("[data-ring]"), { scale: 0.35, autoAlpha: 0 });
    gsap.set(q("[data-sweep]"), { rotation: -90, autoAlpha: 0 });
    gsap.set(q("[data-name]"), { autoAlpha: 0 });
    gsap.set(q("[data-blip]"), { autoAlpha: 0, scale: 0.4 });
    gsap.set(q("[data-shock]"), { autoAlpha: 0, scale: 0.6 });
    gsap.set(q("[data-seam]"), { autoAlpha: 0, scaleX: 0.2 });

    const tl = gsap.timeline({
      paused: true,
      onComplete: () => setDone(true),
      defaults: { ease: "sweep" },
    });
    tl.call(() => play("boot"), [], 0.05)
      .to(corners, { x: 0, y: 0, scale: 1, autoAlpha: 1, duration: 0.55, ease: "lock", stagger: 0.05 }, 0)
      .to(q("[data-sweep]"), { autoAlpha: 1, duration: 0.2 }, SWEEP_AT)
      .to(q("[data-sweep]"), { rotation: 270, duration: SWEEP_FOR, ease: "power1.inOut" }, SWEEP_AT)
      .to(q("[data-sweep]"), { autoAlpha: 0, duration: 0.3 }, 0.9)
      .to(
        q("[data-ring]"),
        {
          keyframes: [
            { scale: 0.35, autoAlpha: 0, duration: 0 },
            { scale: 1, autoAlpha: 0.9, duration: 0.35 },
            { scale: 1.7, autoAlpha: 0, duration: 0.55, ease: "power1.in" },
          ],
          stagger: 0.16,
        },
        0.2,
      );
    q("[data-blip]").forEach((b, i) => {
      const at = beamTime(BLIPS[i]![0]);
      tl.to(b, { autoAlpha: 1, scale: 1.6, duration: 0.08, ease: "power2.out" }, at).to(
        b,
        { autoAlpha: 0.22, scale: 1, duration: 0.7, ease: "power1.out" },
        at + 0.08,
      );
    });
    tl.to(q("[data-part='top']"), { autoAlpha: 1, duration: 0.01 }, 0.42)
      .fromTo(
        q("[data-part='top']"),
        { scaleX: 0, transformOrigin: "0% 50%" },
        { scaleX: 1, duration: 0.3, ease: "power3.out" },
        0.42,
      )
      .to(q("[data-part='diag']"), { autoAlpha: 1, duration: 0.01 }, 0.56)
      .to(q("[data-stroke]"), { drawSVG: "0% 100%", duration: 0.38, ease: "power2.inOut" }, 0.56)
      .to(q("[data-part='bottom']"), { autoAlpha: 1, duration: 0.01 }, 0.8)
      .fromTo(
        q("[data-part='bottom']"),
        { scaleX: 0, transformOrigin: "100% 50%" },
        { scaleX: 1, duration: 0.3, ease: "power3.out" },
        0.8,
      )
      .fromTo(
        q("[data-part='beam']"),
        { autoAlpha: 0, scale: 0.85, transformOrigin: "50% 50%" },
        { autoAlpha: 1, scale: 1, duration: 0.45, stagger: 0.08 },
        0.86,
      )
      .fromTo(
        q("[data-part='dot']"),
        { autoAlpha: 0, scale: 0, transformOrigin: "50% 50%" },
        { autoAlpha: 1, scale: 1, duration: 0.4, ease: "back.out(3)" },
        1.02,
      )
      .to(q("[data-shock]"), { autoAlpha: 0.9, scale: 0.75, duration: 0.05 }, 1.06)
      .to(q("[data-shock]"), { autoAlpha: 0, scale: 2.1, duration: 0.6, ease: "power2.out" }, 1.11)
      .to(corners, { scale: 1.08, duration: 0.09, ease: "power2.out" }, 1.06)
      .to(corners, { scale: 1, duration: 0.3, ease: "back.out(2.4)" }, 1.15)
      .to(q("[data-blip]"), { autoAlpha: 0, duration: 0.35 }, 1.25)
      .to(q("[data-name]"), { autoAlpha: 1, duration: 0.2 }, 0.95)
      .to(
        q("[data-word]"),
        { duration: 0.6, scrambleText: { text: NAME, chars: "ZISWEP01/#", speed: 0.7, revealDelay: 0.2 } },
        0.95,
      )
      .addLabel("exit", 1.6)
      .to(q("[data-mark]"), { scale: 1.35, autoAlpha: 0, duration: 0.45, ease: "power2.in" }, "exit")
      .to(q("[data-name]"), { autoAlpha: 0, y: 8, duration: 0.3, ease: "power2.in" }, "exit")
      .to(q("[data-seam]"), { autoAlpha: 1, scaleX: 1, duration: 0.28, ease: "power3.out" }, "exit+=0.12")
      .to(q("[data-door='top']"), { yPercent: -100, duration: 0.6, ease: "power3.inOut" }, "exit+=0.3")
      .to(q("[data-door='bottom']"), { yPercent: 100, duration: 0.6, ease: "power3.inOut" }, "exit+=0.3")
      .to(q("[data-seam]"), { autoAlpha: 0, duration: 0.35 }, "exit+=0.5")
      .to(
        corners,
        {
          x: (i) => away[i]!.x * 1.25,
          y: (i) => away[i]!.y * 1.25,
          autoAlpha: 0,
          duration: 0.5,
          ease: "power2.in",
        },
        "exit",
      );

    let cancelled = false;
    if (sound) warmAudio();
    void whenCalm().then(() => {
      if (!cancelled) tl.play();
    });
    const onSkip = () => {
      if (tl.paused()) {
        cancelled = true;
        tl.kill();
        setDone(true);
        return;
      }
      if (tl.time() < tl.labels.exit!) tl.seek("exit");
      tl.timeScale(1.8);
    };
    window.addEventListener("keydown", onSkip, { once: true, capture: true });
    window.addEventListener("pointerdown", onSkip, { once: true, capture: true });
    return () => {
      cancelled = true;
      tl.kill();
      window.removeEventListener("keydown", onSkip, { capture: true });
      window.removeEventListener("pointerdown", onSkip, { capture: true });
    };
  }, [go, enabled, level, done, sound]);

  if (done) return null;
  return (
    <div
      ref={root}
      aria-hidden
      data-boot
      className="pointer-events-auto fixed inset-0 z-[300] overflow-hidden"
    >
      <div data-door="top" className="absolute inset-x-0 top-0 h-[46%] bg-ground will-change-transform">
        <span
          data-seam
          className="invisible absolute inset-x-0 bottom-0 h-px bg-signal shadow-[0_0_14px_1px_var(--signal)]"
        />
      </div>
      <div data-door="bottom" className="absolute inset-x-0 bottom-0 h-[54%] bg-ground will-change-transform">
        <span
          data-seam
          className="invisible absolute inset-x-0 top-0 h-px bg-signal shadow-[0_0_14px_1px_var(--signal)]"
        />
      </div>
      <div className="absolute top-[46%] left-1/2 -translate-x-1/2 -translate-y-1/2">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            data-ring
            className="invisible absolute top-1/2 left-1/2 size-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full shadow-[inset_0_0_0_1px_var(--signal-line)]"
          />
        ))}
        {BLIPS.map(([angle, r]) => (
          <span
            key={angle}
            data-blip
            className="invisible absolute top-1/2 left-1/2 -mt-1 -ml-1 size-2 rounded-full bg-signal shadow-[0_0_10px_2px_var(--signal-line)]"
            style={{
              translate: `${Math.sin((angle * Math.PI) / 180) * r}px ${-Math.cos((angle * Math.PI) / 180) * r}px`,
            }}
          />
        ))}
        <span
          data-shock
          className="invisible absolute top-1/2 left-1/2 size-[230px] -translate-x-1/2 -translate-y-1/2 rounded-full shadow-[inset_0_0_0_2px_var(--signal),0_0_24px_var(--signal-soft)]"
        />
        <span
          data-sweep
          className="invisible absolute top-1/2 left-1/2 size-[560px] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            background: `conic-gradient(from 0deg, transparent 0deg, transparent 290deg, color-mix(in oklab, ${SIGNAL} 18%, transparent) 340deg, color-mix(in oklab, ${SIGNAL} 55%, transparent) 359deg, transparent 360deg)`,
            WebkitMaskImage: "radial-gradient(circle, #000 0, #000 62%, transparent 70%)",
            maskImage: "radial-gradient(circle, #000 0, #000 62%, transparent 70%)",
          }}
        />
        <svg
          aria-hidden="true"
          data-mark
          width="176"
          height="176"
          viewBox="217 209 590 590"
          className="relative block overflow-visible"
          fill={SIGNAL}
        >
          <defs>
            <linearGradient
              id="boot-top"
              gradientUnits="userSpaceOnUse"
              x1="396.2"
              y1="455.4"
              x2="598.2"
              y2="356.8"
            >
              <stop offset="0" style={{ stopColor: SIGNAL, stopOpacity: 0 }} />
              <stop offset="1" style={{ stopColor: SIGNAL }} />
            </linearGradient>
            <linearGradient
              id="boot-bottom"
              gradientUnits="userSpaceOnUse"
              x1="660.8"
              y1="567.2"
              x2="291.4"
              y2="663.1"
            >
              <stop offset="0" style={{ stopColor: SIGNAL, stopOpacity: 0 }} />
              <stop offset="1" style={{ stopColor: SIGNAL }} />
            </linearGradient>
            <clipPath id="boot-foot">
              <rect x="328" y="0" width="696" height="709.5" />
            </clipPath>
          </defs>
          <path visibility="hidden" data-corner d="M236 221H346V233.5H248.5V331H236Z" />
          <path visibility="hidden" data-corner d="M788 221H678V233.5H775.5V331H788Z" />
          <path visibility="hidden" data-corner d="M788 787H678V774.5H775.5V677H788Z" />
          <path visibility="hidden" data-corner d="M236 787H346V774.5H248.5V677H236Z" />
          <path visibility="hidden" data-part="beam" d="M365 362H600.3L440.6 533.5Z" fill="url(#boot-top)" />
          <path
            visibility="hidden"
            data-part="beam"
            d="M560.1 452.8L661 663H364.3Z"
            fill="url(#boot-bottom)"
          />
          <path visibility="hidden" data-part="top" d="M328 314H645L617.5 343.5H328Z" />
          <rect visibility="hidden" data-part="bottom" x="328" y="681" width="367.5" height="28.5" />
          <circle visibility="hidden" data-part="dot" cx="657" cy="506" r="18.5" />
          <g visibility="hidden" data-part="diag" clipPath="url(#boot-foot)">
            <line
              data-stroke
              x1="704.4"
              y1="298"
              x2="287.8"
              y2="745"
              stroke={SIGNAL}
              strokeWidth="28.5"
              strokeLinecap="round"
            />
          </g>
        </svg>
      </div>
      <div
        data-name
        className="invisible absolute top-[calc(46%+124px)] left-1/2 flex -translate-x-1/2 flex-col items-center gap-2"
      >
        <span
          data-word
          className="inline-block min-w-[9ch] text-center text-[26px] font-[700] tracking-[0.01em] text-text-1 [font-stretch:72%]"
        >
          {level === "calm" ? NAME : ""}
        </span>
      </div>
    </div>
  );
}
