import { describe, expect, test } from "vite-plus/test";
import {
  Change,
  ChaseState,
  IsoDate,
  LineSnapshot,
  NEW_CHASE,
  Supplier,
  afterChase,
  afterReply,
  autonomyFor,
  chaseDecision,
  dueLines,
  tooSoon,
} from "../../src/index.ts";

const now = new Date("2026-12-19T10:00:00Z");
const today = IsoDate.parse("2026-12-19");
const orderedOn = IsoDate.parse("2026-12-01");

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
    promised: "2026-12-29",
    predicted: null,
    status: "pending",
    ...overrides,
  });

const supplier = (autonomy: string, playbooks = {}) =>
  Supplier.parse({
    id: "sup_jadecrest",
    name: "Jadecrest",
    country: "CN",
    timezone: "Asia/Shanghai",
    language: "en",
    contacts: [{ name: "Mei", email: "mei@example.com", phone: null, role: "Sales" }],
    toneNotes: "",
    autonomy,
    playbooks,
    planOn: "promised",
    typicalReplyHours: 30,
  });

const state = (overrides: Record<string, unknown> = {}) =>
  ChaseState.parse({ ...NEW_CHASE, ...overrides });

const reasons = (lines: LineSnapshot[], checkBack = {}, lastHeardAt: string | null = null) =>
  dueLines(lines, state({ checkBack, lastHeardAt }), now).map((due) => due.reason);

describe("dueLines", () => {
  test("past dates and unconfirmed lines are due, confirmed future ones are not", () => {
    expect(reasons([line({ status: "confirmed", promised: "2026-12-18" })])).toEqual(["past_due"]);
    expect(reasons([line()])).toEqual(["unconfirmed"]);
    expect(reasons([line({ promised: null })])).toEqual(["unconfirmed"]);
    expect(reasons([line({ status: "confirmed" })])).toEqual([]);
  });

  test("a confirmed date five days out is checked, unless the supplier wrote in the last three", () => {
    const soon = line({ status: "confirmed", promised: "2026-12-24" });
    expect(reasons([soon])).toEqual(["due_soon"]);
    expect(reasons([line({ status: "confirmed", promised: "2026-12-25" })])).toEqual([]);
    expect(reasons([soon], {}, "2026-12-17T10:00:00Z")).toEqual([]);
    expect(reasons([soon], {}, "2026-12-16T09:00:00Z")).toEqual(["due_soon"]);
  });

  test("a line due today is not late yet", () => {
    expect(reasons([line({ status: "confirmed", promised: "2026-12-19" })])).toEqual(["due_soon"]);
  });

  test("received lines are never due", () => {
    expect(reasons([line({ status: "received", promised: "2026-12-01" })])).toEqual([]);
  });

  test("a check-back keeps the line quiet until its day", () => {
    const late = line({ promised: "2026-12-10" });
    expect(reasons([late], { "PRC-2": "2026-12-20" })).toEqual([]);
    expect(reasons([late], { "PRC-2": "2026-12-19" })).toEqual(["check_back"]);
  });
});

describe("chaseDecision", () => {
  const decide = (overrides: Partial<Parameters<typeof chaseDecision>[0]> = {}) =>
    chaseDecision({
      lines: [line()],
      state: state(),
      supplier: supplier("lead"),
      orderedOn,
      heldLines: new Set(),
      now,
      ...overrides,
    }).action;

  test("autonomy decides who is chased without a person", () => {
    expect(decide()).toBe("send");
    expect(decide({ supplier: supplier("assist") })).toBe("none");
    expect(decide({ supplier: null })).toBe("none");
    expect(decide({ supplier: supplier("off") })).toBe("none");
  });

  test("a playbook can be stricter or freer than the supplier", () => {
    const late = line({ key: "PRC-3", status: "confirmed", promised: "2026-12-10" });
    const result = chaseDecision({
      lines: [line(), late],
      state: state(),
      supplier: supplier("lead", { late: "assist" }),
      orderedOn,
      heldLines: new Set(),
      now,
    });
    expect(result.action).toBe("send");
    expect(result.due.map((due) => due.line.key)).toEqual(["PRC-2"]);
    expect(result.forBuyer.map((due) => due.line.key)).toEqual(["PRC-3"]);
    expect(decide({ supplier: supplier("assist", { confirm: "lead" }) })).toBe("send");
    expect(decide({ supplier: supplier("lead", { confirm: "off" }) })).toBe("none");
  });

  test("a line waiting on a buyer is not chased", () => {
    expect(decide({ heldLines: new Set(["PRC-2"]) })).toBe("none");
  });

  test("waits the supplier's usual reply time after a chase", () => {
    expect(decide({ state: state({ lastChasedAt: "2026-12-18T05:00:00Z" }) })).toBe("wait");
    expect(decide({ state: state({ lastChasedAt: "2026-12-18T03:00:00Z" }) })).toBe("send");
  });

  test("waits 48 hours when the supplier has no record", () => {
    const at = (lastChasedAt: string) => decide({ supplier: null, state: state({ lastChasedAt }) });
    expect(at("2026-12-17T11:00:00Z")).toBe("wait");
    expect(at("2026-12-17T09:00:00Z")).toBe("none");
  });

  test("a fresh order gets its reply time before the first chase", () => {
    expect(decide({ orderedOn: today })).toBe("wait");
  });

  test("a late line on a fresh order does not wait", () => {
    const late = line({ status: "confirmed", promised: "2026-12-18" });
    expect(decide({ orderedOn: today, lines: [late] })).toBe("send");
  });

  test("gives up after three unanswered chases, once the last had time to be answered", () => {
    const after = (lastChasedAt: string) =>
      decide({ state: state({ unanswered: 3, lastChasedAt }) });
    expect(after("2026-12-19T05:00:00Z")).toBe("wait");
    expect(after("2026-12-17T05:00:00Z")).toBe("give_up");
  });
});

