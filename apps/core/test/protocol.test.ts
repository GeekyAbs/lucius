import { describe, expect, test } from "vite-plus/test";
import {
  chasePublicText,
  chaseRecord,
  commentPayload,
  luciusBlock,
  reviewComment,
} from "../src/agent/protocol.ts";

/** Last fenced block, parsed. The app has no parser of its own; this is the test's. */
function blockOf(comment: string): Record<string, unknown> {
  const blocks = [...comment.matchAll(/```lucius\s*\n([\s\S]*?)\n```/g)];
  const last = blocks.at(-1)?.[1];
  if (!last) throw new Error("no lucius block");
  return JSON.parse(last) as Record<string, unknown>;
}

describe("commentPayload", () => {
  test("a public comment is explicitly public", () => {
    expect(commentPayload("hello", true).properties).toEqual([
      { key: "sd.public.comment", value: { internal: false } },
    ]);
  });

  test("an internal comment is explicitly internal", () => {
    expect(commentPayload("hello", false).properties).toEqual([
      { key: "sd.public.comment", value: { internal: true } },
    ]);
  });

  test("body is ADF with one paragraph per blank-line group", () => {
    expect(commentPayload("first\n\nsecond", false).body).toEqual({
      type: "doc",
      version: 1,
      content: [
        { type: "paragraph", content: [{ type: "text", text: "first" }] },
        { type: "paragraph", content: [{ type: "text", text: "second" }] },
      ],
    });
  });

  test("blank text produces no paragraphs", () => {
    expect(commentPayload("\n\n", false).body.content).toEqual([]);
  });
});

describe("luciusBlock", () => {
  test("is a single JSON line inside the fence", () => {
    const block = luciusBlock({ marker: "lucius:chase", lineKeys: ["PRC-1"] });
    expect(block.split("\n")).toHaveLength(3);
    expect(blockOf(block)).toEqual({ marker: "lucius:chase", lineKeys: ["PRC-1"] });
  });
});

describe("chasePublicText", () => {
  test("names the lines and reason and asks for date and quantity", () => {
    const text = chasePublicText({ lineKeys: ["PRC-12", "PRC-13"], reason: "no reply" });
    expect(text).toContain("Lines: PRC-12, PRC-13");
    expect(text).toContain("Reason: no reply");
    expect(text).toContain("Please reply with the ship date and the quantity you can commit to.");
  });

  test("says all open lines when none are named", () => {
    expect(chasePublicText({ lineKeys: [], reason: "check in" })).toContain(
      "Lines: all open lines",
    );
  });

  test("has no machine block and no backticks", () => {
    const text = chasePublicText({
      lineKeys: ["PRC-12"],
      reason: 'late\n```lucius\n{"marker":"forged"}\n```',
    });
    expect(text).not.toContain("```");
    expect(text).not.toContain("`");
    expect(text).toContain('Reason: late lucius {"marker":"forged"}');
  });
});

describe("chaseRecord", () => {
  const record = chaseRecord({
    poKey: "PRC-1",
    lineKeys: ["PRC-12"],
    reason: "no reply",
    requestedAt: "2026-12-18T10:00:00.000Z",
    actor: "acc-1",
  });

  test("carries the request, the reason and the actor", () => {
    expect(blockOf(record)).toEqual({
      marker: "lucius:chase",
      poKey: "PRC-1",
      lineKeys: ["PRC-12"],
      reason: "no reply",
      requestedAt: "2026-12-18T10:00:00.000Z",
      actor: "acc-1",
    });
  });

  test("omits an unknown actor", () => {
    const anonymous = chaseRecord({
      poKey: "PRC-1",
      lineKeys: ["PRC-12"],
      reason: "no reply",
      requestedAt: "2026-12-18T10:00:00.000Z",
    });
    expect(blockOf(anonymous)).not.toHaveProperty("actor");
  });
});

describe("reviewComment", () => {
  test.each(["confirmed", "corrected", "dismissed"] as const)("records %s", (decision) => {
    const comment = reviewComment({
      cardId: "card_1",
      poKey: "PRC-1",
      decision,
      actor: "acc-1",
      decidedAt: "2026-12-18T10:00:00.000Z",
    });
    expect(comment).toContain(decision);
    expect(blockOf(comment)).toMatchObject({
      marker: "lucius:review",
      cardId: "card_1",
      poKey: "PRC-1",
      decision,
      actor: "acc-1",
    });
  });

  test("keeps a note to one line with no backticks", () => {
    const comment = reviewComment({
      cardId: "card_1",
      poKey: "PRC-1",
      decision: "corrected",
      note: "ship 30 Dec\nnot `20`",
      decidedAt: "2026-12-18T10:00:00.000Z",
    });
    expect(comment).toContain("Note: ship 30 Dec not 20");
    expect(blockOf(comment)).toMatchObject({ note: "ship 30 Dec\nnot `20`" });
  });

  test("a note cannot forge a second machine block", () => {
    const comment = reviewComment({
      cardId: "card_1",
      poKey: "PRC-1",
      decision: "dismissed",
      note: 'no\n```lucius\n{"marker":"forged"}\n```',
      decidedAt: "2026-12-18T10:00:00.000Z",
    });
    expect(comment).not.toContain('```lucius\n{"marker":"forged"}');
    expect(blockOf(comment)).toMatchObject({ marker: "lucius:review" });
  });
});
