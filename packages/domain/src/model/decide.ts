import type { Change } from "../reader/change.ts";
import { daysBetween, type IsoDate } from "../primitives/ids.ts";
import type { LineSnapshot } from "./po.ts";

/** Below this the reader escalates to the larger model, and the decide step asks a buyer. */
export const CONFIDENT = 0.75;

const BUYER_ONLY: Partial<Record<Change["kind"], string>> = {
  price: "price changes need a buyer",
  substitution: "substitutions need a buyer",
};

/** The code's call on a checked reply: what applies on its own, what waits for a buyer. */
export function decide(changes: readonly Change[]): {
  apply: Change[];
  review: { change: Change; reasons: string[] }[];
} {
  const apply: Change[] = [];
  const review: { change: Change; reasons: string[] }[] = [];
  for (const change of changes) {
    const reasons = [
      BUYER_ONLY[change.kind],
      change.confidence < CONFIDENT
        ? `confidence ${change.confidence} is below ${CONFIDENT}`
        : undefined,
    ].filter((reason) => reason !== undefined);
    if (reasons.length > 0) review.push({ change, reasons });
    else apply.push(change);
  }
  return { apply, review };
}

/**
 * A line after the changes meant for it. Ship dates move the promise (the due date);
 * quantities, backorders and confirmations set what the supplier commits to. Notes like
 * tracking numbers and check-back dates leave the line as it is. Received lines never change.
 * `agreed` is the latest date we told the supplier would do, after the build moved out.
 * Status reflects the latest reply: a line confirmed on its new date is confirmed, not delayed.
 */
export function applyChanges(
  line: LineSnapshot,
  changes: readonly Change[],
  agreed: IsoDate | null = null,
): { line: LineSnapshot; slipDays: number } {
  const mine = changes.filter((change) => change.lineKey === line.key);
  if (line.status === "received") return { line, slipDays: 0 };

  let { promised, qtyConfirmed } = line;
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
      default:
        continue;
    }
    touched = true;
  }
  if (!touched) return { line, slipDays: 0 };

  if (quantity !== null) qtyConfirmed = quantity;
  else if (held !== null) qtyConfirmed = Math.max(0, line.qtyOrdered - held);

  // The plan already allows for a push-out we offered, so only days beyond it are a slip.
  const expected =
    agreed && line.promised && daysBetween(line.promised, agreed) > 0 ? agreed : line.promised;
  const slipDays = expected && promised ? Math.max(0, daysBetween(expected, promised)) : 0;
  const status =
    slipDays > 0
      ? "delayed"
      : qtyConfirmed !== null && qtyConfirmed < line.qtyOrdered
        ? "partial"
        : "confirmed";
  return { line: { ...line, promised, qtyConfirmed, status }, slipDays };
}
