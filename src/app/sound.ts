import type { SoundLevel, SoundPack } from "@/bindings";

export type Cue =
  | "tick"
  | "toggle"
  | "sweep"
  | "snooze"
  | "close"
  | "reopen"
  | "done"
  | "send"
  | "plan"
  | "undo"
  | "error"
  | "notify"
  | "boot";

const QUIET: ReadonlySet<Cue> = new Set(["tick", "toggle"]);

let prefs: { level: SoundLevel; pack: SoundPack; volume: number } = {
  level: "actions",
  pack: "sonar",
  volume: 45,
};

export function setSoundPrefs(next: typeof prefs) {
  prefs = next;
  if (master && ctx) master.gain.setTargetAtTime(gainFor(next.volume), ctx.currentTime, 0.02);
}

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let echo: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
const last = new Map<Cue, number>();

const gainFor = (volume: number) => (Math.max(0, Math.min(100, volume)) / 100) ** 1.6 * 0.9;

function audio(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor({ latencyHint: "interactive" });
  } catch {
    return null;
  }
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.ratio.value = 4;
  master = ctx.createGain();
  master.gain.value = gainFor(prefs.volume);
  master.connect(comp).connect(ctx.destination);
  const delay = ctx.createDelay(1);
  delay.delayTime.value = 0.16;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.32;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = 2400;
  echo = ctx.createGain();
  echo.gain.value = 0.5;
  echo.connect(delay);
  delay.connect(tone).connect(feedback).connect(delay);
  tone.connect(master);
  const n = ctx.sampleRate * 0.5;
  noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
  return ctx;
}

interface Tone {
  f: number;
  to?: number;
  at?: number;
  dur: number;
  gain: number;
  type?: OscillatorType;
  attack?: number;
  wet?: boolean;
}

function tone(c: AudioContext, t: Tone) {
  if (!master) return;
  const t0 = c.currentTime + (t.at ?? 0);
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = t.type ?? "sine";
  o.frequency.setValueAtTime(t.f, t0);
  if (t.to) o.frequency.exponentialRampToValueAtTime(t.to, t0 + t.dur * 0.8);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(t.gain, t0 + (t.attack ?? 0.005));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + t.dur);
  o.connect(g);
  g.connect(master);
  if (t.wet && echo) g.connect(echo);
  o.start(t0);
  o.stop(t0 + t.dur + 0.05);
}

interface Noise {
  at?: number;
  dur: number;
  gain: number;
  f: number;
  to?: number;
  q?: number;
  type?: BiquadFilterType;
}

function noise(c: AudioContext, n: Noise) {
  if (!master || !noiseBuf) return;
  const t0 = c.currentTime + (n.at ?? 0);
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const filter = c.createBiquadFilter();
  filter.type = n.type ?? "bandpass";
  filter.frequency.setValueAtTime(n.f, t0);
  if (n.to) filter.frequency.exponentialRampToValueAtTime(n.to, t0 + n.dur);
  filter.Q.value = n.q ?? 1.2;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(n.gain, t0 + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.dur);
  src.connect(filter).connect(g).connect(master);
  src.start(t0);
  src.stop(t0 + n.dur + 0.02);
}

function mallet(c: AudioContext, f: number, at = 0, gain = 0.22) {
  tone(c, { f, at, dur: 0.6, gain, attack: 0.002 });
  tone(c, { f: f * 2.76, at, dur: 0.18, gain: gain * 0.35, attack: 0.002 });
  tone(c, { f: f * 5.4, at, dur: 0.07, gain: gain * 0.15, attack: 0.001 });
}

