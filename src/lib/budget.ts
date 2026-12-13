import type { RateBudget } from "@/bindings";

const CLOCK = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export function liveBudget(rate: RateBudget, now = Date.now()): RateBudget {
  return rate.resetAt <= now ? { ...rate, remaining: rate.limit } : rate;
}

export function refillNote(rate: RateBudget, now = Date.now()): string {
  if (rate.resetAt <= now || rate.remaining >= rate.limit) return "Refills every hour";
  return `Back to ${rate.limit} at ${CLOCK.format(rate.resetAt)}`;
}
