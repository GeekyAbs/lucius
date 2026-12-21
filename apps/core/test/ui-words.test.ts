import { describe, expect, test } from "vite-plus/test";
import { IsoDate, LineSnapshot, type Part, type PartRisk } from "@lucius/domain";
import {
  buildHeadline,
  chaseText,
  failure,
  gap,
  knockOn,
  orderHeadline,
  scaleFor,
} from "../src/ui/words.ts";

const need = {
  key: "K2-4",
  kind: "task" as const,
  summary: "Drive motor bring-up",
  ownerName: null,
  due: IsoDate.parse("2026-12-26"),
};
const part = (key: string, risk: Partial<PartRisk>, over = {}): Part => ({
  line: LineSnapshot.parse({
    key,
    poKey: "PRC-3",
    lineNo: 1,
    partNumber: `P-${key}`,
    description: "",
    qtyOrdered: 60,
    qtyConfirmed: null,
    uom: "ea",
    unitPrice: { amountMinor: 1, currency: "USD" },
    promised: "2026-12-24",
    predicted: null,
    status: "pending",
    ...over,
  }),
  poKey: "PRC-3" as Part["poKey"],
  poNumber: "KR-PO-2041",
  supplier: "Jadecrest",
  risk: { expected: IsoDate.parse("2026-12-24"), need, margin: 2, level: "tight", ...risk },
  chain: [need],
});

describe("gap", () => {
  test("says late, spare or the same day", () => {
    expect(gap(part("PRC-4", { margin: -1, level: "late" }).risk)).toBe("1 day late");
    expect(gap(part("PRC-4", { margin: 4, level: "fits" }).risk)).toBe("4 days spare");
    expect(gap(part("PRC-4", { margin: 0 }).risk)).toBe("Lands the day it is needed");
    expect(gap(part("PRC-4", { margin: null, need: null, level: "unknown" }).risk)).toBe(
      "Nothing waits on it",
    );
  });
});

describe("orderHeadline", () => {
  test("names the one late part and the work it holds up", () => {
    const parts = [part("PRC-4", { margin: -2, level: "late" }), part("PRC-5", {})];
    expect(orderHeadline(parts)).toBe(
      "P-PRC-4 lands 2 days late: Drive motor bring-up needs it Dec 26.",
    );
  });

  test("counts several late parts, and gives the spare days when all fit", () => {
    const late = part("PRC-4", { margin: -2, level: "late" });
    expect(
      orderHeadline([
        late,
        { ...late, line: { ...late.line, key: "PRC-5" as Part["line"]["key"] } },
      ]),
    ).toBe("2 of 2 open lines land after the build needs them.");
    expect(orderHeadline([part("PRC-4", { margin: 5, level: "fits" }), part("PRC-5", {})])).toBe(
      "On time, with 2 days to spare on the tightest line.",
    );
  });
});

test("buildHeadline gives the worst case for the work being looked at", () => {
  const evt = { ...need, key: "K2-1", summary: "EVT build", due: IsoDate.parse("2026-12-29") };
  const late = part("PRC-4", { margin: -3, level: "late" });
  expect(knockOn(late, evt)).toBe("2027-01-01");
  expect(buildHeadline(evt, [late, part("PRC-5", {})])).toBe(
    "1 of the 2 parts it waits on lands late. It could move from Dec 29 to Jan 1.",
  );
  expect(buildHeadline(evt, [])).toBe("No purchase order line holds this up.");
});

test("chaseText allows one email a day", () => {
  const now = new Date("2026-12-21T10:00:00Z");
  expect(chaseText({ lastChasedAt: "2026-12-21T08:00:00Z", unanswered: 2 }, now)).toEqual({
    text: "Emailed 2 times without an answer, last on Dec 21.",
    canChase: false,
  });
  expect(chaseText({ lastChasedAt: null, unanswered: 0 }, now).canChase).toBe(true);
});

test("scaleFor spans every date with room either side and ticks on Mondays", () => {
  const scale = scaleFor([part("PRC-4", {})], IsoDate.parse("2026-12-21"));
  expect([scale.start, scale.end]).toEqual(["2026-12-19", "2026-12-29"]);
  expect(scale.ticks).toEqual(["2026-12-21", "2026-12-28"]);
  expect(scale.at(IsoDate.parse("2026-12-24"))).toBe(50);
});

test("scaleFor keeps the axis labels to about six, so they never print over each other", () => {
  const today = IsoDate.parse("2026-12-21");
  const far = IsoDate.parse("2027-03-22");
  const scale = scaleFor([], today, [far]);
  expect(scale.ticks.length).toBeLessThanOrEqual(6);
  expect(scale.at(today)).toBeGreaterThan(0);
  expect(scale.at(far)).toBeLessThan(100);
});

test("a failed action shows our sentence, without Forge's prefix", () => {
  const forge = new Error(
    "There was an error invoking the function - PRC-17 was already chased in the last 24 hours.",
  );
  expect(failure(forge)).toBe("PRC-17 was already chased in the last 24 hours.");
  expect(failure("offline")).toBe("offline");
});
