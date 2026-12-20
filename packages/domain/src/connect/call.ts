import type { CallWindow } from "./settings.ts";

const E164 = /^\+[1-9]\d{6,14}$/;

/** E.164 digits from a typed number ("+1-312 555 0142"), or null when it cannot be one. */
export function normalizePhone(raw: string): string | null {
  const digits = raw.trim().replace(/[\s-]/g, "");
  return E164.test(digits) ? digits : null;
}

/** Is `at` inside the call window, on a weekday, read in the supplier's time zone? Start inclusive, end exclusive. */
export function withinCallWindow(at: Date, timeZone: string, window: CallWindow): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "numeric",
    hourCycle: "h23",
    weekday: "short",
    timeZone,
  }).formatToParts(at);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const weekday = parts.find((part) => part.type === "weekday")?.value;
  if (weekday === "Sat" || weekday === "Sun") return false;
  return hour >= window.startHour && hour < window.endHour;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The call timestamps still inside the 24-hour cap window. */
export function recentCalls(recent: string[], now: Date): string[] {
  const cutoff = now.getTime() - DAY_MS;
  return recent.filter((iso) => {
    const at = Date.parse(iso);
    return Number.isFinite(at) && at > cutoff;
  });
}

/** True when fewer than `cap` calls to this contact happened in the last 24 hours. */
export function capAllows(recent: string[], now: Date, cap: number): boolean {
  return recentCalls(recent, now).length < cap;
}
