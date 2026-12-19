import { describe, expect, test } from "vite-plus/test";
import {
  HistoryEvent,
  IsoDate,
  IsoDateTime,
  SupplierId,
  predictDate,
  recordPromise,
  recordReceipt,
  supplierDrift,
} from "../../src/index.ts";
import { kestrelWorld } from "../../fixtures/kestrel.ts";

const date = (value: string) => IsoDate.parse(value);
const at = IsoDateTime.parse("2026-12-19T10:00:00Z");
const promise = (po: string, promised: string, lineNo = 1) =>
  HistoryEvent.parse({ supplierId: "sup_a", poNumber: po, at, kind: "promise", lineNo, promised });
const actual = (po: string, received: string, lineNo = 1) =>
  HistoryEvent.parse({ supplierId: "sup_a", poNumber: po, at, kind: "actual", lineNo, received });
/** One delivered order per entry, that many days after its promise. */
const slips = (...days: number[]) =>
  days.flatMap((days, i) => [
    promise(`PO-${i}`, "2026-06-01"),
    actual(`PO-${i}`, `2026-06-${String(1 + days).padStart(2, "0")}`),
  ]);

describe("supplierDrift", () => {
  test("is the median slip, so one disaster does not move it", () => {
    expect(supplierDrift(slips(3, 4, 5, 4, 29))).toEqual({ days: 4, spread: 1, samples: 5 });
  });

  test("needs three deliveries before it says anything", () => {
    expect(supplierDrift(slips(4, 4))).toBeNull();
    expect(supplierDrift([...slips(4, 4), promise("PO-9", "2026-07-01")])).toBeNull();
  });

  test("counts deliveries, not promises: one line re-dated twice is one delivery", () => {
    const line = [promise("PO-9", "2026-06-01"), promise("PO-9", "2026-06-05")];
    const one = [...line, actual("PO-9", "2026-06-07")];
    expect(supplierDrift([...one, ...slips(4)])).toBeNull();
    expect(supplierDrift([...one, ...slips(4, 4)])).toEqual({ days: 4, spread: 1, samples: 3 });
  });

  test("keeps lines of one order apart", () => {
    const events = [
      promise("PO-1", "2026-06-01", 1),
      promise("PO-1", "2026-06-10", 2),
      actual("PO-1", "2026-06-03", 1),
      actual("PO-1", "2026-06-12", 2),
      ...slips(2),
    ];
    expect(supplierDrift(events)).toEqual({ days: 2, spread: 0, samples: 3 });
  });
});

describe("predictDate", () => {
  const today = date("2026-12-19");
  const drift = { days: 4, spread: 1, samples: 9 };

  test("adds the usual slip to the promise", () => {
    expect(predictDate(date("2026-12-29"), drift, today)).toBe("2027-01-02");
  });

  test("never lands in the past for a part that has not arrived", () => {
    expect(predictDate(date("2026-12-01"), drift, today)).toBe("2026-12-19");
  });

  test("an overdue part is late even with no track record", () => {
    expect(predictDate(date("2026-12-18"), null, today)).toBe("2026-12-19");
  });

  test("is unknown without a promise or a track record", () => {
    expect(predictDate(null, drift, today)).toBeNull();
    expect(predictDate(date("2026-12-29"), null, today)).toBeNull();
  });
});

describe("recording history", () => {
  const line = {
    supplierId: SupplierId.parse("sup_a"),
    poNumber: "PO-1",
    lineNo: 1,
  };

  test("a first re-date keeps the original promise too", () => {
    const events = recordPromise([], line, {
      from: date("2026-12-20"),
      to: date("2026-12-29"),
      at,
    });
    expect(events.map((e) => (e.kind === "promise" ? e.promised : null))).toEqual([
      "2026-12-20",
      "2026-12-29",
    ]);
    const more = recordPromise(events, line, {
      from: date("2026-12-29"),
      to: date("2027-01-04"),
      at,
    });
    expect(more.map((e) => (e.kind === "promise" ? e.promised : null))).toEqual([
      "2026-12-20",
      "2026-12-29",
      "2027-01-04",
    ]);
  });

  test("a delay we asked for replaces the old promise, so it is not held against them", () => {
    const before = recordPromise([], line, { from: null, to: date("2026-12-20"), at });
    const after = recordPromise(before, line, {
      from: date("2026-12-20"),
      to: date("2026-12-29"),
      at,
      agreed: true,
    });
    expect(after.map((e) => (e.kind === "promise" ? e.promised : null))).toEqual(["2026-12-29"]);
  });

  test("a receipt is recorded once, with the promise it answers", () => {
    const once = recordReceipt([], line, {
      promised: date("2026-12-20"),
      received: date("2026-12-22"),
      at,
    });
    expect(once).toEqual([
      { ...line, at, kind: "promise", promised: "2026-12-20" },
      { ...line, at, kind: "actual", received: "2026-12-22" },
    ]);
    expect(recordReceipt(once, line, { promised: null, received: date("2026-12-24"), at })).toBe(
      once,
    );
  });
});

test("the demo suppliers each have enough history to predict from", () => {
  const world = kestrelWorld(date("2026-12-19"));
  const drift = world.suppliers.map(({ id }) =>
    supplierDrift(world.history.filter((event) => event.supplierId === id)),
  );
  expect(drift.every((d) => d !== null && d.samples >= 3)).toBe(true);
});