const SONAR: Record<Cue, (c: AudioContext) => void> = {
  tick: (c) => tone(c, { f: 1900, dur: 0.035, gain: 0.05 }),
  toggle: (c) => tone(c, { f: 1300, to: 1600, dur: 0.06, gain: 0.08 }),
  sweep: (c) => {
    tone(c, { f: 640, to: 1280, dur: 0.11, gain: 0.16 });
    tone(c, { f: 1280, at: 0.07, dur: 0.22, gain: 0.1, wet: true });
  },
  snooze: (c) => tone(c, { f: 900, to: 480, dur: 0.24, gain: 0.14, wet: true }),
  close: (c) => {
    tone(c, { f: 523, dur: 0.12, gain: 0.14, type: "triangle" });
    tone(c, { f: 784, at: 0.08, dur: 0.26, gain: 0.12, type: "triangle", wet: true });
  },
  reopen: (c) => {
    tone(c, { f: 784, dur: 0.12, gain: 0.12, type: "triangle" });
    tone(c, { f: 523, at: 0.08, dur: 0.22, gain: 0.12, type: "triangle" });
  },
  done: (c) => {
    for (const [i, f] of [523, 659, 784, 1046].entries())
      tone(c, { f, at: i * 0.07, dur: 0.5 - i * 0.05, gain: 0.11, wet: i === 3 });
  },
  send: (c) => {
    noise(c, { dur: 0.18, gain: 0.12, f: 700, to: 3200, q: 0.9 });
    tone(c, { f: 990, at: 0.1, dur: 0.18, gain: 0.08 });
  },
  plan: (c) => {
    tone(c, { f: 1175, dur: 0.07, gain: 0.1 });
    tone(c, { f: 1568, at: 0.07, dur: 0.14, gain: 0.09 });
  },
  undo: (c) => tone(c, { f: 1320, to: 620, dur: 0.16, gain: 0.12 }),
  error: (c) => {
    tone(c, { f: 220, dur: 0.12, gain: 0.12, type: "triangle" });
    tone(c, { f: 185, at: 0.13, dur: 0.18, gain: 0.12, type: "triangle" });
  },
  notify: (c) => {
    tone(c, { f: 1046, dur: 0.7, gain: 0.16, wet: true, attack: 0.003 });
    tone(c, { f: 1568, at: 0.02, dur: 0.25, gain: 0.04 });
  },
  boot: (c) => {
    tone(c, { f: 110, to: 220, dur: 0.9, gain: 0.08, attack: 0.25 });
    tone(c, { f: 880, at: 0.55, dur: 0.9, gain: 0.12, wet: true });
    tone(c, { f: 1318, at: 0.75, dur: 0.6, gain: 0.06, wet: true });
  },
};

const RELAY: Record<Cue, (c: AudioContext) => void> = {
  tick: (c) => noise(c, { dur: 0.012, gain: 0.12, f: 4200, type: "highpass" }),
  toggle: (c) => {
    noise(c, { dur: 0.014, gain: 0.2, f: 3000, q: 2 });
    noise(c, { at: 0.04, dur: 0.012, gain: 0.12, f: 2200, q: 2 });
  },
  sweep: (c) => {
    noise(c, { dur: 0.02, gain: 0.28, f: 2600, q: 3 });
    noise(c, { at: 0.06, dur: 0.05, gain: 0.16, f: 1400, to: 900, q: 2 });
  },
  snooze: (c) => noise(c, { dur: 0.12, gain: 0.22, f: 600, to: 260, q: 1.5, type: "lowpass" }),
  close: (c) => {
    noise(c, { dur: 0.018, gain: 0.32, f: 1800, q: 4 });
    tone(c, { f: 150, dur: 0.08, gain: 0.14, type: "triangle" });
  },
  reopen: (c) => {
    tone(c, { f: 150, dur: 0.06, gain: 0.12, type: "triangle" });
    noise(c, { at: 0.05, dur: 0.018, gain: 0.28, f: 2400, q: 4 });
  },
  done: (c) => {
    for (const i of [0, 1, 2]) noise(c, { at: i * 0.06, dur: 0.02, gain: 0.24, f: 1800 + i * 600, q: 4 });
  },
  send: (c) => noise(c, { dur: 0.16, gain: 0.16, f: 900, to: 4000, q: 1 }),
  plan: (c) => {
    noise(c, { dur: 0.015, gain: 0.22, f: 3000, q: 3 });
    noise(c, { at: 0.07, dur: 0.015, gain: 0.18, f: 3600, q: 3 });
  },
  undo: (c) => noise(c, { dur: 0.1, gain: 0.18, f: 3000, to: 800, q: 2 }),
  error: (c) => {
    noise(c, { dur: 0.05, gain: 0.25, f: 300, q: 2, type: "lowpass" });
    noise(c, { at: 0.09, dur: 0.05, gain: 0.25, f: 260, q: 2, type: "lowpass" });
  },
  notify: (c) => {
    tone(c, { f: 1760, dur: 0.06, gain: 0.08, type: "square" });
    tone(c, { f: 1760, at: 0.12, dur: 0.06, gain: 0.08, type: "square" });
  },
  boot: (c) => {
    for (const i of [0, 1, 2, 3]) noise(c, { at: i * 0.11, dur: 0.02, gain: 0.2, f: 1200 + i * 500, q: 3 });
    tone(c, { f: 90, at: 0.45, dur: 0.4, gain: 0.1, type: "triangle" });
  },
};

