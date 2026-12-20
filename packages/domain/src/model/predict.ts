import { addDays, daysBetween, type IsoDate, type IsoDateTime } from "../primitives/ids.ts";
import type { SupplierId } from "../primitives/ids.ts";
import type { HistoryEvent } from "./plan.ts";

/** Fewer deliveries than this say nothing about a supplier. */
const MIN_SAMPLES = 3;

/** How far a supplier's deliveries land from their promises, in days. */
export interface Drift {
  /** Median slip; negative when they usually ship early. */
  days: number;
  /** Median distance from that slip. */
  spread: number;
  /** Lines delivered. */
  samples: number;
}

/** One line on one order, as history names it. */
export interface OrderLine {
  supplierId: SupplierId;
  poNumber: string;
  lineNo: number;
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const high = sorted[middle] ?? 0;
  return sorted.length % 2 ? high : Math.round(((sorted[middle - 1] ?? 0) + high) / 2);
}

/** Every promise on a delivered line, measured against the day it arrived. Null without enough deliveries. */
export function supplierDrift(history: readonly HistoryEvent[]): Drift | null {
  const received = new Map<string, IsoDate>();
  for (const event of history) {
    if (event.kind === "actual") received.set(`${event.poNumber}#${event.lineNo}`, event.received);
  }
  const slips = history.flatMap((event) => {
    const actual =
      event.kind === "promise" ? received.get(`${event.poNumber}#${event.lineNo}`) : undefined;
    return event.kind === "promise" && actual ? [daysBetween(event.promised, actual)] : [];
  });
  const delivered = new Set(
    history.flatMap((event) => {
      const line = event.kind === "promise" ? `${event.poNumber}#${event.lineNo}` : "";
      return received.has(line) ? [line] : [];
    }),
  );
  if (delivered.size < MIN_SAMPLES) return null;
  const days = median(slips);
  return {
    days,
    spread: median(slips.map((slip) => Math.abs(slip - days))),
    samples: delivered.size,
  };
}

/**
 * When a promise will really land. A part that has not arrived cannot be predicted into the past,
 * so an overdue line is expected today at the earliest, track record or not.
 */
export function predictDate(
  promised: IsoDate | null,
  drift: Drift | null,
  today: IsoDate,
): IsoDate | null {
  if (!promised) return null;
  const likely = addDays(promised, drift?.days ?? 0);
  if (daysBetween(likely, today) > 0) return today;
  return drift ? likely : null;
}

const sameLine = (event: HistoryEvent, line: OrderLine) =>
  event.kind !== "reply" && event.poNumber === line.poNumber && event.lineNo === line.lineNo;

const promiseEvent = (line: OrderLine, promised: IsoDate, at: IsoDateTime): HistoryEvent => ({
  kind: "promise",
  supplierId: line.supplierId,
  poNumber: line.poNumber,
  lineNo: line.lineNo,
  at,
  promised,
});

const hasPromise = (history: readonly HistoryEvent[], line: OrderLine) =>
  history.some((event) => event.kind === "promise" && sameLine(event, line));

/**
 * A new promise on a line; the first time, the date it replaces goes in as well. With `agreed`
 * we asked for the change, so the old promises go: the delay is not the supplier's.
 */
export function recordPromise(
  history: readonly HistoryEvent[],
  line: OrderLine,
  {
    from,
    to,
    at,
    agreed,
  }: { from: IsoDate | null; to: IsoDate; at: IsoDateTime; agreed?: boolean },
): HistoryEvent[] {
  if (agreed) {
    const others = history.filter((event) => event.kind !== "promise" || !sameLine(event, line));
    return [...others, promiseEvent(line, to, at)];
  }
  const original = from && !hasPromise(history, line) ? [promiseEvent(line, from, at)] : [];
  return [...history, ...original, promiseEvent(line, to, at)];
}

/** The day a line arrived. Recorded once; returns `history` itself when it is already there. */
export function recordReceipt(
  history: readonly HistoryEvent[],
  line: OrderLine,
  { promised, received, at }: { promised: IsoDate | null; received: IsoDate; at: IsoDateTime },
): readonly HistoryEvent[] {
  if (history.some((event) => event.kind === "actual" && sameLine(event, line))) return history;
  const original = promised && !hasPromise(history, line) ? [promiseEvent(line, promised, at)] : [];
  const { supplierId, poNumber, lineNo } = line;
  return [...history, ...original, { kind: "actual", supplierId, poNumber, lineNo, at, received }];
}
