import type { ConnectResult } from "./protocol.ts";

/**
 * A Connect comment: the human summary, then the machine block core parses.
 * ADF so it lands in Jira as readable text plus a ```lucius code block.
 */
export function connectComment(summary: string, result: ConnectResult): object {
  return {
    type: "doc",
    version: 1,
    content: [
      { type: "paragraph", content: [{ type: "text", text: summary }] },
      {
        type: "codeBlock",
        attrs: { language: "lucius" },
        content: [{ type: "text", text: JSON.stringify(result) }],
      },
    ],
  };
}
