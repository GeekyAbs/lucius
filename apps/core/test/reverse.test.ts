import { describe, expect, test } from "vite-plus/test";
import { IsoDate, IsoDateTime, IssueKey, NEW_CHASE, Supplier } from "@lucius/domain";
import { planMoved, type ReverseDeps } from "../src/chase/reverse.ts";
import type { JiraIssue } from "../src/jira/client.ts";
import { adfText } from "./fake-plan.ts";
import { fakeSurvey, line } from "./fake-watch.ts";

const supplier = (playbooks = {}) =>
  Supplier.parse({
    id: "sup_jadecrest",
    name: "Jadecrest",
    country: "CN",
    timezone: "Asia/Shanghai",
    language: "en",
    contacts: [{ name: "Mei", email: "mei@example.com", phone: null, role: "Sales" }],
    toneNotes: "",
    autonomy: "lead",
    playbooks,
    planOn: "promised",
    typicalReplyHours: 20,
  });
const link = (from: string, to: string) => ({
  id: `${from}-${to}`,
  type: { name: "Blocks" },
  from,
  to,
});

/** PRC-2 blocks K2-1, which blocks the EVT gate K2-3. */
function setup(options: {
  due: Record<string, string>;
  promised?: string;
  playbooks?: object;
  status?: string;
}) {
  const links = [link("PRC-2", "K2-1"), link("K2-1", "K2-3")];
  const issue = (key: string): JiraIssue => ({
    id: key,
    key,
    fields: {
      duedate: options.due[key] ?? null,
      ...(key === "PRC-2" ? { parent: { key: "PRC-1" } } : {}),
      issuelinks: links.flatMap((l) => [
        ...(l.from === key ? [{ id: l.id, type: l.type, outwardIssue: { key: l.to } }] : []),
        ...(l.to === key ? [{ id: l.id, type: l.type, inwardIssue: { key: l.from } }] : []),
      ]),
    },
  });
  const promised = options.promised ?? "2026-12-24";
  const { deps: survey, world } = fakeSurvey(
    { "PRC-1": [line("PRC-1", "PRC-2", { promised, status: options.status ?? "confirmed" })] },
    { supplier: supplier(options.playbooks) },
  );
  const deps: ReverseDeps = { ...survey, fetchIssues: async (keys) => keys.map(issue) };
  const move = (key: string, from: string, to: string, id = "1") =>
    planMoved(deps, {
      key: IssueKey.parse(key),
      from: IsoDate.parse(from),
      to: IsoDate.parse(to),
      changelogId: id,
    });
  return { deps, world, move };
}

