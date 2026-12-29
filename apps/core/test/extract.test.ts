import { IsoDate, LineSnapshot } from "@lucius/domain";
import { describe, expect, test, vi } from "vite-plus/test";
vi.mock("@forge/llm", () => ({ chat: vi.fn() }));

import { FIRST_MODEL, SECOND_MODEL, readReply } from "../src/reader/extract.ts";

const today = IsoDate.parse("2026-12-18");
const lines = [
  LineSnapshot.parse({
    key: "PRC-12",
    poKey: "PRC-10",
    lineNo: 1,
    partNumber: "MC-400",
    description: "Motor controller",
    qtyOrdered: 60,
    qtyConfirmed: null,
    uom: "ea",
    unitPrice: { amountMinor: 18500, currency: "USD" },
    predicted: null,
    promised: "2026-12-22",
    status: "pending",
  }),
];
const email = "Earliest ship is 30 December.";
const change = (evidence: string, confidence: number) => ({
  lineRef: "MC-400",
  kind: "ship_date",
  value: "2026-12-30",
  evidence,
  confidence,
});

function fakeChat(byModel: Record<string, unknown>) {
  const models: string[] = [];
  const ask = (async (prompt: { model: string }) => {
    models.push(prompt.model);
    const args = byModel[prompt.model];
    return {
      choices: [
        {
          finish_reason: "tool_use",
          message: {
            role: "assistant",
            content: "",
            tool_calls:
              args === undefined
                ? undefined
                : [
                    {
                      id: "1",
                      type: "function",
                      index: 0,
                      function: { name: "report_changes", arguments: args },
                    },
                  ],
          },
        },
      ],
    };
  }) as never;
  return { ask, models };
}

describe("readReply", () => {
  test("stops at the first model when it is sure and its quotes hold", async () => {
    const { ask, models } = fakeChat({
      [FIRST_MODEL]: { changes: [change("Earliest ship is 30 December", 0.9)], unclear: [] },
    });
    const { checked, model } = await readReply(email, lines, today, ask);
    expect(model).toBe(FIRST_MODEL);
    expect(models).toEqual([FIRST_MODEL]);
    expect(checked?.result.changes).toHaveLength(1);
  });

  test("asks the second model when a quote fails the check", async () => {
    const { ask, models } = fakeChat({
      [FIRST_MODEL]: { changes: [change("ships on the 30th", 0.9)], unclear: [] },
      [SECOND_MODEL]: JSON.stringify({
        changes: [change("Earliest ship is 30 December", 0.9)],
        unclear: [],
      }),
    });
    const { checked, model } = await readReply(email, lines, today, ask);
    expect(models).toEqual([FIRST_MODEL, SECOND_MODEL]);
    expect(model).toBe(SECOND_MODEL);
    expect(checked?.dropped).toEqual([]);
  });

  test("keeps the first read when the second returns nothing usable", async () => {
    const { ask, models } = fakeChat({
      [FIRST_MODEL]: { changes: [change("Earliest ship is 30 December", 0.5)], unclear: [] },
    });
    const { checked, model } = await readReply(email, lines, today, ask);
    expect(models).toEqual([FIRST_MODEL, SECOND_MODEL]);
    expect(model).toBe(FIRST_MODEL);
    expect(checked?.result.changes[0]?.confidence).toBe(0.5);
  });
});

test("an answer that does not parse is logged without its text", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const bad = { changes: [{ ...change("Mei ships on the 30th", 0.9), kind: "Mei" }], unclear: [] };
  const { ask } = fakeChat({ [FIRST_MODEL]: bad, [SECOND_MODEL]: bad });
  expect((await readReply(email, lines, today, ask)).checked).toBeNull();
  const logged = warn.mock.calls.flat().join("\n");
  warn.mockRestore();
  expect(logged).toContain("tool_use");
  expect(logged).toContain("changes.0.kind");
  expect(logged).not.toContain("Mei");
});
