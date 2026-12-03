const pad = (n: number) => String(n).padStart(2, "0");

export function dayOf(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function today(): string {
  return dayOf(new Date());
}

export function parseDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return dayOf(d);
}

export function weekday(day: string): number {
  const w = parseDay(day).getDay();
  return w === 0 ? 7 : w;
}

export function startOfWeek(day: string): string {
  return addDays(day, 1 - weekday(day));
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86_400_000);
}

export function dayAt(day: string, minutes: number): number {
  const d = parseDay(day);
  d.setMinutes(minutes);
  return d.getTime();
}

export function isDay(v: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && dayOf(parseDay(v)) === v;
}

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const LONG_WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: "long" });
const MONTH_DAY = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const FULL = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" });

export function weekdayShort(day: string): string {
  return WEEKDAY.format(parseDay(day));
}

export function monthDay(day: string): string {
  return MONTH_DAY.format(parseDay(day));
}

export function fullDay(day: string): string {
  return FULL.format(parseDay(day));
}

export type PlanTone = "late" | "today" | "soon" | "later";

export function planLabel(day: string, base = today()): { text: string; short: string; tone: PlanTone } {
  const d = daysBetween(base, day);
  if (d < 0) {
    const n = -d;
    return { text: n === 1 ? "1 day late" : `${n} days late`, short: `${n}d late`, tone: "late" };
  }
  if (d === 0) return { text: "Today", short: "Today", tone: "today" };
  if (d === 1) return { text: "Tomorrow", short: "Tmrw", tone: "soon" };
  if (d < 7) return { text: LONG_WEEKDAY.format(parseDay(day)), short: weekdayShort(day), tone: "soon" };
  return { text: monthDay(day), short: monthDay(day), tone: "later" };
}
