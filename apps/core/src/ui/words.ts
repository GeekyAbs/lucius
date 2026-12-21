import {
  addDays,
  daysBetween,
  type BuildAsk,
  type Change,
  type Channel,
  type IsoDate,
  type LineStatus,
  type Part,
  type PartRisk,
  type WorkItem,
} from "@lucius/domain";

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const SHORT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
/** "Jan 16". Dates are calendar days, so they are read in UTC and never shift with the viewer. */
export const day = (date: IsoDate) => SHORT.format(new Date(`${date}T00:00:00Z`));

export const todayIso = () => new Date().toISOString().slice(0, 10) as IsoDate;

/** The dimension line's label: how far apart the part and the build are. */
export function gap(risk: PartRisk): string {
  if (risk.level === "arrived") return "Arrived";
  if (risk.margin === null) return risk.need ? "No ship date yet" : "Nothing waits on it";
  if (risk.margin === 0) return "Lands the day it is needed";
  return risk.margin < 0
    ? `${plural(-risk.margin, "day")} late`
    : `${plural(risk.margin, "day")} spare`;
}

export const STATUS: Record<LineStatus, string> = {
  pending: "Not confirmed",
  confirmed: "Confirmed",
  partial: "Partly confirmed",
  delayed: "Delayed",
  disputed: "Wrong or short",
  received: "Arrived",
};

export function quantity({ line }: Part): string {
  const { qtyOrdered, qtyConfirmed, uom } = line;
  if (qtyConfirmed === null) return `${qtyOrdered} ${uom} ordered`;
  if (qtyConfirmed === qtyOrdered) return `${qtyOrdered} ${uom}, all confirmed`;
  return `${qtyConfirmed} of ${qtyOrdered} ${uom} confirmed`;
}

const HOW: Record<Channel, string> = {
  reply: "by email",
  call: "on the phone",
  link: "through the confirm link",
};
export const how = (channel: Channel) => HOW[channel];

/** What a part does to one piece of work further down: the worst case, as Lucius assumes no slack. */
export function knockOn(part: Part, item: WorkItem): IsoDate | null {
  const { margin } = part.risk;
  if (margin === null || margin >= 0 || !item.due) return null;
  return addDays(item.due, -margin);
}

const late = (parts: readonly Part[]) => parts.filter(({ risk }) => risk.level === "late");

/** The one sentence at the top of the order panel. */
export function orderHeadline(parts: readonly Part[]): string {
  const open = parts.filter(({ risk }) => risk.level !== "arrived");
  if (parts.length === 0) return "This order has no lines yet.";
  if (open.length === 0) return "Everything on this order has arrived.";
  const behind = late(open);
  const first = behind[0];
  if (first && behind.length === 1 && first.risk.need) {
    return `${first.line.partNumber} lands ${gap(first.risk)}: ${first.risk.need.summary} needs it ${day(first.risk.need.due!)}.`;
  }
  if (behind.length > 1) {
    return `${behind.length} of ${open.length} open lines land after the build needs them.`;
  }
  const dated = open.filter(({ risk }) => risk.margin !== null);
  if (dated.length === 0)
    return "No ship dates yet, so Lucius cannot tell whether the build is safe.";
  const tightest = Math.min(...dated.map(({ risk }) => risk.margin!));
  const undated = open.filter(({ risk }) => risk.expected === null).length;
  const rest = undated > 0 ? ` ${undatedText(undated)}` : "";
  return tightest === 0
    ? `On time, with no day to spare on the tightest line.${rest}`
    : `On time, with ${plural(tightest, "day")} to spare on the tightest line.${rest}`;
}

/** The one sentence at the top of the build panel. */
export function buildHeadline(item: WorkItem, parts: readonly Part[]): string {
  if (parts.length === 0) return "No purchase order line holds this up.";
  const behind = late(parts);
  if (behind.length === 0) {
    const undated = parts.filter(({ risk }) => risk.expected === null).length;
    return undated === 0
      ? `All ${plural(parts.length, "part")} it waits on are due in time.`
      : `None of the ${plural(parts.length, "part")} it waits on is late yet. ${undatedText(undated)}`;
  }
  const worst = behind
    .map((part) => knockOn(part, item))
    .filter((date) => date !== null)
    .sort()
    .at(-1);
  const slip = worst && item.due ? ` It could move from ${day(item.due)} to ${day(worst)}.` : "";
  return `${behind.length} of the ${plural(parts.length, "part")} it waits on ${behind.length === 1 ? "lands" : "land"} late.${slip}`;
}

const currencyFormat = (currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency });

/** How many minor units make one: 100 for USD, 1 for JPY, 1000 for KWD. */
export const minorPerUnit = (currency: string) =>
  10 ** (currencyFormat(currency).resolvedOptions().maximumFractionDigits ?? 2);

