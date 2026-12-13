import type { IconName } from "./paths";

type Build = (q: (sel: string) => Element[], tl: GSAPTimeline) => void;

const p = (name: string) => `[data-p="${name}"]`;

export const ICON_MOTION: Partial<Record<IconName, Build>> = {
  inbox: (q, tl) => {
    tl.fromTo(
      q(p("drop")),
      { y: -3, opacity: 0.2 },
      { y: 0, opacity: 1, duration: 0.32, ease: "bounce.out" },
    );
  },
  pulls: (q, tl) => {
    tl.to(q(p("head")), { x: -1.6, duration: 0.16, ease: "power2.out" }).to(q(p("head")), {
      x: 0,
      duration: 0.4,
      ease: "elastic.out(1, 0.4)",
    });
  },
  board: (q, tl) => {
    tl.fromTo(
      q(p("col")),
      { scaleY: 0.6, transformOrigin: "50% 0%" },
      { scaleY: 1, duration: 0.36, ease: "back.out(2)", stagger: 0.05 },
    );
  },
  overview: (q, tl) => {
    tl.to(q(p("beam")), { rotation: 360, svgOrigin: "10 10", duration: 0.7, ease: "power2.inOut" }, 0).fromTo(
      q(p("blip")),
      { scale: 0.2, transformOrigin: "50% 50%" },
      { scale: 1.4, duration: 0.2, yoyo: true, repeat: 1 },
      0.35,
    );
  },
  activity: (q, tl) => {
    tl.fromTo(
      q(p("line")),
      { drawSVG: "0% 0%" },
      { drawSVG: "0% 100%", duration: 0.5, ease: "power2.inOut" },
    );
  },
  repos: (q, tl) => {
    tl.to(q(p("l1")), { y: -1.6, duration: 0.2 }, 0)
      .to(q(p("l3")), { y: 1.6, duration: 0.2 }, 0)
      .to([...q(p("l1")), ...q(p("l3"))], { y: 0, duration: 0.4, ease: "elastic.out(1, 0.5)" });
  },
  settings: (q, tl) => {
    tl.to(q(p("k1")), { x: 5, duration: 0.3, ease: "power3.inOut" }, 0)
      .to(q(p("k2")), { x: -5, duration: 0.3, ease: "power3.inOut" }, 0.05)
      .to(q(p("k3")), { x: 3, duration: 0.3, ease: "power3.inOut" }, 0.1);
  },
  session: (q, tl) => {
    tl.to(q(p("tl")), { x: 1.6, y: 1.6, duration: 0.24, ease: "lock" }, 0)
      .to(q(p("tr")), { x: -1.6, y: 1.6, duration: 0.24, ease: "lock" }, 0)
      .to(q(p("br")), { x: -1.6, y: -1.6, duration: 0.24, ease: "lock" }, 0)
      .to(q(p("bl")), { x: 1.6, y: -1.6, duration: 0.24, ease: "lock" }, 0)
      .fromTo(q(p("core")), { scale: 1, transformOrigin: "50% 50%" }, { scale: 0.6, duration: 0.2 }, 0.06);
  },
  search: (q, tl) => {
    tl.to([...q(p("lens")), ...q(p("handle"))], { rotation: -14, svgOrigin: "9 9", duration: 0.14 }).to(
      [...q(p("lens")), ...q(p("handle"))],
      { rotation: 0, duration: 0.5, ease: "elastic.out(1, 0.35)" },
    );
  },
  filter: (q, tl) => {
    tl.fromTo(
      q(p("funnel")),
      { scaleY: 0.86, transformOrigin: "50% 0%" },
      { scaleY: 1, duration: 0.4, ease: "elastic.out(1, 0.4)" },
    );
  },
  sort: (q, tl) => {
    tl.to(q(p("up")), { y: -2, duration: 0.18 }, 0)
      .to(q(p("down")), { y: 2, duration: 0.18 }, 0)
      .to([...q(p("up")), ...q(p("down"))], { y: 0, duration: 0.3, ease: "back.out(2)" });
  },
  plus: (q, tl) => {
    tl.to(q(p("cross")), { rotation: 90, svgOrigin: "10 10", duration: 0.3, ease: "back.out(2)" });
  },
  close: (q, tl) => {
    tl.to(q(p("cross")), { rotation: 90, svgOrigin: "10 10", duration: 0.3, ease: "back.out(2)" });
  },
  x: (q, tl) => {
    tl.to(q(p("cross")), { rotation: 90, svgOrigin: "10 10", duration: 0.26, ease: "back.out(2)" });
  },
  check: (q, tl) => {
    tl.fromTo(q(p("mark")), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.34, ease: "power2.out" });
  },
  sweep: (q, tl) => {
    tl.fromTo(
      q(p("ring")),
      { drawSVG: "0% 0%", rotation: -90, svgOrigin: "10 10" },
      { drawSVG: "0% 100%", duration: 0.42, ease: "power2.inOut" },
      0,
    ).fromTo(q(p("mark")), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.26, ease: "power2.out" }, 0.24);
  },
  snooze: (q, tl) => {
    tl.to(q(p("hand")), { rotation: 90, svgOrigin: "10 10.6", duration: 0.5, ease: "power3.inOut" }, 0)
      .to(q(p("min")), { rotation: 360, svgOrigin: "10 10.6", duration: 0.5, ease: "power3.inOut" }, 0)
      .fromTo(q(p("bell")), { y: 0 }, { y: -0.8, duration: 0.06, repeat: 5, yoyo: true }, 0);
  },
  reply: (q, tl) => {
    tl.to(q(p("arrow")), { x: -2.2, duration: 0.14, ease: "power2.out" }).to(q(p("arrow")), {
      x: 0,
      duration: 0.5,
      ease: "elastic.out(1, 0.35)",
    });
  },
  label: (q, tl) => {
    tl.to([...q(p("tag")), ...q(p("hole"))], {
      keyframes: { rotation: [0, -16, 11, -6, 3, 0] },
      svgOrigin: "6.6 6.8",
      duration: 0.7,
      ease: "power1.out",
    });
  },
  assign: (q, tl) => {
    tl.to([...q(p("head")), ...q(p("body"))], { y: -1.2, duration: 0.16 }, 0)
      .to([...q(p("head")), ...q(p("body"))], { y: 0, duration: 0.3, ease: "bounce.out" })
      .fromTo(
        q(p("plus")),
        { scale: 0.3, transformOrigin: "50% 50%" },
        { scale: 1, duration: 0.34, ease: "back.out(3)" },
        0.04,
      );
  },
  person: (q, tl) => {
    tl.to(q(p("head")), { y: -1.2, duration: 0.16 }).to(q(p("head")), {
      y: 0,
      duration: 0.3,
      ease: "bounce.out",
    });
  },
  react: (q, tl) => {
    tl.to(
      q(p("eyeR")),
      { scaleY: 0.1, transformOrigin: "50% 50%", duration: 0.08, yoyo: true, repeat: 1 },
      0.05,
    ).fromTo(
      q(p("smile")),
      { scaleX: 0.7, transformOrigin: "50% 50%" },
      { scaleX: 1.1, duration: 0.3, ease: "back.out(3)" },
      0,
    );
  },
  external: (q, tl) => {
    tl.to(q(p("arrow")), { x: 4, y: -4, opacity: 0, duration: 0.18, ease: "power2.in" })
      .set(q(p("arrow")), { x: -4, y: 4 })
      .to(q(p("arrow")), { x: 0, y: 0, opacity: 1, duration: 0.26, ease: "power3.out" });
  },
  link: (q, tl) => {
    tl.to(q(p("left")), { x: -1.6, y: 1.6, duration: 0.16 }, 0)
      .to(q(p("right")), { x: 1.6, y: -1.6, duration: 0.16 }, 0)
      .to(q(p("mid")), { opacity: 0, duration: 0.1 }, 0)
      .to([...q(p("left")), ...q(p("right"))], { x: 0, y: 0, duration: 0.4, ease: "elastic.out(1, 0.45)" })
      .to(q(p("mid")), { opacity: 1, duration: 0.1 }, "<0.1");
  },
  pin: (q, tl) => {
    tl.fromTo(q(p("pin")), { y: -3 }, { y: 0, duration: 0.4, ease: "bounce.out" });
  },
  mute: (q, tl) => {
    tl.fromTo(
      q(p("x")),
      { scale: 0.2, transformOrigin: "50% 50%" },
      { scale: 1, duration: 0.3, ease: "back.out(3)" },
    );
  },
  image: (q, tl) => {
    tl.fromTo(
      q(p("hill")),
      { drawSVG: "0%" },
      { drawSVG: "100%", duration: 0.4, ease: "power2.inOut" },
      0,
    ).fromTo(q(p("sun")), { y: 4 }, { y: 0, duration: 0.36, ease: "back.out(2)" }, 0.06);
  },
  bell: (q, tl) => {
    tl.to(q(p("bell")), {
      keyframes: { rotation: [0, 14, -12, 8, -4, 0] },
      svgOrigin: "10 3",
      duration: 0.7,
    });
  },
  trash: (q, tl) => {
    tl.to(q(p("lid")), { y: -2.4, rotation: -14, svgOrigin: "4 5", duration: 0.22, ease: "power2.out" });
  },
  merge: (q, tl) => {
    tl.fromTo(
      q(p("arc")),
      { drawSVG: "0%" },
      { drawSVG: "100%", duration: 0.4, ease: "power2.inOut" },
    ).fromTo(
      q(p("tip")),
      { scale: 0.4, transformOrigin: "50% 50%" },
      { scale: 1, duration: 0.3, ease: "back.out(3)" },
      "-=0.1",
    );
  },
  approve: (q, tl) => {
    tl.to(q(p("badge")), { rotation: 30, svgOrigin: "10 10", duration: 0.4, ease: "power2.out" }, 0).fromTo(
      q(p("mark")),
      { drawSVG: "0%" },
      { drawSVG: "100%", duration: 0.3, ease: "power2.out" },
      0.1,
    );
  },
  changes: (q, tl) => {
    tl.to(q(p("flip")), { scaleY: -1, transformOrigin: "50% 50%", duration: 0.3, ease: "power2.inOut" });
  },
  comment: (q, tl) => {
    tl.fromTo(q(p("dot")), { y: 0 }, { y: -1.4, duration: 0.14, yoyo: true, repeat: 1, stagger: 0.07 });
  },
  edit: (q, tl) => {
    tl.to(q(p("pen")), { x: 1.4, y: -1.4, duration: 0.16 })
      .to(q(p("pen")), { x: 0, y: 0, duration: 0.36, ease: "elastic.out(1, 0.4)" })
      .fromTo(q(p("line")), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.3 }, 0);
  },
  more: (q, tl) => {
    tl.fromTo(q(p("d")), { y: 0 }, { y: -1.8, duration: 0.12, yoyo: true, repeat: 1, stagger: 0.06 });
  },
  chevronDown: (q, tl) => {
    tl.to(q(p("v")), { y: 1.6, duration: 0.16 }).to(q(p("v")), { y: 0, duration: 0.3, ease: "back.out(3)" });
  },
  chevronUp: (q, tl) => {
    tl.to(q(p("v")), { y: -1.6, duration: 0.16 }).to(q(p("v")), { y: 0, duration: 0.3, ease: "back.out(3)" });
  },
  chevronRight: (q, tl) => {
    tl.to(q(p("v")), { x: 1.6, duration: 0.16 }).to(q(p("v")), { x: 0, duration: 0.3, ease: "back.out(3)" });
  },
  chevronLeft: (q, tl) => {
    tl.to(q(p("v")), { x: -1.6, duration: 0.16 }).to(q(p("v")), { x: 0, duration: 0.3, ease: "back.out(3)" });
  },
  back: (q, tl) => {
    tl.to(q(p("arrow")), { x: -2, duration: 0.16 }).to(q(p("arrow")), {
      x: 0,
      duration: 0.3,
      ease: "back.out(3)",
    });
  },
  forward: (q, tl) => {
    tl.to(q(p("arrow")), { x: 2, duration: 0.16 }).to(q(p("arrow")), {
      x: 0,
      duration: 0.3,
      ease: "back.out(3)",
    });
  },
  sidebar: (q, tl) => {
    tl.to(q(p("bar")), { x: 3, duration: 0.2 }).to(q(p("bar")), {
      x: 0,
      duration: 0.36,
      ease: "elastic.out(1, 0.45)",
    });
  },
  refresh: (q, tl) => {
    tl.to(q(p("spin")), { rotation: 180, svgOrigin: "10 10", duration: 0.5, ease: "power3.inOut" });
  },
  undo: (q, tl) => {
    tl.to(q(p("spin")), { rotation: -50, svgOrigin: "10 10", duration: 0.2, ease: "power2.out" }).to(
      q(p("spin")),
      {
        rotation: 0,
        svgOrigin: "10 10",
        duration: 0.4,
        ease: "elastic.out(1, 0.4)",
      },
    );
  },
  issueOpen: (q, tl) => {
    tl.fromTo(
      q(p("dot")),
      { scale: 0.4, transformOrigin: "50% 50%" },
      { scale: 1, duration: 0.3, ease: "back.out(3)" },
    );
  },
  issueClosed: (q, tl) => {
    tl.fromTo(
      q(p("ring")),
      { drawSVG: "0%" },
      { drawSVG: "100%", duration: 0.34, ease: "power2.inOut" },
      0,
    ).fromTo(
      q(p("mark")),
      { scale: 0.3, transformOrigin: "50% 50%" },
      { scale: 1, duration: 0.3, ease: "back.out(3)" },
      0.24,
    );
  },
  notPlanned: (q, tl) => {
    tl.fromTo(
      q(p("ring")),
      { drawSVG: "0%" },
      { drawSVG: "100%", duration: 0.34, ease: "power2.inOut" },
      0,
    ).fromTo(q(p("slash")), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.2 }, 0.26);
  },
  note: (q, tl) => {
    tl.fromTo(
      q(p("lines")),
      { drawSVG: "0%" },
      { drawSVG: "100%", duration: 0.34, ease: "power2.out" },
    ).fromTo(q(p("fold")), { y: -1.5, x: 1.5 }, { y: 0, x: 0, duration: 0.3, ease: "back.out(2.4)" }, 0);
  },
  shapes: (q, tl) => {
    tl.to(q(p("s")), { rotation: 90, transformOrigin: "50% 50%", duration: 0.42, ease: "back.out(1.6)" }, 0)
      .to(q(p("c")), { y: -1.6, duration: 0.16, ease: "power2.out" }, 0)
      .to(q(p("c")), { y: 0, duration: 0.34, ease: "bounce.out" }, 0.16)
      .fromTo(
        q(p("t")),
        { scale: 1 },
        { scale: 1.14, transformOrigin: "50% 100%", duration: 0.14, yoyo: true, repeat: 1 },
        0.08,
      );
  },
  milestone: (q, tl) => {
    tl.to(q(p("flag")), {
      keyframes: { skewY: [0, -8, 6, -3, 0] },
      transformOrigin: "0% 50%",
      duration: 0.6,
    });
  },
  eye: (q, tl) => {
    tl.to(q(p("pupil")), { x: 1.6, duration: 0.18 })
      .to(q(p("pupil")), { x: -1.2, duration: 0.2 })
      .to(q(p("pupil")), { x: 0, duration: 0.3, ease: "back.out(2)" });
  },
  eyeOff: (q, tl) => {
    tl.fromTo(q(p("slash")), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.3 });
  },
  lock: (q, tl) => {
    tl.to(q(p("shackle")), { y: -1.6, duration: 0.16 }).to(q(p("shackle")), {
      y: 0,
      duration: 0.3,
      ease: "bounce.out",
    });
  },
  at: (q, tl) => {
    tl.fromTo(q(p("tail")), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.5, ease: "power2.inOut" });
  },
  sun: (q, tl) => {
    tl.to(q(p("spin")), { rotation: 90, svgOrigin: "10 10", duration: 0.5, ease: "power2.inOut" });
  },
  moon: (q, tl) => {
    tl.to(q(p("moon")), { rotation: -24, svgOrigin: "10 10", duration: 0.2 }).to(q(p("moon")), {
      rotation: 0,
      svgOrigin: "10 10",
      duration: 0.5,
      ease: "elastic.out(1, 0.4)",
    });
  },
  copy: (q, tl) => {
    tl.to(q(p("front")), { x: 1.4, y: 1.4, duration: 0.16 }).to(q(p("front")), {
      x: 0,
      y: 0,
      duration: 0.3,
      ease: "back.out(3)",
    });
  },
  logout: (q, tl) => {
    tl.to(q(p("arrow")), { x: 2, duration: 0.16 }).to(q(p("arrow")), {
      x: 0,
      duration: 0.3,
      ease: "back.out(3)",
    });
  },
  warning: (q, tl) => {
    tl.fromTo(q(p("bang")), { y: -1 }, { y: 0, duration: 0.3, ease: "bounce.out" });
  },
  rules: (q, tl) => {
    tl.fromTo(q(p("bolt")), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.4, ease: "power2.inOut" });
  },
  snippet: (q, tl) => {
    tl.fromTo(q(p("page")), { y: -1.2 }, { y: 0, duration: 0.3, ease: "bounce.out" });
  },
  globe: (q, tl) => {
    tl.fromTo(
      q(p("meridian")),
      { scaleX: 0.3, transformOrigin: "50% 50%" },
      { scaleX: 1, duration: 0.4, ease: "power2.out" },
    );
  },
  key: (q, tl) => {
    tl.to(q(p("shaft")), { rotation: 20, svgOrigin: "6.6 13.4", duration: 0.2 }).to(q(p("shaft")), {
      rotation: 0,
      svgOrigin: "6.6 13.4",
      duration: 0.4,
      ease: "elastic.out(1, 0.4)",
    });
  },
  terminal: (q, tl) => {
    tl.fromTo(q(p("prompt")), { opacity: 0.2 }, { opacity: 1, duration: 0.1, repeat: 3, yoyo: true });
  },
  views: (q, tl) => {
    tl.to(q(p("lens")), { x: -2, duration: 0.2 }).to(q(p("lens")), {
      x: 0,
      duration: 0.3,
      ease: "back.out(2)",
    });
  },
  stale: (q, tl) => {
    tl.to(q(p("hand")), { rotation: -360, svgOrigin: "10 10", duration: 0.6, ease: "power3.inOut" });
  },
  checks: (q, tl) => {
    tl.fromTo(q(p("mark")), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.4 });
  },
  code: (q, tl) => {
    tl.to(q(p("code")), { scaleX: 1.15, transformOrigin: "50% 50%", duration: 0.14, yoyo: true, repeat: 1 });
  },
  tasks: (q, tl) => {
    tl.fromTo(q(p("mark")), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.3 });
  },
  keyboard: (q, tl) => {
    tl.fromTo(q(p("keys")), { opacity: 0.3 }, { opacity: 1, duration: 0.2 });
  },
};
