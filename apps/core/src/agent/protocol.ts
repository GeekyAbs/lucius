/**
 * Comments Lucius writes back into Jira.
 *
 * All plain prose. The durable records are the review card in storage and the
 * comments themselves, so nothing here needs a machine-readable block.
 */

/** Free text for prose: one line, no backticks, so it cannot open a fence. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/`/g, "");
}

export interface ChasePublicInput {
  lineKeys: string[];
  reason: string;
}

/** What the supplier reads. No internal markers, no machine block. */
export function chasePublicText(input: ChasePublicInput): string {
  const lines = input.lineKeys.length > 0 ? input.lineKeys.join(", ") : "all open lines";
  return [
    "Lucius is chasing an update on this purchase order.",
    `Lines: ${lines}`,
    `Reason: ${oneLine(input.reason)}`,
    "Please reply with the ship date and the quantity you can commit to.",
  ].join("\n\n");
}

export interface ReviewCommentInput {
  cardId: string;
  decision: "confirmed" | "corrected" | "dismissed";
  note?: string;
  /** Comments post as the app, so this note is the record of who decided and when. */
  actor?: string;
  decidedAt: string;
}

/** The internal note that mirrors a review-card decision. */
export function reviewComment(input: ReviewCommentInput): string {
  return [
    `Review card ${input.cardId} ${input.decision} by ${input.actor ? `account ${oneLine(input.actor)}` : "an unknown account"} at ${input.decidedAt}.`,
    input.note ? `Note: ${oneLine(input.note)}` : "",
  ]
    .filter((part) => part.length > 0)
    .join("\n\n");
}
