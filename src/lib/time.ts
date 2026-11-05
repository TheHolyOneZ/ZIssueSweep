const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31536000],
  ["month", 2592000],
  ["week", 604800],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const seconds = Math.round((now - new Date(iso).getTime()) / 1000);
  if (seconds < 45) return "now";
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) {
      const value = Math.floor(seconds / size);
      return `${value}${short(unit)}`;
    }
  }
  return "now";
}

function short(unit: Intl.RelativeTimeFormatUnit): string {
  switch (unit) {
    case "year":
      return "y";
    case "month":
      return "mo";
    case "week":
      return "w";
    case "day":
      return "d";
    case "hour":
      return "h";
    default:
      return "m";
  }
}

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

export function agoLong(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  if (Math.abs(seconds) < 45) return "just now";
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) {
      return rtf.format(Math.round(seconds / size), unit);
    }
  }
  return rtf.format(Math.round(seconds / 60), "minute");
}

export function until(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const seconds = Math.max(0, Math.round((new Date(iso).getTime() - now) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

export function fullDate(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function dayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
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

export function snoozePresets(now = new Date()): { label: string; hint: string; until: string }[] {
  const at = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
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
    { label: "Later today", hint: fmt(later), until: at(later) },
    { label: "Tomorrow", hint: fmt(tomorrow), until: at(tomorrow) },
    { label: "This weekend", hint: fmt(weekend), until: at(weekend) },
    { label: "Next week", hint: fmt(nextWeek), until: at(nextWeek) },
    {
      label: "In a month",
      hint: month.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      until: at(month),
    },
  ];
}
