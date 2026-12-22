import { describe, expect, test } from "vite-plus/test";
import { Change, IssueKey } from "@lucius/domain";
import { cases, type Case } from "../src/cases.ts";
import { TODAY, orders } from "../src/orders.ts";
import { score, type Run } from "../src/score.ts";

const change = (line: string, kind: string, value: unknown, confidence = 0.95) =>
  Change.parse({ lineKey: IssueKey.parse(line), kind, value, evidence: "x", confidence });
const run = (id: string, changes: Change[], unclear = 0): Run => ({
  id,
  model: "m",
  changes,
  unclear: Array.from({ length: unclear }, () => ({ question: "which?", evidence: null })),
  dropped: [],
});
const split: Case = {
  id: "split",
  order: "motor",
  email: "x",
  expect: [
    [1, "quantity", 40],
    [1, "backorder", { qty: 20, until: null }],
  ],
  fair: [[1, "confirmation", null]],
};
const vague: Case = { id: "vague", order: "motor", email: "x", expect: [], asks: true };

describe("score", () => {
  test("counts a change only when line, kind and value all match", () => {
    const result = score(
      [split],
      [
        run("split", [
          change("PRC-11", "quantity", 41),
          change("PRC-11", "backorder", { qty: 20, until: null }),
        ]),
      ],
    );
    expect(result.kinds.quantity).toEqual({ expected: 1, right: 0, extra: 1 });
    expect(result.kinds.backorder).toEqual({ expected: 1, right: 1, extra: 0 });
    expect(result.replies).toEqual({ total: 1, right: 0 });
  });

  test("a change that still needs a buyer to pick its line is not right", () => {
    const unnamed = { ...change("PRC-11", "quantity", 40), orLines: [] };
    const held = change("PRC-11", "backorder", { qty: 20, until: null });
    const result = score([split], [run("split", [unnamed, held])]);
    expect(result.kinds.quantity).toEqual({ expected: 1, right: 0, extra: 1 });
    expect(result.wrongAndApplied).toEqual([]);
  });

  test("a fair extra costs nothing, any other extra does", () => {
    const right = [
      change("PRC-11", "quantity", 40),
      change("PRC-11", "backorder", { qty: 20, until: null }),
    ];
    const confirmed = change("PRC-11", "confirmation", null);
    expect(score([split], [run("split", [...right, confirmed])]).replies.right).toBe(1);
    const dated = change("PRC-11", "ship_date", "2027-01-02");
    const result = score([split], [run("split", [...right, dated])]);
    expect(result.kinds.ship_date).toEqual({ expected: 0, right: 0, extra: 1 });
    expect(result.replies.right).toBe(0);
  });

  test("a wrong change that would apply without a buyer is listed, one a buyer sees is not", () => {
    const sure = change("PRC-11", "ship_date", "2027-01-02");
    const unsure = change("PRC-11", "ship_date", "2027-01-02", 0.5);
    const price = change("PRC-11", "price", { amountMinor: 1, currency: "USD" });
    expect(score([vague], [run("vague", [sure], 1)]).wrongAndApplied).toEqual(["vague: ship_date"]);
    expect(score([vague], [run("vague", [unsure, price], 1)]).wrongAndApplied).toEqual([]);
  });

  test("a vague reply is right only when it comes back as a question", () => {
    expect(score([vague], [run("vague", [], 1)]).questions).toEqual({ expected: 1, asked: 1 });
    expect(score([vague], [run("vague", [])]).replies.right).toBe(0);
  });

  test("a case without an answer counts as wrong and is named", () => {
    const result = score([split, vague], [run("vague", [], 1)]);
    expect(result.replies).toEqual({ total: 2, right: 1 });
    expect(result.kinds.quantity).toEqual({ expected: 1, right: 0, extra: 0 });
    expect(result.unanswered).toEqual(["split"]);
    expect(score([split], [{ ...run("split", []), model: null }]).unanswered).toEqual(["split"]);
  });

  test("part numbers and tracking numbers ignore spacing and the free-text description", () => {
    const track: Case = {
      ...vague,
      asks: undefined,
      id: "t",
      expect: [
        [1, "tracking_number", { carrier: "UPS", number: "12345" }],
        [1, "substitution", { partNumber: "MC-410", description: "" }],
      ],
    };
    const got = [
      change("PRC-11", "tracking_number", { carrier: "UPS", number: "123 45" }),
      change("PRC-11", "substitution", { partNumber: "mc-410", description: "drop-in" }),
    ];
    expect(score([track], [run("t", got)]).replies.right).toBe(1);
    const other = change("PRC-11", "tracking_number", { carrier: "DHL", number: "12345" });
    expect(score([track], [run("t", [other, got[1]!])]).kinds.tracking_number.right).toBe(0);
  });
});

test("units and terms compare by what they mean, not by their wording", () => {
  const terms: Case = {
    ...vague,
    asks: undefined,
    id: "t",
    expect: [
      [1, "payment_terms", "net 45"],
      [1, "unit", "box of 100"],
    ],
  };
  const answer = (pay: string, unit: string) =>
    score(
      [terms],
      [run("t", [change("PRC-11", "payment_terms", pay), change("PRC-11", "unit", unit)])],
    ).replies.right;
  expect(answer("45 days net", "boxes of 100")).toBe(1);
  expect(answer("45% deposit", "box of 100")).toBe(0);
  expect(answer("net 45", "reel of 100")).toBe(0);
});

test("the cases are sound: unique ids, real lines, no past dates", () => {
  expect(new Set(cases.map(({ id }) => id)).size).toBe(cases.length);
  for (const { id, order, expect: wanted, fair = [] } of cases) {
    for (const [line, kind, value] of [...wanted, ...fair]) {
      const key = orders[order][line - 1]?.key;
      expect(key, id).toBeDefined();
      expect(() => change(key!, kind, value), id).not.toThrow();
      for (const day of JSON.stringify(value).match(/\d{4}-\d\d-\d\d/g) ?? []) {
        expect(day >= TODAY, `${id}: ${day}`).toBe(true);
      }
    }
  }
});
