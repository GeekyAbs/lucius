import type { ReviewCardDecision } from "@lucius/domain";

/**
 * Comments Lucius writes back into Jira.
 *
 * Every machine-readable comment ends in a fenced `lucius` block, the same
 * shape Lucius Connect uses (`docs/connect-protocol.md`), so core can parse it
 * later without an LLM. Keep the block valid JSON on a single line.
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

/** The fenced block core and Connect read: ```lucius ... ``` */
export function luciusBlock(payload: Record<string, unknown>): string {
  return ["```lucius", JSON.stringify(payload), "```"].join("\n");
}

/** Reads the first ```lucius block out of a comment body, or null. */
export function parseLuciusBlock(body: string): Record<string, unknown> | null {
  const match = /```lucius\s*\n([\s\S]*?)\n```/.exec(body);
  if (!match?.[1]) return null;

  try {
    const parsed: unknown = JSON.parse(match[1]);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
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
    `Reason: ${input.reason}`,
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
    input.note ? `Note: ${input.note}` : "",
    luciusBlock({
      marker: "lucius:review",
      lineKey: input.lineKey,
      decision: input.decision,
      note: input.note ?? null,
      decidedAt: input.decidedAt,
    }),
  ]
    .filter((part) => part.length > 0)
    .join("\n\n");
}
