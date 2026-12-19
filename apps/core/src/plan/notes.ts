import { daysBetween, type AffectedItem, type ReviewCard, type SlipResult } from "@lucius/domain";
import { adf, type AdfDoc, type Inline } from "../jira/comment.ts";

/** What an owner reads on a re-dated item: the part, the supplier, the dates and the quote. */
export interface SlipCause {
  poNumber: string;
  lineNo: number;
  partNumber: string;
  supplier: string;
  quote: string | null;
}

const quoted = (text: string) => `"${text.replace(/\s+/g, " ").trim()}"`;

export function ownerNote(item: AffectedItem, slip: SlipResult, cause: SlipCause): AdfDoc {
  const days = daysBetween(item.oldDue, item.newDue);
  const who: Inline[] = item.ownerAccountId ? [{ mention: item.ownerAccountId }, " "] : [];
  return adf([
    [
      ...who,
      `Lucius moved this from ${item.oldDue} to ${item.newDue} (+${days} days). ${cause.partNumber} on ${cause.poNumber} line ${cause.lineNo} from ${cause.supplier} now ships ${slip.to}, not ${slip.from}.`,
    ],
    cause.quote ? [`${cause.supplier} wrote: ${quoted(cause.quote)}`] : [],
    [
      item.via === slip.lineKey
        ? `Blocked by ${slip.lineKey}.`
        : `Blocked by ${item.via}, which waits on ${slip.lineKey}. Lucius assumes no slack, so this is the worst case.`,
    ],
  ]);
}

export interface ReplySummary {
  applied: { lineKey: string; status: string; slip: SlipResult | null }[];
  cards: ReviewCard[];
  unclear: string[];
  failed: string[];
}

/** The internal note on the PO after a reply: what changed, what moved, what waits for a buyer. */
export function poNote(summary: ReplySummary): AdfDoc | null {
  const rows: Inline[][] = [];
  for (const { lineKey, status, slip } of summary.applied) {
    const moved = slip ? `, ${slip.from} to ${slip.to}, moving ${slip.affected.length} items` : "";
    rows.push([`${lineKey} is now ${status}${moved}.`]);
  }
  for (const card of summary.cards) {
    rows.push([
      `Review card ${card.id}: ${card.change.kind} on ${card.change.lineKey}, ${card.reasons.join("; ")}. Supplier wrote: ${quoted(card.change.evidence)}`,
    ]);
  }
  for (const question of summary.unclear) rows.push([`Unclear: ${question}`]);
  if (summary.failed.length > 0) rows.push([`Could not re-date: ${summary.failed.join(", ")}.`]);
  return rows.length > 0 ? adf([["Lucius read the supplier's reply."], ...rows]) : null;
}
