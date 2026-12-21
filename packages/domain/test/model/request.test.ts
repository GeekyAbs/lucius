import { describe, expect, test } from "vite-plus/test";
import { IsoDate, LineSnapshot, SupplierRequest, requestProblem } from "../../src/index.ts";

const today = IsoDate.parse("2026-12-19");
const line = (over: Record<string, unknown> = {}) =>
  LineSnapshot.parse({
    key: "PRC-2",
    poKey: "PRC-1",
    lineNo: 1,
    partNumber: "MC-400",
    description: "motor controller",
    qtyOrdered: 60,
    qtyConfirmed: null,
    uom: "ea",
    unitPrice: { amountMinor: 12000, currency: "USD" },
    promised: "2026-12-29",
    predicted: null,
    status: "pending",
    ...over,
  });
const ask = (raw: unknown, lines = [line()]) =>
  requestProblem(SupplierRequest.parse(raw), lines, today);

describe("requestProblem", () => {
  test("a request that changes something is fine", () => {
    expect(ask({ kind: "expedite", askFor: "2026-12-24" })).toBeNull();
    expect(ask({ kind: "push_out", askFor: "2027-01-10" })).toBeNull();
    expect(ask({ kind: "split", askFor: "2026-12-24", qty: 20 })).toBeNull();
    expect(ask({ kind: "reduce", qty: 40 })).toBeNull();
    expect(ask({ kind: "lead_time" })).toBeNull();
    expect(ask({ kind: "expedite", askFor: "2026-12-24" }, [line({ promised: null })])).toBeNull();
  });

  test("a date in the past is refused", () => {
    expect(ask({ kind: "expedite", askFor: "2026-12-18" })).toContain("in the past");
  });

  test("sooner has to be before the promise and later after it, on every line", () => {
    const lines = [line(), line({ key: "PRC-3", lineNo: 2, promised: "2026-12-22" })];
    expect(ask({ kind: "expedite", askFor: "2026-12-24" }, lines)).toContain("PRC-3");
    expect(ask({ kind: "push_out", askFor: "2026-12-29" })).toContain("PRC-2");
  });

  test("a quantity is about one line and less than was ordered", () => {
    const two = [line(), line({ key: "PRC-3", lineNo: 2 })];
    expect(ask({ kind: "reduce", qty: 40 }, two)).toContain("one line");
    expect(ask({ kind: "lead_time" }, two)).toContain("one line");
    expect(ask({ kind: "reduce", qty: 60 })).toContain("fewer than the 60 ordered");
    expect(ask({ kind: "split", askFor: "2026-12-24", qty: 61 })).toContain("fewer than");
  });
});
