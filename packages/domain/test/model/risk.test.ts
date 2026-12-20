import { describe, expect, test } from "vite-plus/test";
import {
  IsoDate,
  LineSnapshot,
  byRisk,
  partRisk,
  type BlockedItem,
  type Part,
} from "../../src/index.ts";

const item = (
  key: string,
  due: string | null,
  blocks: string[] = [],
  kind: BlockedItem["kind"] = "task",
): BlockedItem => ({
  key,
  kind,
  summary: key,
  ownerAccountId: null,
  ownerName: null,
  due: due ? IsoDate.parse(due) : null,
  blocks,
});
const items = new Map(
  [
    item("K2-4", "2026-12-26", ["K2-1"]),
    item("K2-7", "2026-12-30", ["K2-2"]),
    item("K2-1", "2026-12-29", ["K2-2"], "milestone"),
    item("K2-2", "2027-01-24", ["K2-4"], "milestone"),
  ].map((entry) => [entry.key, entry]),
);
const line = (over: Record<string, unknown> = {}) =>
  LineSnapshot.parse({
    key: "PRC-4",
    poKey: "PRC-3",
    lineNo: 1,
    partNumber: "MC-400",
    description: "Drive motor controller",
    qtyOrdered: 60,
    qtyConfirmed: null,
    uom: "ea",
    unitPrice: { amountMinor: 100, currency: "USD" },
    promised: "2026-12-23",
    predicted: "2026-12-27",
    status: "pending",
    ...over,
  });

describe("partRisk", () => {
  test("measures the likely arrival against the first work that needs the part", () => {
    const { risk, chain } = partRisk(line(), ["K2-7", "K2-4"], items);
    expect(risk).toMatchObject({ expected: "2026-12-27", margin: -1, level: "late" });
    expect(risk.need?.key).toBe("K2-4");
    expect(chain.map(({ key }) => key)).toEqual(["K2-4", "K2-1"]);
  });

  test("a prediction earlier than the promise does not make the part early", () => {
    const { risk } = partRisk(line({ predicted: "2026-12-20" }), ["K2-4"], items);
    expect(risk).toMatchObject({ expected: "2026-12-23", margin: 3, level: "fits" });
  });

  test("calls a small margin tight, the same day included", () => {
    for (const promised of ["2026-12-24", "2026-12-26"]) {
      const { risk } = partRisk(line({ promised, predicted: null }), ["K2-4"], items);
      expect(risk.level).toBe("tight");
    }
  });

  test("says unknown rather than guess when a date or the links are missing", () => {
    expect(partRisk(line({ promised: null, predicted: null }), ["K2-4"], items).risk.level).toBe(
      "unknown",
    );
    expect(partRisk(line(), [], items)).toEqual({
      risk: { expected: "2026-12-27", need: null, margin: null, level: "unknown" },
      chain: [],
    });
  });

  test("a part that has arrived holds nothing up", () => {
    expect(partRisk(line({ status: "received" }), ["K2-4"], items).risk.level).toBe("arrived");
  });

  test("shows the chain to the item asked about, through a loop in the links", () => {
    const { chain } = partRisk(line(), ["K2-4"], items, "K2-2");
    expect(chain.map(({ key }) => key)).toEqual(["K2-4", "K2-1", "K2-2"]);
  });
});

test("byRisk puts the worst first", () => {
  const part = (key: string, blocks: string[], over = {}) => ({
    line: line({ key, ...over }),
    ...partRisk(line(over), blocks, items),
  });
  const parts = [
    part("PRC-9", ["K2-4"], { status: "received" }),
    part("PRC-8", ["K2-2"], { predicted: null }),
    part("PRC-7", ["K2-4"]),
    part("PRC-6", ["K2-4"], { predicted: "2027-01-02" }),
  ] as Part[];
  expect(parts.sort(byRisk).map((entry) => entry.line.key)).toEqual([
    "PRC-6",
    "PRC-7",
    "PRC-8",
    "PRC-9",
  ]);
});
