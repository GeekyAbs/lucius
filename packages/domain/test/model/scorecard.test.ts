import { expect, test } from "vite-plus/test";
import {
  HistoryEvent,
  IsoDate,
  IsoDateTime,
  Supplier,
  SupplierId,
  addDays,
  buildScorecard,
  renderScorecardHtml,
  weekOf,
} from "../../src/index.ts";

const supplier = (id: string, name: string): Supplier =>
  Supplier.parse({
    id,
    name,
    country: "US",
    timezone: "America/Chicago",
    language: "en-US",
    contacts: [{ name: "A", email: "a@example.com", phone: null, role: "Sales" }],
    toneNotes: "",
    autonomy: "lead",
    planOn: "predicted",
    typicalReplyHours: 24,
  });

test("weekOf is the Monday of the ISO week", () => {
  expect(weekOf(IsoDate.parse("2026-12-18"))).toBe("2026-12-14");
  expect(weekOf(IsoDate.parse("2026-12-14"))).toBe("2026-12-14");
  expect(weekOf(IsoDate.parse("2026-12-20"))).toBe("2026-12-14");
});

test("scorecard counts open lines, late lines, on-time deliveries and reply median", () => {
  const suppliers = [supplier("sup_fast", "Fast Co"), supplier("sup_slow", "Slow Co")];
  const promised = IsoDate.parse("2026-11-01");
  const history = [
    ["sup_fast", -2, 10],
    ["sup_fast", 0, 20],
    ["sup_slow", 4, 30],
    ["sup_slow", 6, 50],
  ].flatMap(([supplierId, slip, hours]) => [
    HistoryEvent.parse({
      supplierId,
      poNumber: `PO-${slip}`,
      at: "2026-10-01T00:00:00Z",
      kind: "reply",
      hours,
    }),
    HistoryEvent.parse({
      supplierId,
      poNumber: `PO-${slip}`,
      at: "2026-10-02T00:00:00Z",
      kind: "promise",
      lineNo: 1,
      promised,
    }),
    HistoryEvent.parse({
      supplierId,
      poNumber: `PO-${slip}`,
      at: `${addDays(promised, Number(slip))}T15:00:00Z`,
      kind: "actual",
      lineNo: 1,
      received: addDays(promised, Number(slip)),
    }),
  ]);
  const fastId = SupplierId.parse("sup_fast");
  const slowId = SupplierId.parse("sup_slow");
  const lines = [
    {
      poKey: "PRC-1",
      supplierId: fastId,
      status: "pending" as const,
      promised: IsoDate.parse("2026-12-20"),
      predicted: IsoDate.parse("2026-12-20"),
    },
    {
      poKey: "PRC-2",
      supplierId: slowId,
      status: "pending" as const,
      promised: IsoDate.parse("2026-12-20"),
      predicted: IsoDate.parse("2026-12-25"),
    },
    {
      poKey: "PRC-3",
      supplierId: slowId,
      status: "received" as const,
      promised: IsoDate.parse("2026-12-20"),
      predicted: IsoDate.parse("2026-12-25"),
    },
  ];

  const scorecard = buildScorecard({
    suppliers,
    history,
    lines,
    weekOf: weekOf(IsoDate.parse("2026-12-18")),
    generatedAt: IsoDateTime.parse("2026-12-18T10:00:00Z"),
  });

  expect(scorecard.suppliers.map((s) => s.supplierName)).toEqual(["Slow Co", "Fast Co"]);
  const slow = scorecard.suppliers[0]!;
  expect(slow).toMatchObject({
    openPos: 1,
    openLines: 1,
    lateLines: 1,
    onTimeDeliveries: 0,
    lateDeliveries: 2,
    onTimeRate: 0,
    medianReplyHours: 40,
  });
  const fast = scorecard.suppliers[1]!;
  expect(fast).toMatchObject({
    openPos: 1,
    openLines: 1,
    lateLines: 0,
    onTimeDeliveries: 2,
    lateDeliveries: 0,
    onTimeRate: 1,
    medianReplyHours: 15,
  });

  const html = renderScorecardHtml(scorecard);
  expect(html).toContain("<td>Slow Co</td>");
  expect(html).toContain("<td>0% (0/2)</td>");
});

test("a supplier with no deliveries has no rate yet", () => {
  const scorecard = buildScorecard({
    suppliers: [supplier("sup_new", "New Co")],
    history: [],
    lines: [],
    weekOf: IsoDate.parse("2026-12-14"),
    generatedAt: IsoDateTime.parse("2026-12-18T10:00:00Z"),
  });
  expect(scorecard.suppliers[0]).toMatchObject({ onTimeRate: null, medianReplyHours: null });
  expect(renderScorecardHtml(scorecard)).toContain("<td>n/a</td>");
});

test("re-promising a late part does not make it on time", () => {
  const event = (kind: "promise" | "actual", date: string) =>
    HistoryEvent.parse({
      supplierId: "sup_late",
      poNumber: "PO-1",
      lineNo: 1,
      at: "2026-10-01T00:00:00Z",
      kind,
      [kind === "promise" ? "promised" : "received"]: date,
    });
  const scorecard = buildScorecard({
    suppliers: [supplier("sup_late", "Late Co")],
    history: [
      event("promise", "2026-11-01"),
      event("promise", "2026-11-20"),
      event("actual", "2026-11-19"),
    ],
    lines: [],
    weekOf: IsoDate.parse("2026-12-14"),
    generatedAt: IsoDateTime.parse("2026-12-18T10:00:00Z"),
  });
  expect(scorecard.suppliers[0]).toMatchObject({ onTimeDeliveries: 0, lateDeliveries: 1 });
});