const money = (minor: number, currency: string) =>
  currencyFormat(currency).format(minor / minorPerUnit(currency));

/** "1 line has no ship date yet, so it is not counted." */
const undatedText = (count: number) =>
  count === 1
    ? "1 line has no ship date yet, so it is not counted."
    : `${count} lines have no ship date yet, so they are not counted.`;

/** A change in the words a buyer uses. */
export function describeChange(change: Change, part?: Part): string {
  switch (change.kind) {
    case "ship_date":
      return `Ship on ${day(change.value)}${part?.line.promised ? ` instead of ${day(part.line.promised)}` : ""}`;
    case "quantity":
      return `Ship ${change.value}${part ? ` of ${part.line.qtyOrdered}` : ""}`;
    case "price": {
      const was = part
        ? ` (ordered at ${money(part.line.unitPrice.amountMinor, part.line.unitPrice.currency)})`
        : "";
      return `Charge ${money(change.value.amountMinor, change.value.currency)} each${was}`;
    }
    case "substitution":
      return `Send ${change.value.partNumber}${change.value.description ? `, ${change.value.description},` : ""} instead`;
    case "backorder":
      return `Hold back ${change.value.qty}${change.value.until ? ` until ${day(change.value.until)}` : ""}`;
    case "confirmation":
      return "Ships as ordered";
    case "check_back":
      return `Asks to be contacted again on ${day(change.value)}`;
    case "tracking_number":
      return `Shipped, tracking ${change.value.number}`;
    case "lead_time":
      return `Takes ${plural(change.value, "day")} from order to shipment`;
    case "unit":
      return `Sell in "${change.value}"${part ? ` instead of "${part.line.uom}"` : ""}`;
    case "payment_terms":
      return `Payment terms: ${change.value}`;
  }
}

/** Card reasons come from the decide step; say them as a person would. */
export const reason = (text: string) =>
  text.startsWith("confidence")
    ? "Lucius is not sure it read this right"
    : text.charAt(0).toUpperCase() + text.slice(1);

export function askText(ask: BuildAsk, supplier: string): string {
  return ask.playbook === "expedite"
    ? `${ask.because.key} moved up to ${day(ask.because.to)}. Ask ${supplier} to ship ${ask.lineKey} by ${day(ask.askFor)}?`
    : `${ask.because.key} moved out to ${day(ask.because.to)}. Offer ${supplier} until ${day(ask.askFor)} for ${ask.lineKey}?`;
}

/** When the order was last emailed, and whether another email may go today. */
export function chaseText(chase: { lastChasedAt: string | null; unanswered: number }, now: Date) {
  if (!chase.lastChasedAt) return { text: "Not emailed by Lucius yet.", canChase: true };
  const at = new Date(chase.lastChasedAt);
  const hours = (now.getTime() - at.getTime()) / 3_600_000;
  const when = day(chase.lastChasedAt.slice(0, 10) as IsoDate);
  const quiet =
    chase.unanswered > 0
      ? `Emailed ${plural(chase.unanswered, "time")} without an answer, last on ${when}.`
      : `Last emailed ${when}; the supplier has answered since.`;
  return { text: quiet, canChase: hours >= 24 };
}

/** The shared date axis: a little either side of every date on screen, and today. */
export function scaleFor(
  parts: readonly Part[],
  today: IsoDate,
  extra: readonly (IsoDate | null)[] = [],
) {
  const dates = [
    today,
    ...extra,
    ...parts.flatMap(({ line, risk }) => [line.promised, risk.expected, risk.need?.due ?? null]),
  ]
    .filter((date): date is IsoDate => date !== null)
    .sort();
  const start = addDays(dates[0]!, -2);
  const end = addDays(dates.at(-1)!, 3);
  const span = Math.max(1, daysBetween(start, end));
  const at = (date: IsoDate) => Math.min(100, Math.max(0, (daysBetween(start, date) / span) * 100));
  // Weekly ticks on Mondays.
  const ticks: IsoDate[] = [];
  for (let d = start; daysBetween(d, end) >= 0; d = addDays(d, 1)) {
    if (new Date(`${d}T00:00:00Z`).getUTCDay() === 1) ticks.push(d);
  }
  // About six labels fit above a track; more print over each other.
  const every = Math.ceil(ticks.length / 6);
  return { start, end, at, ticks: ticks.filter((_, i) => i % every === 0) };
}
export type Scale = ReturnType<typeof scaleFor>;

/** What went wrong, without the words Forge puts in front of our own sentence. */
export const failure = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(
    /^There was an error invoking the function - /,
    "",
  );