test("a PO is chased at most once in 24 hours", () => {
  expect(tooSoon(NEW_CHASE, now)).toBe(false);
  expect(tooSoon(state({ lastChasedAt: "2026-12-18T10:00:01Z" }), now)).toBe(true);
  expect(tooSoon(state({ lastChasedAt: "2026-12-18T10:00:00Z" }), now)).toBe(false);
});

test("a chase counts as unanswered and uses up the check-backs it covers", () => {
  const before = state({
    unanswered: 1,
    checkBack: { "PRC-2": "2026-12-19", "PRC-3": "2026-12-25" },
  });
  expect(afterChase(before, ["PRC-2"], now)).toEqual({
    lastChasedAt: "2026-12-19T10:00:00.000Z",
    unanswered: 2,
    lastHeardAt: null,
    checkBack: { "PRC-3": "2026-12-25" },
  });
});

test("a reply resets the count, keeps new check-backs and drops ones a new date replaces", () => {
  const change = (lineKey: string, kind: string, value: unknown) =>
    Change.parse({ lineKey, kind, value, evidence: "quote", confidence: 0.9 });
  const before = state({
    lastChasedAt: "2026-12-18T10:00:00Z",
    unanswered: 3,
    checkBack: { "PRC-2": "2026-12-20", "PRC-4": "2026-12-22" },
  });
  const after = afterReply(
    before,
    [change("PRC-2", "ship_date", "2026-12-30"), change("PRC-3", "check_back", "2026-12-24")],
    now,
  );
  expect(after).toEqual({
    lastChasedAt: "2026-12-18T10:00:00Z",
    unanswered: 0,
    lastHeardAt: "2026-12-19T10:00:00.000Z",
    checkBack: { "PRC-3": "2026-12-24", "PRC-4": "2026-12-22" },
  });
});

test("asking for less or sooner needs a buyer unless that playbook is set to lead", () => {
  expect(autonomyFor(supplier("lead"), "late")).toBe("lead");
  expect(autonomyFor(supplier("lead"), "expedite")).toBe("assist");
  expect(autonomyFor(supplier("lead"), "push_out")).toBe("assist");
  expect(autonomyFor(supplier("lead", { push_out: "lead" }), "push_out")).toBe("lead");
  expect(autonomyFor(supplier("off"), "expedite")).toBe("off");
  expect(autonomyFor(null, "late")).toBe("assist");
});

test("chase state saved before lastHeardAt existed still loads", () => {
  expect(ChaseState.parse({ lastChasedAt: null, unanswered: 0, checkBack: {} })).toEqual(NEW_CHASE);
});

describe("a wrong or short delivery", () => {
  const disputed = line({
    status: "disputed",
    promised: "2026-12-10",
    dispute: { usable: 48, problem: "12 cracked housings", on: "2026-12-18" },
  });

  test("is chased for the rest, not as a late line", () => {
    expect(dueLines([disputed], NEW_CHASE, now)).toMatchObject([{ reason: "disputed" }]);
  });

  test("follows its own playbook", () => {
    const decide = (playbooks: object) =>
      chaseDecision({
        lines: [disputed],
        state: NEW_CHASE,
        supplier: supplier("lead", playbooks),
        orderedOn,
        heldLines: new Set(),
        now,
      });
    expect(decide({}).action).toBe("send");
    expect(decide({ resolve: "assist" }).forBuyer).toHaveLength(1);
  });

  test("waits when the supplier asked to be left alone", () => {
    const state = { ...NEW_CHASE, checkBack: { [disputed.key]: IsoDate.parse("2026-12-24") } };
    expect(dueLines([disputed], state, now)).toEqual([]);
  });
});
