import { expect, test } from "vite-plus/test";
import { LineProperty, LineSnapshot } from "../../src/index.ts";

const line = {
  poKey: "PRC-1",
  lineNo: 1,
  partNumber: "MC-400",
  description: "Motor controller",
  qtyOrdered: 60,
  qtyConfirmed: null,
  uom: "ea",
  unitPrice: { amountMinor: 18500, currency: "USD" },
  predicted: null,
  status: "pending",
};
const snapshot = { ...line, key: "PRC-2", promised: "2026-12-22" };

test("confirmed quantity may be unset or up to the order, never above", () => {
  for (const schema of [LineProperty, LineSnapshot]) {
    const base = schema === LineProperty ? line : snapshot;
    expect(schema.safeParse(base).success).toBe(true);
    expect(schema.safeParse({ ...base, qtyConfirmed: 60 }).success).toBe(true);
    expect(schema.safeParse({ ...base, qtyConfirmed: 61 }).success).toBe(false);
  }
});

test("a dispute leaves something owed", () => {
  const dispute = { problem: "cracked", on: "2026-12-18" };
  for (const schema of [LineProperty, LineSnapshot]) {
    const base = schema === LineProperty ? line : snapshot;
    expect(schema.safeParse({ ...base, dispute: { ...dispute, usable: 59 } }).success).toBe(true);
    const all = schema.safeParse({ ...base, dispute: { ...dispute, usable: 60 } });
    expect(all.error?.issues[0]?.message).toContain("nothing owed");
  }
});
