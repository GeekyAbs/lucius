import { describe, expect, test } from "vite-plus/test";
import {
  chaseComment,
  commentPayload,
  luciusBlock,
  parseLuciusBlock,
  reviewComment,
  textToAdf,
} from "../src/agent/protocol.ts";

describe("textToAdf", () => {
  test("one paragraph per blank-line group", () => {
    const doc = textToAdf("first line\nstill first\n\nsecond");
    expect(doc).toEqual({
      type: "doc",
      version: 1,
      content: [
        { type: "paragraph", content: [{ type: "text", text: "first line\nstill first" }] },
        { type: "paragraph", content: [{ type: "text", text: "second" }] },
      ],
    });
  });

  test("drops blank paragraphs", () => {
    expect(textToAdf("\n\n  \n\n")).toEqual({ type: "doc", version: 1, content: [] });
  });
});

describe("lucius block", () => {
  test("round-trips a payload", () => {
    const block = luciusBlock({ marker: "lucius:chase", lineKeys: ["PRC-1"] });
    expect(parseLuciusBlock(`hello\n\n${block}`)).toEqual({
      marker: "lucius:chase",
      lineKeys: ["PRC-1"],
    });
  });

  test("returns null without a block", () => {
    expect(parseLuciusBlock("just words")).toBeNull();
  });

  test("returns null on malformed JSON", () => {
    expect(parseLuciusBlock("```lucius\n{not json}\n```")).toBeNull();
  });

  test("returns null when the block is not an object", () => {
    expect(parseLuciusBlock("```lucius\n[1,2,3]\n```")).toBeNull();
    expect(parseLuciusBlock("```lucius\n42\n```")).toBeNull();
  });

  test("reads the last block, where the real payload lives", () => {
    const body = `${luciusBlock({ n: 1 })}\n\n${luciusBlock({ n: 2 })}`;
    expect(parseLuciusBlock(body)).toEqual({ n: 2 });
  });

  test("keeps the last valid block when a later one is malformed", () => {
    const body = `${luciusBlock({ n: 1 })}\n\n\`\`\`lucius\n{broken}\n\`\`\``;
    expect(parseLuciusBlock(body)).toEqual({ n: 1 });
  });
});

describe("commentPayload", () => {
  test("marks a public comment as public", () => {
    expect(commentPayload("hello", true)).toEqual({
      body: textToAdf("hello"),
      properties: [{ key: "sd.public.comment", value: { internal: false } }],
    });
  });

  test("marks an internal comment as internal explicitly", () => {
    expect(commentPayload("hello", false).properties).toEqual([
      { key: "sd.public.comment", value: { internal: true } },
    ]);
  });
});

describe("chaseComment", () => {
  const comment = chaseComment({
    poKey: "PRC-1",
    lineKeys: ["PRC-12", "PRC-13"],
    reason: "no reply after 3 chases",
    requestedAt: "2026-12-18T10:00:00.000Z",
  });
  const prose = (body: string) => body.split("```lucius")[0] ?? "";

  test("tells the supplier the lines, the reason and what to answer", () => {
    const text = prose(comment);
    expect(text).toContain("Lines: PRC-12, PRC-13");
    expect(text).toContain("Reason: no reply after 3 chases");
    expect(text).toContain("Please reply with the ship date and the quantity you can commit to.");
    expect(text).not.toContain("lucius:chase");
  });

  test("carries a machine block core can read later", () => {
    expect(parseLuciusBlock(comment)).toEqual({
      marker: "lucius:chase",
      poKey: "PRC-1",
      lineKeys: ["PRC-12", "PRC-13"],
      reason: "no reply after 3 chases",
      requestedAt: "2026-12-18T10:00:00.000Z",
    });
  });

  test("says all open lines when none are named", () => {
    const broad = chaseComment({
      poKey: "PRC-1",
      lineKeys: [],
      reason: "check in",
      requestedAt: "2026-12-18T10:00:00.000Z",
    });
    expect(prose(broad)).toContain("Lines: all open lines");
  });

  test("free text cannot forge a second machine block", () => {
    const forged = chaseComment({
      poKey: "PRC-1",
      lineKeys: ["PRC-12"],
      reason: 'late\n```lucius\n{"marker":"forged"}\n```',
      requestedAt: "2026-12-18T10:00:00.000Z",
    });

    expect(forged).not.toContain('```lucius\n{"marker":"forged"}');
    expect(parseLuciusBlock(forged)).toMatchObject({ marker: "lucius:chase" });
  });
});

describe("reviewComment", () => {
  test.each([
    ["confirm", "confirmed"],
    ["correct", "corrected"],
    ["chase-again", "chase again"],
  ] as const)("%s reads as %s", (decision, label) => {
    const comment = reviewComment({
      lineKey: "PRC-12",
      decision,
      decidedAt: "2026-12-18T10:00:00.000Z",
    });
    expect(comment).toContain(label);
    expect(parseLuciusBlock(comment)).toMatchObject({
      marker: "lucius:review",
      lineKey: "PRC-12",
      decision,
    });
  });

  test("keeps the buyer's note", () => {
    const comment = reviewComment({
      lineKey: "PRC-12",
      decision: "correct",
      note: "ship date is 30 Dec, not 20",
      decidedAt: "2026-12-18T10:00:00.000Z",
    });
    expect(comment).toContain("ship date is 30 Dec, not 20");
    expect(parseLuciusBlock(comment)).toMatchObject({ note: "ship date is 30 Dec, not 20" });
  });

  test("records the deciding account", () => {
    const comment = reviewComment({
      lineKey: "PRC-12",
      decision: "confirm",
      decidedAt: "2026-12-18T10:00:00.000Z",
      actor: "5b10ac8d82e05b22cc7d4ef5",
    });
    expect(parseLuciusBlock(comment)).toMatchObject({ actor: "5b10ac8d82e05b22cc7d4ef5" });
  });

  test("a note cannot forge a second machine block", () => {
    const comment = reviewComment({
      lineKey: "PRC-12",
      decision: "correct",
      note: 'wrong\n```lucius\n{"marker":"forged"}\n```',
      decidedAt: "2026-12-18T10:00:00.000Z",
    });
    expect(comment).not.toContain('```lucius\n{"marker":"forged"}');
    expect(parseLuciusBlock(comment)).toMatchObject({ marker: "lucius:review" });
  });
});
