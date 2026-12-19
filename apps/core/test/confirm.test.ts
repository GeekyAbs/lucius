import { describe, expect, test, vi } from "vite-plus/test";
import { ConfirmLink, LineSnapshot, NEW_CHASE, PoProperty } from "@lucius/domain";
import { answerLink } from "../src/chase/confirm.ts";
import type { JiraIssue } from "../src/jira/client.ts";
import { fakeChase } from "./fake-chase.ts";
import { adfText, fakePlan } from "./fake-plan.ts";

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
const po = PoProperty.parse({
  poNumber: "PO-1042",
  supplierId: "sup_jadecrest",
  currency: "USD",
  orderedOn: "2026-12-01",
});
const issues: JiraIssue[] = [
  {
    id: "2",
    key: "PRC-2",
    fields: { issuelinks: [{ id: "1", type: { name: "Blocks" }, outwardIssue: { key: "K2-1" } }] },
  },
  { id: "3", key: "K2-1", fields: { summary: "Motor bring-up", duedate: "2027-01-05" } },
];

function setup(now = line(), emailed = "2026-12-22") {
  const { deps: chase, world } = fakeChase();
  const plan = fakePlan(issues);
  world.links.set(
    "abc",
    ConfirmLink.parse({
      poKey: "PRC-1",
      lineKey: "PRC-2",
      promised: emailed,
      expiresAt: "2027-01-02T10:00:00Z",
    }),
  );
  world.states.set("PRC-1", { ...NEW_CHASE, unanswered: 2 });
  const deps = { chase, plan: plan.deps, loadPo: async () => ({ po, lines: [now] }) };
  const open = (token = "abc") => answerLink(deps, { method: "GET", token, body: "" });
  const press = (body: string, token = "abc") => answerLink(deps, { method: "POST", token, body });
  return { deps, world, writes: plan.writes, open, press };
}

describe("answerLink", () => {
  test("opening the link shows the form and changes nothing", async () => {
    const { open, writes, world } = setup();
    expect(await open()).toBe("form");
    expect(writes.lines).toEqual([]);
    expect(world.claims.size).toBe(0);
  });

  test("the button confirms the line and ends the silence", async () => {
    const { press, writes, world } = setup();
    expect(await press("answer=holds")).toBe("recorded");
    expect(writes.lines).toMatchObject([{ key: "PRC-2", status: "confirmed", qtyConfirmed: 60 }]);
    expect(adfText(writes.comments[0]!.body)).toContain("link in the chase email");
    expect(world.states.get("PRC-1")?.unanswered).toBe(0);
  });

  test("a new date moves the blocked work, and no quote is put in the supplier's mouth", async () => {
    const { press, writes } = setup();
    expect(await press("answer=date&date=2026-12-29")).toBe("recorded");
    expect(Object.fromEntries(writes.due)).toEqual({
      "PRC-2": "2026-12-29",
      "K2-1": "2027-01-12",
    });
    const note = writes.comments.find(({ key }) => key === "K2-1");
    expect(adfText(note!.body)).toContain("now ships 2026-12-29, not 2026-12-22");
    expect(adfText(note!.body)).not.toContain("wrote");
  });

  test("a late line only takes a new date", async () => {
    const { open, press, writes } = setup(line({ promised: "2026-12-10" }), "2026-12-10");
    expect(await open()).toBe("form-date");
    expect(await press("answer=holds")).toBe("form-date");
    expect(writes.lines).toEqual([]);
  });

  test("an old email cannot confirm a date that has changed since", async () => {
    const { open, press, writes } = setup(line({ promised: "2026-12-30" }));
    expect(await open()).toBe("form-date");
    expect(await press("answer=holds")).toBe("form-date");
    expect(writes.lines).toEqual([]);
  });

  test("a second press records nothing more", async () => {
    const { press, writes } = setup();
    expect(await Promise.all([press("answer=holds"), press("answer=holds")])).toEqual([
      "recorded",
      "answered",
    ]);
    expect(writes.lines).toHaveLength(1);
  });

  test("a date in the past or no date asks again and keeps the link usable", async () => {
    const { press } = setup();
    expect(await press("answer=date&date=2026-12-01")).toBe("bad-date");
    expect(await press("answer=date&date=soon")).toBe("bad-date");
    expect(await press("answer=date&date=2026-12-29")).toBe("recorded");
  });

  test("unknown, missing and expired links, and received lines, are rejected", async () => {
    const { open, press, world } = setup();
    expect(await open("nope")).toBe("rejected");
    expect(await open("")).toBe("rejected");
    expect(await press("answer=maybe")).toBe("rejected");
    world.now = new Date("2027-01-02T10:00:00Z");
    expect(await press("answer=holds")).toBe("rejected");
    expect(await setup(line({ status: "received" })).open()).toBe("rejected");
  });

  test("a failed write frees the link for another try", async () => {
    const { deps, press } = setup();
    const save = vi.spyOn(deps.plan, "saveLine").mockRejectedValueOnce(new Error("Jira 500"));
    await expect(press("answer=holds")).rejects.toThrow("Jira 500");
    expect(await press("answer=holds")).toBe("recorded");
    expect(save).toHaveBeenCalledTimes(2);
  });
});
