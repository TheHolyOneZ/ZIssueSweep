const UNITS: [Intl.RelativeTimeFormatUnit, number, string][] = [
  ["year", 31536000, "y"],
  ["month", 2592000, "mo"],
  ["week", 604800, "w"],
  ["day", 86400, "d"],
  ["hour", 3600, "h"],
  ["minute", 60, "m"],
];

export function ago(ms: number | null | undefined, now = Date.now()): string {
  if (!ms) return "";
  const seconds = Math.round((now - ms) / 1000);
  if (seconds < 45) return "now";
  for (const [, size, short] of UNITS) {
    if (Math.abs(seconds) >= size) return `${Math.floor(seconds / size)}${short}`;
  }
  return "now";
}

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

export function agoLong(ms: number | null | undefined, now = Date.now()): string {
  if (!ms) return "";
  const seconds = Math.round((ms - now) / 1000);
  if (Math.abs(seconds) < 45) return "just now";
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return rtf.format(Math.round(seconds / 60), "minute");
}

export function until(ms: number | null | undefined, now = Date.now()): string {
  if (!ms) return "";
  const seconds = Math.max(0, Math.round((ms - now) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d`;
}

const FULL = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const SHORT = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const SHORT_YEAR = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

export function fullDate(ms: number | null | undefined): string {
  if (!ms) return "";
  return FULL.format(ms);
}

export function shortDate(ms: number | null | undefined): string {
  if (!ms) return "";
  const sameYear = new Date(ms).getFullYear() === new Date().getFullYear();
  return (sameYear ? SHORT : SHORT_YEAR).format(ms);
}

export function dayLabel(ms: number, now = new Date()): string {
  const date = new Date(ms);
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((startOf(now) - startOf(date)) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return date.toLocaleDateString(undefined, { weekday: "long" });
  return date.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

export interface SnoozePreset {
  id: string;
  label: string;
  hint: string;
  until: number;
}

export function snoozePresets(now = new Date()): SnoozePreset[] {
  const later = new Date(now.getTime() + 3 * 3600 * 1000);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0);
  const weekend = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + ((6 - now.getDay() + 7) % 7 || 7),
    10,
    0,
    0,
  );
  const nextWeek = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + ((8 - now.getDay()) % 7 || 7),
    9,
    0,
    0,
  );
  const month = new Date(now.getFullYear(), now.getMonth() + 1, now.getDate(), 9, 0, 0);
  const fmt = (d: Date) =>
    d.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
  return [
    { id: "later", label: "Later today", hint: fmt(later), until: later.getTime() },
    { id: "tomorrow", label: "Tomorrow", hint: fmt(tomorrow), until: tomorrow.getTime() },
    { id: "weekend", label: "This weekend", hint: fmt(weekend), until: weekend.getTime() },
    { id: "week", label: "Next week", hint: fmt(nextWeek), until: nextWeek.getTime() },
    {
      id: "month",
      label: "In a month",
      hint: month.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      until: month.getTime(),
    },
  ];
}
