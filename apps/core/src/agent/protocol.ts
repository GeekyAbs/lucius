import type { ReviewCardDecision } from "@lucius/domain";

/**
 * Comments Lucius writes back into Jira.
 *
 * Every machine-readable comment ends in a fenced `lucius` block, the same
 * fence format Lucius Connect uses (`docs/connect-protocol.md`), so core can
 * parse it later without an LLM. The payload keys are Lucius's own; Connect uses
 * `requestId`, `source` and `changes`. Keep the block valid JSON on one line.
 */

export interface AdfTextNode {
  type: "text";
  text: string;
}

export interface AdfParagraph {
  type: "paragraph";
  content: AdfTextNode[];
}

export interface AdfDoc {
  type: "doc";
  version: 1;
  content: AdfParagraph[];
}

/** Plain text to Atlassian Document Format, one paragraph per blank-line group. */
export function textToAdf(text: string): AdfDoc {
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

/**
 * Free text that goes into prose. Keeps one line and drops backticks, so a
 * value can never open a second ```lucius fence that a parser would read first.
 */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/`/g, "'");
}

/** The fenced block core and Connect read: ```lucius ... ``` */
export function luciusBlock(payload: Record<string, unknown>): string {
  return ["```lucius", JSON.stringify(payload), "```"].join("\n");
}

/**
 * Reads the last ```lucius block out of a comment body, or null.
 *
 * Comments put the real block last, after the prose, so a forged block earlier
 * in the text never wins.
 */
export function parseLuciusBlock(body: string): Record<string, unknown> | null {
  const pattern = /```lucius\s*\n([\s\S]*?)\n```/g;
  let found: Record<string, unknown> | null = null;

  for (const match of body.matchAll(pattern)) {
    const raw = match[1];
    if (!raw) continue;

    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        found = parsed as Record<string, unknown>;
      }
    } catch {
      // A malformed block is skipped; an earlier valid one is still usable.
    }
  }

  return found;
}

/** A comment body plus the JSM visibility property. Internal is explicit, never a default. */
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

export interface ChaseCommentInput {
  poKey: string;
  lineKeys: string[];
  reason: string;
  requestedAt: string;
}

/** The public comment that goes to the supplier on a PO. */
export function chaseComment(input: ChaseCommentInput): string {
  const lines = input.lineKeys.length > 0 ? input.lineKeys.join(", ") : "all open lines";
  return [
    "Lucius is chasing an update on this purchase order.",
    `Lines: ${lines}`,
    `Reason: ${oneLine(input.reason)}`,
    "Please reply with the ship date and the quantity you can commit to.",
    luciusBlock({
      marker: "lucius:chase",
      poKey: input.poKey,
      lineKeys: input.lineKeys,
      reason: input.reason,
      requestedAt: input.requestedAt,
    }),
  ].join("\n\n");
}

export interface ReviewCommentInput extends ReviewCardDecision {
  decidedAt: string;
  /** Atlassian account that made the decision, for the audit trail. */
  actor?: string;
}

/** The comment that records a buyer's decision on a review card. */
export function reviewComment(input: ReviewCommentInput): string {
  const label =
    input.decision === "confirm"
      ? "confirmed"
      : input.decision === "correct"
        ? "corrected"
        : "asked Lucius to chase again";

  return [
    `Review card ${label} by the buyer.`,
    input.note ? `Note: ${oneLine(input.note)}` : "",
    luciusBlock({
      marker: "lucius:review",
      lineKey: input.lineKey,
      decision: input.decision,
      note: input.note ?? null,
      decidedAt: input.decidedAt,
      ...(input.actor ? { actor: input.actor } : {}),
    }),
  ]
    .filter((part) => part.length > 0)
    .join("\n\n");
}
