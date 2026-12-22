import {
  daysBetween,
  linesOf,
  type AffectedItem,
  type Channel,
  type ReleaseMove,
  type ReviewCard,
  type SlipResult,
} from "@lucius/domain";
import { adf, type AdfDoc, type Inline } from "../jira/comment.ts";

/** What an owner reads on a re-dated item: the part, the supplier, the dates and the quote. */
export interface SlipCause {
  poNumber: string;
  lineNo: number;
  partNumber: string;
  supplier: string;
  /** Days the plan adds to this supplier's promises; 0 when it takes them as they are. */
  usualDelay: number;
  quote: string | null;
  channel: Channel;
}

/** So a call is not quoted as writing. */
export const verb = (channel: Channel) => (channel === "call" ? "said" : "wrote");

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const quoted = (text: string) => `"${text.replace(/\s+/g, " ").trim()}"`;

export function ownerNote(item: AffectedItem, slip: SlipResult, cause: SlipCause): AdfDoc {
  const days = daysBetween(item.oldDue, item.newDue);
  const who: Inline[] = item.ownerAccountId
    ? [{ mention: item.ownerAccountId, name: item.ownerName }, " "]
    : [];
  return adf([
    [
      ...who,
      `Lucius moved this from ${item.oldDue} to ${item.newDue} (+${plural(days, "day")}). ${cause.partNumber} on ${cause.poNumber} line ${cause.lineNo} from ${cause.supplier} now ships ${slip.to}, not ${slip.from}.`,
    ],
    cause.usualDelay > 0
      ? [
          `The plan adds ${plural(cause.usualDelay, "day")}, their usual delay, to what ${cause.supplier} promises.`,
        ]
      : [],
    cause.quote ? [`${cause.supplier} ${verb(cause.channel)}: ${quoted(cause.quote)}`] : [],
    [
      item.via === slip.lineKey
        ? `Blocked by ${slip.lineKey}.`
        : `Blocked by ${item.via}, which waits on ${slip.lineKey}. Lucius assumes no slack, so this is the worst case.`,
    ],
  ]);
}

export interface ReplySummary {
  applied: {
    lineKey: string;
    status: string;
    slip: SlipResult | null;
    predicted: string | null;
  }[];
  /** Keys whose due date Lucius changed. */
  moved: string[];
  releases: ReleaseMove[];
  /** Lines whose blocked chain was longer than Lucius walks; the rest needs a person. */
  cut: string[];
  cards: ReviewCard[];
  unclear: string[];
  /** What the supplier said a part takes, in calendar days. Noted, never applied. */
  leadTimes: { lineKey: string; days: number }[];
  failed: string[];
}

const HEADING: Record<Channel, string> = {
  reply: "Lucius read the supplier's reply.",
  call: "Lucius read the supplier's call.",
  link: "The supplier answered through the link in the chase email.",
};

export const leadTimeText = (lineKey: string, days: number) =>
  `Lead time for ${lineKey}: ${plural(days, "day")} from order to shipment.`;

/** The internal note on the PO after a reply: what changed, what moved, what waits for a buyer. */
export function poNote(summary: ReplySummary, channel: Channel = "reply"): AdfDoc | null {
  const rows: Inline[][] = [];
  for (const { lineKey, status, slip, predicted } of summary.applied) {
    const moved = slip
      ? `, ${slip.from} to ${slip.to}, ${slip.affected.length > 0 ? `moving ${plural(slip.affected.length, "item")}` : "with no dated work left to move"}`
      : "";
    const likely = predicted ? ` Going by past deliveries, more likely ${predicted}.` : "";
    rows.push([`${lineKey} is now ${status}${moved}.${likely}`]);
  }
  for (const { name, from, to } of summary.releases) {
    rows.push([`Release ${name} moved from ${from} to ${to}.`]);
  }
  for (const card of summary.cards) {
    rows.push([
      `Review card ${card.id}: ${card.change.kind.replaceAll("_", " ")} on ${linesOf(card.change).join(" or ")}, ${card.reasons.join("; ")}. Supplier ${verb(channel)}: ${quoted(card.change.evidence)}`,
    ]);
  }
  for (const { lineKey, days } of summary.leadTimes) {
    rows.push([leadTimeText(lineKey, days)]);
  }
  for (const question of summary.unclear) rows.push([`Unclear: ${question}`]);
  if (summary.failed.length > 0) rows.push([`Could not re-date: ${summary.failed.join(", ")}.`]);
  for (const lineKey of summary.cut) {
    rows.push([
      `${lineKey} blocks more work than Lucius walks at once; check the rest of its chain.`,
    ]);
  }
  return rows.length > 0 ? adf([[HEADING[channel]], ...rows]) : null;
}