const GLASS: Record<Cue, (c: AudioContext) => void> = {
  tick: (c) => tone(c, { f: 2093, dur: 0.05, gain: 0.04, attack: 0.002 }),
  toggle: (c) => mallet(c, 1568, 0, 0.1),
  sweep: (c) => {
    mallet(c, 784);
    mallet(c, 1175, 0.07, 0.16);
  },
  snooze: (c) => {
    mallet(c, 659, 0, 0.16);
    mallet(c, 494, 0.09, 0.14);
  },
  close: (c) => {
    mallet(c, 587, 0, 0.18);
    mallet(c, 880, 0.08, 0.16);
  },
  reopen: (c) => {
    mallet(c, 880, 0, 0.16);
    mallet(c, 587, 0.08, 0.16);
  },
  done: (c) => {
    for (const [i, f] of [523, 659, 784, 1046].entries()) mallet(c, f, i * 0.08, 0.15);
  },
  send: (c) => {
    mallet(c, 988, 0, 0.14);
    mallet(c, 1319, 0.06, 0.12);
  },
  plan: (c) => mallet(c, 1319, 0, 0.14),
  undo: (c) => {
    mallet(c, 1175, 0, 0.12);
    mallet(c, 784, 0.07, 0.12);
  },
  error: (c) => {
    mallet(c, 311, 0, 0.18);
    mallet(c, 294, 0.12, 0.18);
  },
  notify: (c) => {
    mallet(c, 1319, 0, 0.18);
    mallet(c, 1760, 0.12, 0.16);
  },
  boot: (c) => {
    for (const [i, f] of [392, 523, 784, 1046].entries()) mallet(c, f, 0.15 + i * 0.12, 0.13);
  },
};

const PACKS: Record<SoundPack, Record<Cue, (c: AudioContext) => void>> = {
  sonar: SONAR,
  relay: RELAY,
  glass: GLASS,
};

export function play(cue: Cue, opts: { force?: boolean; pack?: SoundPack } = {}) {
  if (!opts.force) {
    if (prefs.level === "off" || prefs.volume <= 0) return;
    if (prefs.level === "actions" && QUIET.has(cue)) return;
  }
  const c = audio();
  if (!c) return;
  if (c.state === "suspended") void c.resume();
  const now = performance.now();
  if (now - (last.get(cue) ?? 0) < 40) return;
  last.set(cue, now);
  try {
    PACKS[opts.pack ?? prefs.pack][cue](c);
  } catch {}
}

export function warmAudio() {
  const c = audio();
  if (c?.state === "suspended") void c.resume();
}

export function primeAudio() {
  const wake = () => {
    if (prefs.level !== "off") {
      const c = audio();
      if (c?.state === "suspended") void c.resume();
    }
  };
  window.addEventListener("pointerdown", wake, { once: true, capture: true });
  window.addEventListener("keydown", wake, { once: true, capture: true });
}
