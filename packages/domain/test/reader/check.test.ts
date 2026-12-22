import { describe, expect, test } from "vite-plus/test";
import {
  IsoDate,
  LineSnapshot,
  ReaderOutput,
  checkReaderOutput,
  failedCheck,
} from "../../src/index.ts";

const today = IsoDate.parse("2026-12-18");
const lines = [
  {
    key: "PRC-12",
    poKey: "PRC-10",
    lineNo: 1,
    partNumber: "MC-400",
    description: "Motor controller, 48 V",
    qtyOrdered: 60,
    qtyConfirmed: null,
    uom: "ea",
    unitPrice: { amountMinor: 18500, currency: "USD" },
    predicted: null,
    promised: "2026-12-22",
    status: "pending",
  },
  {
    key: "PRC-13",
    poKey: "PRC-10",
    lineNo: 2,
    partNumber: "MC-410-HV",
    description: "Motor controller, 96 V",
    qtyOrdered: 10,
    qtyConfirmed: null,
    uom: "ea",
    unitPrice: { amountMinor: 26000, currency: "USD" },
    predicted: null,
    promised: "2026-12-22",
    status: "pending",
  },
].map((line) => LineSnapshot.parse(line));

const source =
  "The MC-400 units are held at customs. Earliest ship is 30 December, and we can only send 40 of the 60.\nLine 2 ships on time.";

const read = (changes: unknown[], unclear: unknown[] = []) =>
  checkReaderOutput({
    output: ReaderOutput.parse({ changes, unclear }),
    source,
    lines,
    today,
  });

const shipDate = {
  lineRef: "MC-400",
  kind: "ship_date",
  value: "2026-12-30",
  evidence: "Earliest ship is 30 December",
  confidence: 0.9,
};

describe("checkReaderOutput", () => {
  test("keeps a quoted change and maps the part number to its line", () => {
    const { result, dropped } = read([shipDate]);
    const { lineRef: _, ...rest } = shipDate;
    expect(result.changes).toEqual([{ ...rest, lineKey: "PRC-12" }]);
    expect(dropped).toEqual([]);
  });

  test("maps 'line 2' and part numbers written with other spacing or case", () => {
    const { result } = read([
      {
        ...shipDate,
        lineRef: "Line 2",
        evidence: "Line 2 ships on time",
        kind: "confirmation",
        value: null,
      },
      { ...shipDate, lineRef: "mc 400" },
    ]);
    expect(result.changes.map((c) => c.lineKey)).toEqual(["PRC-13", "PRC-12"]);
  });

  test("does not match MC-400 inside MC-410-HV or the other way round", () => {
    const { dropped } = read([{ ...shipDate, lineRef: "MC-4" }]);
    expect(dropped.map((d) => d.reason)).toEqual(["unknown_line"]);
  });

  test("drops a paraphrased quote", () => {
    const { result, dropped } = read([{ ...shipDate, evidence: "ships on the 30th" }]);
    expect(result.changes).toEqual([]);
    expect(dropped.map((d) => d.reason)).toEqual(["evidence_not_in_source"]);
  });

  test("drops values the PO cannot hold", () => {
    const { dropped } = read([
      { ...shipDate, value: "2026-12-01" },
      { ...shipDate, kind: "quantity", value: 80, evidence: "we can only send 40 of the 60" },
      {
        ...shipDate,
        kind: "price",
        value: { amountMinor: 19000, currency: "EUR" },
        evidence: "we can only send 40 of the 60",
      },
    ]);
    expect(dropped.map((d) => d.reason)).toEqual([
      "date_in_past",
      "qty_over_order",
      "currency_mismatch",
    ]);
  });

  const unnamed = { ...shipDate, lineRef: null };

  test("a null line ref is the only line of a one-line order", () => {
    const { result } = checkReaderOutput({
      output: ReaderOutput.parse({ changes: [unnamed], unclear: [] }),
      source,
      lines: lines.slice(0, 1),
      today,
    });
    expect(result.changes).toMatchObject([{ lineKey: "PRC-12" }]);
    expect(result.changes[0]).not.toHaveProperty("orLines");
  });

  test.each([
    ["ship_date", "2026-12-30", "Earliest ship is 30 December"],
    ["quantity", 8, "we can only send 40 of the 60"],
    ["backorder", { qty: 5, until: null }, "we can only send 40 of the 60"],
  ])("a %s that names no line keeps every line it could be about", (kind, value, evidence) => {
    const checked = read([{ ...unnamed, kind, value, evidence }]);
    expect(checked.dropped).toEqual([]);
    expect(checked.result.changes).toMatchObject([
      { kind, value, lineKey: "PRC-12", orLines: ["PRC-13"] },
    ]);
    expect(failedCheck(checked)).toBe(true);
  });

  test("lines the change cannot be about are left out", () => {
    const forty = { ...unnamed, kind: "quantity", value: 40, evidence: "40 of the 60" };
    expect(read([forty]).result.changes).toMatchObject([{ lineKey: "PRC-12", orLines: [] }]);
    const received = checkReaderOutput({
      output: ReaderOutput.parse({ changes: [unnamed], unclear: [] }),
      source,
      lines: [{ ...lines[0]!, status: "received" }, lines[1]!],
      today,
    });
    expect(received.result.changes).toMatchObject([{ lineKey: "PRC-13", orLines: [] }]);
  });

  test("a change that names no line and fits none is dropped", () => {
    const past = { ...unnamed, value: "2026-12-01" };
    expect(read([past]).dropped.map((d) => d.reason)).toEqual(["date_in_past"]);
  });

  test("a change that names no line does not contradict one that does", () => {
    const { result, dropped } = read([shipDate, { ...unnamed, value: "2027-01-08" }]);
    expect(dropped).toEqual([]);
    expect(result.changes.map((c) => c.value)).toEqual(["2026-12-30", "2027-01-08"]);
  });

  test("collapses duplicates and keeps the most confident one", () => {
    const { result } = read([
      { ...shipDate, confidence: 0.6 },
      { ...shipDate, confidence: 0.95 },
    ]);
    expect(result.changes.map((c) => c.confidence)).toEqual([0.95]);
  });

  test("drops contradicting values and over-allocated quantities on one line", () => {
    const qty = (kind: string, value: unknown) => ({
      ...shipDate,
      kind,
      value,
      evidence: "we can only send 40 of the 60",
    });
    expect(
      read([shipDate, { ...shipDate, value: "2027-01-05" }]).dropped.map((d) => d.reason),
    ).toEqual(["conflicting", "conflicting"]);
    const over = read([qty("quantity", 60), qty("backorder", { qty: 60, until: null })]);
    expect(over.result.changes).toEqual([]);
    const fits = read([qty("quantity", 40), qty("backorder", { qty: 20, until: null })]);
    expect(fits.result.changes).toHaveLength(2);
  });

  test("passes unclear questions through", () => {
    const unclear = [{ question: "Which week is next week?", evidence: null }];
    expect(read([], unclear).result.unclear).toEqual(unclear);
  });
});

