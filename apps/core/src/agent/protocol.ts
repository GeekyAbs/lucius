/**
 * Comments Lucius writes back into Jira.
 *
 * All plain prose. The durable records are the review card in storage and the
 * comments themselves, so nothing here needs a machine-readable block.
 */

import type { Dispute } from "@lucius/domain";
import { adf, type AdfDoc, type Inline } from "../jira/comment.ts";

/** Free text for prose: one line, no backticks, so it cannot open a fence. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/`/g, "");
}

export interface ReviewCommentInput {
  /** What was recorded, when it shows nowhere else on the order. */
  fact?: string | undefined;
  cardId: string;
  decision: "confirmed" | "corrected" | "dismissed";
  note?: string;
  /** Comments post as the app, so this note is the record of who decided and when. */
  actor?: string;
  decidedAt: string;
}

/** A mention, because Jira turns the account id into a name and Lucius cannot look one up. */
const by = (actor: string | undefined): Inline[] => [
  " by ",
  actor ? { mention: actor, name: "the buyer" } : "an unknown account",
];

/** The internal note that records who changed how a supplier is chased. */
export const autonomyComment = (input: {
  supplier: string;
  playbook?: string;
  autonomy: string;
  actor?: string;
  decidedAt: string;
}): AdfDoc =>
  adf([
    [
      `${input.playbook ? `${input.playbook} chases` : "The default for chases"} to ${oneLine(input.supplier)} set to ${input.autonomy}`,
      ...by(input.actor),
      ` at ${input.decidedAt}.`,
    ],
  ]);

/** The internal note that records who settled a build request. */
export const askComment = (input: {
  lineKeys: readonly string[];
  status: "sent" | "dismissed";
  actor?: string;
  decidedAt: string;
}): AdfDoc =>
  adf([
    [
      `Request for ${input.lineKeys.join(", ")} ${input.status}`,
      ...by(input.actor),
      ` at ${input.decidedAt}.`,
    ],
  ]);

/** Whether the supplier was asked for the rest: now, once the daily limit allows, or Jira gave no clear answer. */
export type DeliveryAsk = "now" | "later" | "unsure";

/** The internal note that records who reported a wrong or short delivery. */
export const deliveryComment = (input: {
  line: string;
  dispute: Dispute;
  ordered: number;
  asked: DeliveryAsk;
  actor?: string;
}): AdfDoc =>
  adf([
    [
      `${input.line}: ${input.dispute.usable} of ${input.ordered} arrived usable, reported`,
      ...by(input.actor),
      `. Problem: ${oneLine(input.dispute.problem)}.`,
    ],
    [
      input.asked === "now"
        ? "The supplier was asked when the rest ships."
        : input.asked === "later"
          ? "This order was already emailed today, so the supplier is asked about the rest later."
          : "The email to the supplier could not be confirmed. Check the comments on this order.",
    ],
  ]);

/** The internal note that mirrors a review-card decision. */
export function reviewComment(input: ReviewCommentInput): AdfDoc {
  return adf([
    [
      `Review card ${input.cardId} ${input.decision}`,
      ...by(input.actor),
      ` at ${input.decidedAt}.`,
    ],
    input.fact ? [input.fact] : [],
    input.note ? [`Note: ${oneLine(input.note)}`] : [],
  ]);
}
