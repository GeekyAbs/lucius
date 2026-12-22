import { describe, expect, test } from "vite-plus/test";
import { Change, IsoDate, LineSnapshot, applyChanges, decide } from "../../src/index.ts";

const line = (overrides: Record<string, unknown> = {}) =>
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
    promised: "2026-12-22",
    predicted: null,
    status: "pending",
    ...overrides,
  });

const change = (kind: string, value: unknown, confidence = 0.9) =>
  Change.parse({ lineKey: "PRC-2", kind, value, evidence: "quote", confidence });

test("confident dates and quantities apply; price, swaps and unsure reads go to a buyer", () => {
  const date = change("ship_date", "2026-12-29");
  const price = change("price", { amountMinor: 13000, currency: "USD" });
  const swap = change("substitution", { partNumber: "MC-410", description: "" });
  const unsure = change("quantity", 40, 0.5);
  const result = decide([date, price, swap, unsure]);
  expect(result.apply).toEqual([date]);
  expect(result.review).toEqual([
    { change: price, reasons: ["price changes need a buyer"] },
    { change: swap, reasons: ["substitutions need a buyer"] },
    { change: unsure, reasons: ["confidence 0.5 is below 0.75"] },
  ]);
});

test("a change that names no line goes to a buyer, however sure the reader is", () => {
  const date = Change.parse({ ...change("ship_date", "2026-12-29", 1), orLines: ["PRC-3"] });
  expect(decide([date])).toEqual({
    apply: [],
    review: [{ change: date, reasons: ["the supplier did not say which line"] }],
  });
});

test("a date inside the push-out we offered is no slip, beyond it only the extra days are", () => {
  const agreed = IsoDate.parse("2026-12-29");
  const on = applyChanges(line(), [change("ship_date", "2026-12-29")], agreed);
  expect(on).toMatchObject({ slipDays: 0, line: { status: "confirmed", promised: "2026-12-29" } });
  const beyond = applyChanges(line(), [change("ship_date", "2026-12-31")], agreed);
  expect(beyond).toMatchObject({ slipDays: 2, line: { status: "delayed" } });
});

test("a later ship date moves the promise and marks the line delayed", () => {
  const result = applyChanges(line(), [change("ship_date", "2026-12-29")]);
  expect(result.line).toMatchObject({ promised: "2026-12-29", status: "delayed" });
  expect(result.slipDays).toBe(7);
});

test("an earlier date moves the promise with no slip", () => {
  const result = applyChanges(line(), [change("ship_date", "2026-12-20")]);
  expect(result.line).toMatchObject({ promised: "2026-12-20", status: "confirmed" });
  expect(result.slipDays).toBe(0);
});

test("a short quantity or a backorder makes the line partial", () => {
  expect(applyChanges(line(), [change("quantity", 40)]).line).toMatchObject({
    qtyConfirmed: 40,
    status: "partial",
  });
  const held = change("backorder", { qty: 20, until: "2027-01-05" });
  expect(applyChanges(line(), [held]).line).toMatchObject({ qtyConfirmed: 40, status: "partial" });
  const most = change("backorder", { qty: 50, until: null });
  expect(applyChanges(line(), [most, most]).line.qtyConfirmed).toBe(0);
});

test("a confirmation confirms the full order unless a quantity says otherwise", () => {
  expect(applyChanges(line(), [change("confirmation", null)]).line).toMatchObject({
    qtyConfirmed: 60,
    status: "confirmed",
  });
  expect(
    applyChanges(line({ qtyConfirmed: 40 }), [change("confirmation", null)]).line.qtyConfirmed,
  ).toBe(60);
  const both = [change("confirmation", null), change("quantity", 50)];
  expect(applyChanges(line(), both).line.qtyConfirmed).toBe(50);
});

test("changes for other lines, notes and received lines leave it alone", () => {
  const other = Change.parse({ ...change("quantity", 10), lineKey: "PRC-3" });
  const note = change("tracking_number", { carrier: null, number: "1Z999" });
  expect(applyChanges(line(), [other, note])).toEqual({ line: line(), slipDays: 0 });
  const received = line({ status: "received" });
  expect(applyChanges(received, [change("ship_date", "2026-12-29")])).toEqual({
    line: received,
    slipDays: 0,
  });
});

test("an accepted price or substitute replaces the old one and confirms nothing", () => {
  const price = { amountMinor: 6100, currency: "USD" };
  const part = { partNumber: "HN-2210-B", description: "" };
  const before = line({ status: "pending" });
  const after = applyChanges(before, [change("price", price), change("substitution", part)]);
  expect(after).toEqual({
    line: { ...before, unitPrice: price, partNumber: "HN-2210-B" },
    slipDays: 0,
  });
});

describe("the rest ships later", () => {
  const rest = change("backorder", { qty: 14, until: "2027-01-05" });

  test("the quantity applies, and a buyer decides whether the plan waits for the rest", () => {
    const { apply, review } = decide([rest]);
    expect(apply).toEqual([rest]);
    expect(review).toEqual([
      {
        change: { ...rest, kind: "ship_date", value: "2027-01-05" },
        reasons: ["the last 14 ship on 2027-01-05; accept if the build has to wait for them"],
      },
    ]);
  });

  test("no question when there is no date, or the line already moves that far", () => {
    expect(decide([change("backorder", { qty: 14, until: null })]).review).toEqual([]);
    expect(decide([rest, change("ship_date", "2027-01-05")]).review).toEqual([]);
  });

  test("several later dates are one question, about the last of them", () => {
    const soon = change("backorder", { qty: 6, until: "2026-12-30" });
    for (const changes of [
      [soon, rest],
      [rest, soon],
    ]) {
      const { apply, review } = decide(changes);
      expect(apply).toEqual(changes);
      expect(review.map((entry) => entry.change.value)).toEqual(["2027-01-05"]);
    }
  });

  test("a date that itself waits for a buyer does not hide the question", () => {
    const unsureDate = change("ship_date", "2027-01-08", 0.6);
    expect(decide([unsureDate, rest]).review.map((entry) => entry.change.value)).toEqual([
      "2027-01-08",
      "2027-01-05",
    ]);
  });

  test("no question when the line already waits that long, or nothing is held back", () => {
    expect(decide([rest], [line({ promised: "2027-01-05" })]).review).toEqual([]);
    expect(decide([rest], [line({ promised: "2027-01-04" })]).review).toHaveLength(1);
    const none = change("backorder", { qty: 0, until: "2027-01-05" });
    expect(decide([none]).review).toEqual([]);
  });

  test("an unsure backorder is one question, not two", () => {
    const unsure = { ...rest, confidence: 0.6 };
    const { apply, review } = decide([unsure]);
    expect(apply).toEqual([]);
    expect(review.map((entry) => entry.change)).toEqual([unsure]);
  });
});

test("a unit or payment terms always go to a buyer, a lead time is only noted", () => {
  const unit = change("unit", "box of 100", 1);
  const terms = change("payment_terms", "net 45", 1);
  const lead = change("lead_time", 42);
  const result = decide([unit, terms, lead]);
  expect(result.apply).toEqual([lead]);
  expect(result.review.map(({ reasons }) => reasons)).toEqual([
    ["a different unit needs a buyer"],
    ["payment terms need a buyer"],
  ]);
  expect(applyChanges(line(), [lead, unit, terms])).toEqual({ line: line(), slipDays: 0 });
});
