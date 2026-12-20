import type { ConnectResult } from "./protocol.ts";

/**
 * A Connect comment: the human summary, a paragraph per line, then the machine block core parses.
 * ADF so it lands in Jira as readable text plus a ```lucius code block.
 */
export function connectComment(summary: string, result: ConnectResult) {
  return {
    type: "doc",
    version: 1,
    content: [
      ...summary
        .split("\n")
        .filter((line) => line.trim() !== "")
        .map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
      {
        type: "codeBlock",
        attrs: { language: "lucius" },
        content: [{ type: "text", text: JSON.stringify(result) }],
      },
    ],
  };
}
