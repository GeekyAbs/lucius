/** Comment bodies in Atlassian Document Format: https://developer.atlassian.com/cloud/jira/platform/apis/document/structure/ */

type AdfInline =
  | { type: "text"; text: string }
  | { type: "mention"; attrs: { id: string; text: string } };

export interface AdfDoc {
  type: "doc";
  version: 1;
  content: { type: "paragraph"; content: AdfInline[] }[];
}

/** A paragraph piece: plain text, or a user to @mention by account id and display name. */
export type Inline = string | { mention: string; name: string | null };

/** Paragraphs to ADF; empty paragraphs are dropped. */
export function adf(paragraphs: readonly (readonly Inline[])[]): AdfDoc {
  const content = paragraphs
    .map((parts) =>
      parts.flatMap((part): AdfInline[] => {
        if (typeof part !== "string") {
          const text = `@${part.name ?? "assignee"}`;
          return [{ type: "mention", attrs: { id: part.mention, text } }];
        }
        return part.length > 0 ? [{ type: "text", text: part }] : [];
      }),
    )
    .filter((parts) => parts.some((part) => part.type !== "text" || part.text.trim() !== ""))
    .map((parts) => ({ type: "paragraph" as const, content: parts }));
  return { type: "doc", version: 1, content };
}

/** Plain text to ADF, one paragraph per blank-line group. */
const textToAdf = (text: string): AdfDoc =>
  adf(text.split(/\n{2,}/).map((paragraph) => [paragraph.trim()]));

/** Comment body plus explicit JSM visibility; the site default is never relied on. */
export function commentPayload(
  body: string | AdfDoc,
  isPublic: boolean,
): {
  body: AdfDoc;
  properties: { key: string; value: { internal: boolean } }[];
} {
  return {
    body: typeof body === "string" ? textToAdf(body) : body,
    properties: [{ key: "sd.public.comment", value: { internal: !isPublic } }],
  };
}