describe("planMoved", () => {
  test("a gate pulled in front of the part drafts a request for the buyer, and emails nobody", async () => {
    const { world, move } = setup({ due: { "K2-1": "2026-12-26", "K2-3": "2026-12-21" } });
    await move("K2-3", "2026-12-28", "2026-12-21");
    expect(world.asks.get("PRC-2")).toMatchObject({
      playbook: "expedite",
      askFor: "2026-12-21",
      status: "open",
      because: { key: "K2-3", from: "2026-12-28", to: "2026-12-21" },
    });
    expect(world.comments).toHaveLength(1);
    expect(world.comments[0]).toMatchObject({ key: "PRC-1", isPublic: false });
    const note = adfText(world.comments[0]!.body);
    expect(note).toContain("@buyer K2-3 moved from 2026-12-28 to 2026-12-21");
    expect(note).toContain("needed by 2026-12-21, but Jadecrest promised 2026-12-24");
  });

  test("a supplier on lead for expediting is asked straight away, with the split question", async () => {
    const { world, move } = setup({
      due: { "K2-1": "2026-12-26", "K2-3": "2026-12-21" },
      playbooks: { expedite: "lead" },
    });
    await move("K2-3", "2026-12-28", "2026-12-21");
    expect(world.comments[0]?.isPublic).toBe(true);
    const text = adfText(world.comments[0]!.body);
    expect(text).toContain("Can you ship by 2026-12-21 instead");
    expect(text).toContain("how many could ship by then");
    expect(world.asks.get("PRC-2")?.status).toBe("sent");
    // The page must not offer "the date still holds": the email names two dates.
    expect([...world.links.values()]).toMatchObject([{ lineKey: "PRC-2", promised: null }]);
  });

  test("a push-out is offered only when the first thing that needs the part moves", async () => {
    const later = setup({ due: { "K2-1": "2026-12-26", "K2-3": "2027-01-10" } });
    await later.move("K2-3", "2026-12-28", "2027-01-10");
    expect(later.world.asks.size).toBe(0);

    const first = setup({ due: { "K2-1": "2027-01-02", "K2-3": "2027-01-10" } });
    await first.move("K2-1", "2026-12-26", "2027-01-02");
    expect(first.world.asks.get("PRC-2")).toMatchObject({
      playbook: "push_out",
      askFor: "2026-12-31",
    });
  });

  test("moving the gate back withdraws a request nobody has sent", async () => {
    const due = { "K2-1": "2026-12-26", "K2-3": "2026-12-21" };
    const { world, move } = setup({ due });
    await move("K2-3", "2026-12-28", "2026-12-21", "1");
    due["K2-3"] = "2026-12-28";
    await move("K2-3", "2026-12-21", "2026-12-28", "2");
    expect(world.asks.get("PRC-2")?.status).toBe("dismissed");
    expect(world.comments).toHaveLength(1);
  });

  test("two moves in a row offer both, not just the last", async () => {
    const due = { "K2-1": "2027-01-02", "K2-3": "2027-01-10" };
    const { world, move } = setup({ due });
    await move("K2-1", "2026-12-26", "2027-01-02", "1");
    due["K2-1"] = "2027-01-03";
    await move("K2-1", "2027-01-02", "2027-01-03", "2");
    expect(world.asks.get("PRC-2")?.askFor).toBe("2027-01-01");
  });

  test("moving the gate back after the buyer said no stays quiet too", async () => {
    const due = { "K2-1": "2026-12-26", "K2-3": "2026-12-21" };
    const { world, move } = setup({ due });
    await move("K2-3", "2026-12-28", "2026-12-21", "1");
    world.asks.set("PRC-2", { ...world.asks.get("PRC-2")!, status: "dismissed" });
    due["K2-3"] = "2026-12-28";
    await move("K2-3", "2026-12-21", "2026-12-28", "2");
    expect(world.comments).toHaveLength(1);
    expect(world.asks.get("PRC-2")?.playbook).toBe("expedite");
  });

  test("a part that already arrived is left alone", async () => {
    const due = { "K2-1": "2026-12-26", "K2-3": "2026-12-21" };
    const { world, move } = setup({ due, status: "received" });
    await move("K2-3", "2026-12-28", "2026-12-21");
    expect(world.asks.size).toBe(0);
    expect(world.comments).toEqual([]);
  });

  test("a supplier already chased today is left to the buyer, even on lead", async () => {
    const { world, move } = setup({
      due: { "K2-1": "2026-12-26", "K2-3": "2026-12-21" },
      playbooks: { expedite: "lead" },
    });
    world.states.set("PRC-1", {
      ...NEW_CHASE,
      lastChasedAt: IsoDateTime.parse("2026-12-19T09:00:00Z"),
    });
    await move("K2-3", "2026-12-28", "2026-12-21");
    expect(world.asks.get("PRC-2")?.status).toBe("open");
    expect(world.comments).toMatchObject([{ isPublic: false }]);
  });

  test("the same Jira event twice asks once, and off asks never", async () => {
    const due = { "K2-1": "2026-12-26", "K2-3": "2026-12-21" };
    const twice = setup({ due });
    await twice.move("K2-3", "2026-12-28", "2026-12-21");
    await twice.move("K2-3", "2026-12-28", "2026-12-21");
    expect(twice.world.comments).toHaveLength(1);

    const off = setup({ due, playbooks: { expedite: "off" } });
    await off.move("K2-3", "2026-12-28", "2026-12-21");
    expect(off.world.comments).toEqual([]);
    expect(off.world.asks.size).toBe(0);
  });
});
