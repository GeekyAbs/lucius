type Node = { type?: unknown; text?: unknown; attrs?: Record<string, unknown>; content?: unknown };

const INLINE = new Set(["text", "hardBreak", "mention", "emoji", "inlineCard", "date", "status"]);

const str = (value: unknown) => (typeof value === "string" ? value : "");

function render(node: Node): string {
  const attrs = node.attrs ?? {};
  switch (node.type) {
    case "text":
      return str(node.text);
    case "hardBreak":
      return "\n";
    case "mention":
    case "status":
      return str(attrs.text);
    case "emoji":
      return str(attrs.text) || str(attrs.shortName);
    case "inlineCard":
    case "blockCard":
      return str(attrs.url);
    case "codeBlock":
      return "```" + str(attrs.language) + "\n" + children(node) + "\n```";
    default:
      return children(node);
  }
}

function children(node: Node): string {
  if (!Array.isArray(node.content)) return "";
  return node.content
    .filter((child): child is Node => typeof child === "object" && child !== null)
    .map((child) =>
      INLINE.has(str(child.type)) ? render(child) : render(child).replace(/\n*$/, "\n"),
    )
    .join("");
}

/** Plain text of an ADF document, the text the reader and the evidence check both see. Code blocks keep their fences. */
export function adfToText(doc: unknown): string {
  if (typeof doc !== "object" || doc === null) return "";
  return render(doc as Node).trimEnd();
}
