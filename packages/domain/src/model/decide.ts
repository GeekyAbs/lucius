import type { Change } from "../reader/change.ts";
import { daysBetween, type IsoDate } from "../primitives/ids.ts";
import type { LineSnapshot } from "./po.ts";

/** Below this the reader escalates to the larger model, and the decide step asks a buyer. */
export const CONFIDENT = 0.75;

const BUYER_ONLY: Partial<Record<Change["kind"], string>> = {
  price: "price changes need a buyer",
  substitution: "substitutions need a buyer",
  unit: "a different unit needs a buyer",
  payment_terms: "payment terms need a buyer",
};

/**
 * Part of a line ships later: one question per line, about the last date. Only a person knows
 * whether the build can start without the rest.
 */
function restShipsLater(applied: readonly Change[], lines: readonly LineSnapshot[]) {
  const last = new Map<string, { change: Change; qty: number; until: IsoDate }>();
  for (const change of applied) {
    if (change.kind !== "backorder" || !change.value.until) continue;
    const { qty, until } = change.value;
    if (qty === 0) continue;
    const promised = lines.find(({ key }) => key === change.lineKey)?.promised;
    if (promised && daysBetween(promised, until) <= 0) continue;
    const seen = last.get(change.lineKey);
    if (!seen || daysBetween(seen.until, until) > 0) {
      last.set(change.lineKey, { change, qty, until });
    }
  }
  return [...last.values()]
    .filter(
      ({ change, until }) =>
        !applied.some(
          (other) =>
            other.kind === "ship_date" &&
            other.lineKey === change.lineKey &&
            daysBetween(until, other.value) >= 0,
        ),
    )
    .map(({ change, qty, until }) => ({
      change: { ...change, kind: "ship_date" as const, value: until },
      reasons: [`the last ${qty} ship on ${until}; accept if the build has to wait for them`],
    }));
}

/** The code's call on a checked reply: what applies on its own, what waits for a buyer. */
export function decide(
  changes: readonly Change[],
  lines: readonly LineSnapshot[] = [],
): {
  apply: Change[];
  review: { change: Change; reasons: string[] }[];
} {
  const apply: Change[] = [];
  const review: { change: Change; reasons: string[] }[] = [];
  for (const change of changes) {
    const reasons = [
      change.orLines ? "the supplier did not say which line" : undefined,
      BUYER_ONLY[change.kind],
      change.confidence < CONFIDENT
        ? `confidence ${change.confidence} is below ${CONFIDENT}`
        : undefined,
    ].filter((reason) => reason !== undefined);
    if (reasons.length > 0) review.push({ change, reasons });
    else apply.push(change);
  }
  return { apply, review: [...review, ...restShipsLater(apply, lines)] };
}

/**
 * A line after the changes meant for it. Ship dates move the promise (the due date);
 * quantities, backorders and confirmations set what the supplier commits to. A price or a
 * substitute part a buyer accepted replaces the old one, without confirming the line. Notes like
 * tracking numbers, lead times and check-back dates leave the line as it is. Received lines never change.
 * `room` is the latest date that still fits the plan, after the build moved out.
 * Status reflects the latest reply: a line confirmed on its new date is confirmed, not delayed.
 */
export function applyChanges(
  line: LineSnapshot,
  changes: readonly Change[],
  room: IsoDate | null = null,
): { line: LineSnapshot; slipDays: number } {
  const mine = changes.filter((change) => change.lineKey === line.key);
  if (line.status === "received") return { line, slipDays: 0 };

  let { promised, qtyConfirmed } = line;
  let terms = line;
  let quantity: number | null = null;
  let held: number | null = null;
  let touched = false;
  for (const change of mine) {
    switch (change.kind) {
      case "ship_date":
        promised = change.value;
        break;
      case "quantity":
        quantity = change.value;
        break;
      case "backorder":
        held = (held ?? 0) + change.value.qty;
        break;
      case "confirmation":
        qtyConfirmed = line.qtyOrdered;
        break;
      case "price":
        terms = { ...terms, unitPrice: change.value };
        continue;
      case "substitution": {
        const { partNumber, description } = change.value;
        terms = { ...terms, partNumber, description: description || line.description };
        continue;
      }
      default:
        continue;
    }
    touched = true;
  }
  if (!touched) return { line: terms, slipDays: 0 };

  if (quantity !== null) qtyConfirmed = quantity;
  else if (held !== null) qtyConfirmed = Math.max(0, line.qtyOrdered - held);

  // The plan already has this much room, so only days beyond it are a slip.
  const expected =
    room && line.promised && daysBetween(line.promised, room) > 0 ? room : line.promised;
  const slipDays = expected && promised ? Math.max(0, daysBetween(expected, promised)) : 0;
  const status =
    slipDays > 0
      ? "delayed"
      : qtyConfirmed !== null && qtyConfirmed < line.qtyOrdered
        ? "partial"
        : "confirmed";
  return { line: { ...terms, promised, qtyConfirmed, status }, slipDays };
}
