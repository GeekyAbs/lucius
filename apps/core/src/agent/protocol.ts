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

export interface ReviewCommentInput {
  cardId: string;
  decision: "confirmed" | "corrected" | "dismissed";
  note?: string;
  /** Comments post as the app, so this note is the record of who decided and when. */
  actor?: string;
  decidedAt: string;
}

const byAccount = (actor: string | undefined) =>
  actor ? `account ${oneLine(actor)}` : "an unknown account";

/** The internal note that records who changed how a supplier is chased. */
export const autonomyComment = (input: {
  supplier: string;
  playbook?: string;
  autonomy: string;
  actor?: string;
  decidedAt: string;
}): string =>
  `${input.playbook ? `${input.playbook} chases` : "The default for chases"} to ${oneLine(input.supplier)} set to ${input.autonomy} by ${byAccount(input.actor)} at ${input.decidedAt}.`;

/** The internal note that records who settled a build request. */
export const askComment = (input: {
  lineKey: string;
  status: "sent" | "dismissed";
  actor?: string;
  decidedAt: string;
}): string =>
  `Request for ${input.lineKey} ${input.status} by ${byAccount(input.actor)} at ${input.decidedAt}.`;

/** The internal note that mirrors a review-card decision. */
export function reviewComment(input: ReviewCommentInput): string {
  return [
    `Review card ${input.cardId} ${input.decision} by ${byAccount(input.actor)} at ${input.decidedAt}.`,
    input.note ? `Note: ${oneLine(input.note)}` : "",
  ]
    .filter((part) => part.length > 0)
    .join("\n\n");
}
