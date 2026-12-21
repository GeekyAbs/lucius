import { describe, expect, test } from "vite-plus/test";
import { reviewComment } from "../src/agent/protocol.ts";
import { adfText } from "./fake-plan.ts";
import { commentPayload } from "../src/jira/comment.ts";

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
    expect(commentPayload("first\nstill first\n\n   \n\nsecond", false).body).toEqual({
      type: "doc",
      version: 1,
      content: [
        { type: "paragraph", content: [{ type: "text", text: "first\nstill first" }] },
        { type: "paragraph", content: [{ type: "text", text: "second" }] },
      ],
    });
  });

  test("blank text produces no paragraphs", () => {
    expect(commentPayload("\n\n  \n\n", false).body.content).toEqual([]);
  });
});

describe("reviewComment", () => {
  test.each(["confirmed", "corrected", "dismissed"] as const)("records %s", (decision) => {
    expect(
      adfText(reviewComment({ cardId: "card_1", decision, decidedAt: "2026-12-18T10:00:00Z" })),
    ).toBe(`Review card card_1 ${decision} by an unknown account at 2026-12-18T10:00:00Z.`);
  });

  test("mentions who decided, so Jira shows a name", () => {
    expect(
      reviewComment({
        cardId: "card_1",
        decision: "confirmed",
        actor: "acc-1",
        decidedAt: "2026-12-18T10:00:00Z",
      }),
    ).toMatchObject({
      content: [
        {
          content: [
            { text: "Review card card_1 confirmed" },
            { text: " by " },
            { type: "mention", attrs: { id: "acc-1" } },
            { text: " at 2026-12-18T10:00:00Z." },
          ],
        },
      ],
    });
  });

  test("keeps a note to one line with no backticks", () => {
    const comment = adfText(
      reviewComment({
        cardId: "card_1",
        decision: "corrected",
        note: "ship 30 Dec\nnot `20`",
        decidedAt: "2026-12-18T10:00:00Z",
      }),
    );
    expect(comment).toContain("Note: ship 30 Dec not 20");
  });
});
