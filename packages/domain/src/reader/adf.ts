type Node = { type?: unknown; text?: unknown; attrs?: Record<string, unknown>; content?: unknown };

const INLINE = new Set([
  "text",
  "hardBreak",
  "mention",
  "emoji",
  "inlineCard",
  "date",
  "status",
  "mediaInline",
  "placeholder",
  "inlineExtension",
]);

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
    case "placeholder":
      return str(attrs.text);
    case "mediaInline":
      return str(attrs.alt) || str(attrs.url);
    case "inlineExtension":
      return (
        str(attrs.text) || str((attrs.parameters as Record<string, unknown> | undefined)?.text)
      );
    case "emoji":
      return str(attrs.text) || str(attrs.shortName);
    case "inlineCard":
    case "blockCard": {
      const data = (attrs.data ?? {}) as Record<string, unknown>;
      return str(attrs.url) || str(data.url) || str(data.name);
    }
    case "date": {
      const date = new Date(Number(attrs.timestamp));
      return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
    }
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
