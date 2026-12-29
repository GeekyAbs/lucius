import { describe, expect, test, vi } from "vite-plus/test";
import { IsoDate } from "@lucius/domain";

vi.mock("@forge/llm", () => ({ chat: vi.fn() }));

import { readCall } from "../src/calls/extract.ts";

const LINES = [
  {
    poKey: "PRC-1",
    lineNo: 1,
    partNumber: "MC-400",
    description: "Motor controller",
    qtyOrdered: 100,
    qtyConfirmed: null,
    uom: "ea",
    unitPrice: { amountMinor: 4200, currency: "USD" },
    predicted: null,
    status: "pending",
    key: "PRC-12",
    promised: null,
  },
] as never;
const CALL = {
  transcript: "Assistant: so that's 40 units on Dec 30?\nSupplier: we can ship on the fifth",
  supplierSaid: "we can ship on the fifth",
  lines: LINES,
  today: IsoDate.parse("2026-12-20"),
};

const reply = (confidence: number) => ({
  choices: [
    {
      message: {
        tool_calls: [
          {
            function: {
              arguments: JSON.stringify({
                changes: [
                  {
                    kind: "ship_date",
                    lineRef: null,
                    value: "2027-01-05",
                    evidence: "we can ship on the fifth",
                    confidence,
                  },
                ],
                unclear: [],
              }),
            },
          },
        ],
      },
    },
  ],
});

// A low-confidence first read always triggers the second (Sonnet) pass.
const unsureAsk = (second: () => Promise<never>) =>
  vi.fn().mockResolvedValueOnce(reply(0.4)).mockImplementationOnce(second) as never;

describe("readCall", () => {
  test("keeps the first read when the retry hits a quota error", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const ask = unsureAsk(async () => {
      throw Object.assign(new Error("quota exceeded"), { status: 429 });
    });

    const result = await readCall(CALL, ask);

    expect(result?.result.changes).toHaveLength(1);
    expect(result?.result.changes[0]).toMatchObject({ kind: "ship_date", value: "2027-01-05" });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  test("rethrows a non-quota error from the retry", async () => {
    const ask = unsureAsk(async () => {
      throw new Error("model exploded");
    });

    await expect(readCall(CALL, ask)).rejects.toThrow("model exploded");
  });

  test("a quote from our own agent is not evidence", async () => {
    const ask = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            tool_calls: [
              {
                function: {
                  arguments: JSON.stringify({
                    changes: [
                      {
                        kind: "ship_date",
                        lineRef: null,
                        value: "2027-01-05",
                        evidence: "so that's 40 units on Dec 30",
                        confidence: 0.95,
                      },
                    ],
                    unclear: [],
                  }),
                },
              },
            ],
          },
        },
      ],
    });

    const result = await readCall(CALL, ask as never);

    expect(result?.result.changes).toHaveLength(0);
    expect(result?.dropped[0]?.reason).toBe("evidence_not_in_source");
  });
});

test("a date said without naming a line keeps every line on the call", async () => {
  const lines = [...(LINES as object[]), { ...(LINES as object[])[0], key: "PRC-13", lineNo: 2 }];
  const ask = vi.fn().mockResolvedValue(reply(0.95));
  const checked = await readCall({ ...CALL, lines: lines as never }, ask as never);
  expect(checked?.dropped).toEqual([]);
  expect(checked?.result.changes).toMatchObject([
    { kind: "ship_date", value: "2027-01-05", lineKey: "PRC-12", orLines: ["PRC-13"] },
  ]);
  expect(ask).toHaveBeenCalledTimes(2);
});

test("an answer that does not parse is logged without its text", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const args = JSON.stringify({ changes: [{ kind: "Mei", evidence: "Mei said so" }] });
  const ask = vi.fn().mockResolvedValue({
    choices: [
      {
        finish_reason: "tool_use",
        message: { tool_calls: [{ function: { arguments: args } }] },
      },
    ],
  });
  await readCall(CALL, ask as never);
  const logged = warn.mock.calls.flat().join("\n");
  warn.mockRestore();
  expect(logged).toContain("tool_use");
  expect(logged).toContain("changes.0.kind");
  expect(logged).not.toContain("Mei");
});
