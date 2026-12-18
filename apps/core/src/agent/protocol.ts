/**
 * Comments Lucius writes back into Jira.
 *
 * Supplier-facing text is plain prose. Machine-readable payloads go in a fenced
 * `lucius` block, the same fence format as `docs/connect-protocol.md`, and are
 * posted as internal comments so the supplier never sees them.
 */

interface AdfTextNode {
  type: "text";
  text: string;
}

interface AdfParagraph {
  type: "paragraph";
  content: AdfTextNode[];
}

export interface AdfDoc {
  type: "doc";
  version: 1;
  content: AdfParagraph[];
}

/** Plain text to Atlassian Document Format, one paragraph per blank-line group. */
function textToAdf(text: string): AdfDoc {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0)
    .map((paragraph): AdfParagraph => ({
      type: "paragraph",
      content: [{ type: "text", text: paragraph }],
    }));

  return { type: "doc", version: 1, content: paragraphs };
}

/** Comment body plus explicit JSM visibility; the site default is never relied on. */
export function commentPayload(
  body: string,
  isPublic: boolean,
): {
  body: AdfDoc;
  properties: { key: string; value: { internal: boolean } }[];
} {
  return {
    body: textToAdf(body),
    properties: [{ key: "sd.public.comment", value: { internal: !isPublic } }],
  };
}

/** Free text for prose: one line, no backticks, so it cannot open a fence. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/`/g, "");
}

export function luciusBlock(payload: Record<string, unknown>): string {
  return ["```lucius", JSON.stringify(payload), "```"].join("\n");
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

export interface ChaseRecordInput extends ChasePublicInput {
  poKey: string;
  requestedAt: string;
  actor?: string;
}

/** The internal record of a chase, for core to parse. */
export function chaseRecord(input: ChaseRecordInput): string {
  return luciusBlock({
    marker: "lucius:chase",
    poKey: input.poKey,
    lineKeys: input.lineKeys,
    reason: input.reason,
    requestedAt: input.requestedAt,
    ...(input.actor ? { actor: input.actor } : {}),
  });
}

export interface ReviewCommentInput {
  cardId: string;
  poKey: string;
  decision: "confirmed" | "corrected" | "dismissed";
  note?: string;
  actor?: string;
  decidedAt: string;
}

/** The internal note that mirrors a review-card decision. */
export function reviewComment(input: ReviewCommentInput): string {
  return [
    `Review card ${input.decision} by the buyer.`,
    input.note ? `Note: ${oneLine(input.note)}` : "",
    luciusBlock({
      marker: "lucius:review",
      cardId: input.cardId,
      poKey: input.poKey,
      decision: input.decision,
      note: input.note ?? null,
      decidedAt: input.decidedAt,
      ...(input.actor ? { actor: input.actor } : {}),
    }),
  ]
    .filter((part) => part.length > 0)
    .join("\n\n");
}
