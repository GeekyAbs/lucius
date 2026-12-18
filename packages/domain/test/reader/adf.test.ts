import { expect, test } from "vite-plus/test";
import { adfToText, evidenceHolds, parseLuciusBlock } from "../../src/index.ts";

const text = (t: string) => ({ type: "text", text: t });
const paragraph = (...content: object[]) => ({ type: "paragraph", content });
const doc = (...content: object[]) => ({ type: "doc", version: 1, content });

test("keeps paragraphs and line breaks apart so quotes across them still hold", () => {
  const body = doc(
    paragraph(text("Hi "), { type: "mention", attrs: { text: "@Kestrel buyer" } }, text(",")),
    paragraph(text("held at customs,"), { type: "hardBreak" }, text("earliest ship is "), {
      type: "text",
      text: "Friday",
      marks: [{ type: "strong" }],
    }),
  );
  expect(adfToText(body)).toBe("Hi @Kestrel buyer,\nheld at customs,\nearliest ship is Friday");
  expect(evidenceHolds(adfToText(body), "customs, earliest ship is Friday")).toBe(true);
});

test("reads list items and links", () => {
  const body = doc({
    type: "bulletList",
    content: [
      { type: "listItem", content: [paragraph(text("40 ship now"))] },
      {
        type: "listItem",
        content: [paragraph({ type: "inlineCard", attrs: { url: "https://example.com/t/1" } })],
      },
    ],
  });
  expect(adfToText(body)).toBe("40 ship now\nhttps://example.com/t/1");
});

test("a Connect comment with a lucius code block round-trips to its result", () => {
  const result = { requestId: "req_01", source: "track", changes: [], transcriptUrl: null };
  const body = doc(paragraph(text("Tracking checked.")), {
    type: "codeBlock",
    attrs: { language: "lucius" },
    content: [text(JSON.stringify(result))],
  });
  expect(parseLuciusBlock(adfToText(body))).toEqual(result);
});

test("renders dates, data-only cards and inline nodes in place", () => {
  const node = (type: string, attrs: Record<string, unknown>) => ({ type, attrs });
  const body = doc(
    paragraph(
      text("Ship by "),
      node("date", { timestamp: "1798934400000" }),
      text(", see "),
      node("mediaInline", { alt: "packing list" }),
      text(" and "),
      node("inlineCard", { data: { url: "https://example.com/t/2" } }),
      text(" "),
      node("date", { timestamp: "soon" }),
    ),
  );
  expect(adfToText(body)).toBe("Ship by 2027-01-03, see packing list and https://example.com/t/2");
});

test("never throws on junk", () => {
  for (const junk of [
    null,
    "text",
    42,
    { content: "nope" },
    { type: "doc", content: [null, 3, { type: "text" }] },
  ]) {
    expect(adfToText(junk)).toBe("");
  }
});