test("a backorder without a date or a parcel without a carrier may leave the field out", () => {
  const base = { lineRef: null, evidence: "x", confidence: 0.9 };
  const parsed = ReaderOutput.parse({
    changes: [
      { ...base, kind: "backorder", value: { qty: 15 } },
      { ...base, kind: "tracking_number", value: { number: "7489" } },
    ],
    unclear: [],
  });
  expect(parsed.changes.map(({ value }) => value)).toEqual([
    { qty: 15, until: null },
    { carrier: null, number: "7489" },
  ]);
});

test("a tracking number for the whole shipment counts for every line", () => {
  const said = "UPS tracking 1Z999AA10123456784 covers all lines.";
  const { result, dropped } = checkReaderOutput({
    output: ReaderOutput.parse({
      changes: [
        {
          lineRef: null,
          kind: "tracking_number",
          value: { carrier: "UPS", number: "1Z999AA10123456784" },
          evidence: said,
          confidence: 0.9,
        },
      ],
      unclear: [],
    }),
    source: said,
    lines,
    today,
  });
  expect(result.changes.map(({ lineKey }) => lineKey)).toEqual(["PRC-12", "PRC-13"]);
  expect(dropped).toEqual([]);
});

describe("a check-back that names no line", () => {
  const said = "Can you check back on December twenty eight?";
  const back = (value: string) =>
    checkReaderOutput({
      output: ReaderOutput.parse({
        changes: [{ lineRef: null, kind: "check_back", value, evidence: said, confidence: 0.9 }],
        unclear: [],
      }),
      source: said,
      lines,
      today,
    });

  test("is about every line we asked about", () => {
    const { result, dropped } = back("2026-12-28");
    expect(result.changes.map(({ lineKey, value }) => [lineKey, value])).toEqual([
      ["PRC-12", "2026-12-28"],
      ["PRC-13", "2026-12-28"],
    ]);
    expect(dropped).toEqual([]);
  });

  test("is left out once when the day has passed", () => {
    const { result, dropped } = back("2026-12-01");
    expect(result.changes).toEqual([]);
    expect(dropped.map(({ reason }) => reason)).toEqual(["date_in_past"]);
  });
});

describe("unit and payment terms", () => {
  const said = "MC-400 is sold per ea now. Payment terms are net 45.";
  const reading = (...changes: unknown[]) =>
    checkReaderOutput({
      output: ReaderOutput.parse({ changes, unclear: [] }),
      source: said,
      lines,
      today,
    });
  const terms = { kind: "payment_terms", value: "net 45", evidence: "net 45", confidence: 0.9 };

  test("terms are about the whole order, so one change however many lines are named", () => {
    const { result, dropped } = reading(
      { ...terms, lineRef: null },
      { ...terms, lineRef: "MC-400" },
      { ...terms, lineRef: "line 2" },
    );
    expect(result.changes.map(({ lineKey }) => lineKey)).toEqual(["PRC-12"]);
    expect(dropped).toEqual([]);
  });

  test("the unit already on the order is no change", () => {
    const unit = { lineRef: "MC-400", kind: "unit", evidence: "sold per ea", confidence: 0.9 };
    expect(reading({ ...unit, value: "EA" }).dropped.map((d) => d.reason)).toEqual(["same_unit"]);
    expect(failedCheck(reading({ ...unit, value: "EA" }))).toBe(false);
    for (const value of ["box of 10", "箱"]) {
      expect(reading({ ...unit, value }).result.changes).toHaveLength(1);
    }
  });
});
