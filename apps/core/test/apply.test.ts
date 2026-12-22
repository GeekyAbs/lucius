import { describe, expect, test, vi } from "vite-plus/test";
import {
  Change,
  IsoDate,
  IssueKey,
  LineSnapshot,
  PoProperty,
  type CheckedReply,
} from "@lucius/domain";
import { kestrelWorld } from "@lucius/domain/fixtures";
import type { JiraIssue } from "../src/jira/client.ts";
import { applyReply, applyToLines } from "../src/plan/apply.ts";
import { adfText, fakePlan } from "./fake-plan.ts";

const issue = (key: string, fields: Partial<JiraIssue["fields"]> = {}): JiraIssue => ({
  id: `id-${key}`,
  key,
  fields: { summary: key, ...fields },
});
const blocks = (...keys: string[]) =>
  keys.map((key) => ({ id: `l-${key}`, type: { name: "Blocks" }, outwardIssue: { key } }));

const po = PoProperty.parse({
  poNumber: "PO-1042",
  supplierId: "sup_jadecrest",
  currency: "USD",
  orderedOn: "2026-12-01",
});
const line = LineSnapshot.parse({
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
});
const target = { poKey: IssueKey.parse("PRC-1"), po, lines: [line] };

const jira = [
  issue("PRC-2", { issuelinks: blocks("K2-7") }),
  issue("K2-7", {
    duedate: "2027-01-05",
    assignee: { accountId: "acc-build" },
    issuelinks: blocks("K2-20"),
  }),
  issue("K2-20", {
    duedate: "2027-01-12",
    issuetype: { name: "Milestone" },
    assignee: { accountId: "acc-pm" },
  }),
];

const change = (kind: string, value: unknown, evidence: string, confidence = 0.9) =>
  Change.parse({ lineKey: "PRC-2", kind, value, evidence, confidence });
const reply = (changes: Change[], unclear: string[] = []): CheckedReply => ({
  result: { changes, unclear: unclear.map((question) => ({ question, evidence: null })) },
  dropped: [],
});

describe("applyReply", () => {
  test("a date that names no line waits on a card and moves nothing", async () => {
    const { deps, writes } = fakePlan(jira);
    const date = Change.parse({
      ...change("ship_date", "2027-01-02", "we'll ship on 2 January"),
      orLines: ["PRC-3"],
    });
    await applyReply(deps, target, "10001", reply([date]));
    expect(writes.lines).toEqual([]);
    expect(writes.cards).toMatchObject([
      { status: "open", change: date, reasons: ["the supplier did not say which line"] },
    ]);
    expect(adfText(writes.comments.at(-1)!.body)).toContain("ship date on PRC-2 or PRC-3");
  });

  test("a lead time is noted on the order and moves nothing", async () => {
    const { deps, writes } = fakePlan(jira);
    await applyReply(deps, target, "10001", reply([change("lead_time", 42, "6 weeks")]));
    expect(writes.lines).toEqual([]);
    expect(writes.due.size).toBe(0);
    expect(writes.comments.at(-1)).toMatchObject({ key: "PRC-1", internal: true });
    expect(adfText(writes.comments.at(-1)!.body)).toContain(
      "Lead time for PRC-2: 42 days from order to shipment.",
    );
  });

  test("a slipped ship date re-dates the line, the task and the milestone, and tells each owner", async () => {
    const { deps, writes } = fakePlan(jira);
    const late = change("ship_date", "2026-12-29", "we can only ship on Dec 29");

    const summary = await applyReply(deps, target, "10001", reply([late]));

    expect(writes.lines).toMatchObject([{ key: "PRC-2", status: "delayed" }]);
    expect(Object.fromEntries(writes.due)).toEqual({
      "PRC-2": "2026-12-29",
      "K2-7": "2027-01-12",
      "K2-20": "2027-01-19",
    });
    const [task, milestone, note] = writes.comments;
    expect(task?.key).toBe("K2-7");
    expect(task?.internal).toBeUndefined();
    expect(adfText(task!.body)).toContain(
      "@acc-build Lucius moved this from 2027-01-05 to 2027-01-12",
    );
    expect(adfText(task!.body)).toContain('Jadecrest wrote: "we can only ship on Dec 29"');
    expect(adfText(milestone!.body)).toContain("@acc-pm Lucius moved this");
    expect(adfText(milestone!.body)).toContain("Blocked by K2-7, which waits on PRC-2");
    expect(note).toMatchObject({ key: "PRC-1", internal: true });
    expect(adfText(note!.body)).toContain(
      "PRC-2 is now delayed, 2026-12-22 to 2026-12-29, moving 2 items",
    );
    expect(summary.cards).toEqual([]);
    expect(summary.moved).toEqual(["K2-7", "K2-20"]);
  });

  test("a failed owner note is logged, the date still counts as moved", async () => {
    const { deps, writes } = fakePlan(jira);
    deps.comment = async (key) => {
      if (key === "K2-7") throw new Error("Jira 500");
    };
    const summary = await applyReply(
      deps,
      target,
      "10006",
      reply([change("ship_date", "2026-12-29", "Dec 29")]),
    );
    expect(summary).toMatchObject({ moved: ["K2-7", "K2-20"], failed: [] });
    expect(writes.due.get("K2-7")).toBe("2027-01-12");
  });

  test("price changes and unsure reads become review cards, not edits", async () => {
    const { deps, writes } = fakePlan(jira);
    const price = change("price", { amountMinor: 13000, currency: "USD" }, "new price 130");
    const unsure = change("quantity", 40, "maybe forty", 0.4);

    await applyReply(deps, target, "10002", reply([price, unsure], ["Which week in January?"]));

    expect(writes.lines).toEqual([]);
    expect(writes.due.size).toBe(0);
    expect(writes.cards.map((card) => [card.id, card.status, card.commentId])).toEqual([
      ["PRC-1:10002:1", "open", "10002"],
      ["PRC-1:10002:2", "open", "10002"],
    ]);
    const note = adfText(writes.comments[0]!.body);
    expect(note).toContain("Review card PRC-1:10002:1: price on PRC-2, price changes need a buyer");
    expect(note).toContain("Unclear: Which week in January?");
  });

  test("an earlier date or a confirmation moves only the line", async () => {
    const { deps, writes } = fakePlan(jira);
    const early = change("ship_date", "2026-12-20", "ready on the 20th");

    await applyReply(
      deps,
      target,
      "10003",
      reply([early, change("confirmation", null, "confirmed")]),
    );

    expect(writes.lines).toMatchObject([{ status: "confirmed", qtyConfirmed: 60 }]);
    expect(Object.fromEntries(writes.due)).toEqual({ "PRC-2": "2026-12-20" });
    expect(writes.comments.map((c) => c.key)).toEqual(["PRC-1"]);
  });

  test("a reply with nothing in it writes nothing", async () => {
    const { deps, writes } = fakePlan(jira);
    await applyReply(deps, target, "10004", reply([]));
    expect(writes).toMatchObject({ lines: [], cards: [], comments: [] });
  });

  test("an item Lucius cannot edit is reported, the rest still move", async () => {
    const { deps, writes } = fakePlan(jira);
    const plan = { ...deps };
    deps.setDue = async (key, due) => {
      if (key === "K2-7") throw new Error("Jira 403");
      await plan.setDue(key, due);
    };

    const summary = await applyReply(
      deps,
      target,
      "10005",
      reply([change("ship_date", "2026-12-29", "Dec 29")]),
    );

    expect([...writes.due.keys()]).toEqual(["PRC-2", "K2-20"]);
    expect(summary.moved).toEqual(["K2-20"]);
    expect(adfText(writes.comments.at(-1)!.body)).toContain("Could not re-date: K2-7.");
  });
});

test("each moved line keeps the supplier's words for the panel", async () => {
  const { deps, writes } = fakePlan(jira);
  await applyReply(deps, target, "1", reply([change("ship_date", "2026-12-29", "Dec 29")]), "call");
  expect(writes.lines[0]!.said).toEqual({ quote: "Dec 29", channel: "call", on: "2026-12-19" });
});

describe("a supplier call", () => {
  test("is quoted as speech, not as writing", async () => {
    const { deps, writes } = fakePlan(jira);
    const late = change("ship_date", "2026-12-29", "we can only ship on Dec 29");
    const price = change("price", { amountMinor: 13000, currency: "USD" }, "it is 130 now");
    await applyReply(deps, target, "1", reply([late, price]), "call");
    const text = writes.comments.map(({ body }) => adfText(body)).join("\n");
    expect(text).toContain('Jadecrest said: "we can only ship on Dec 29"');
    expect(text).toContain("Lucius read the supplier's call.");
    expect(text).toContain('Supplier said: "it is 130 now"');
    expect(text).not.toContain("wrote");
  });
});

describe("predicted dates", () => {
  const today = IsoDate.parse("2026-12-19");
  const past = kestrelWorld(today).history.filter((e) => e.supplierId === "sup_jadecrest");
  const slip = reply([change("ship_date", "2026-12-29", "ship on December 29")]);

  test("a new promise gets this supplier's usual 4 days on top, and joins the history", async () => {
    const { deps, writes } = fakePlan(jira, undefined, past);
    await applyReply(deps, target, "10001", slip);
    expect(writes.lines[0]).toMatchObject({ promised: "2026-12-29", predicted: "2027-01-02" });
    expect(adfText(writes.comments.at(-1)!.body)).toContain("more likely 2027-01-02");
    expect(writes.history.slice(past.length)).toMatchObject([
      { kind: "promise", poNumber: "PO-1042", lineNo: 1, promised: "2026-12-22" },
      { kind: "promise", poNumber: "PO-1042", lineNo: 1, promised: "2026-12-29" },
    ]);
  });

  test("without a track record the prediction stays empty", async () => {
    const { deps, writes } = fakePlan(jira);
    await applyReply(deps, target, "10001", slip);
    expect(writes.lines[0]?.predicted).toBeNull();
  });

  test("a history that cannot be read does not block the reply", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps, writes } = fakePlan(jira, undefined, past);
    deps.getHistory = async () => {
      throw new Error("storage down");
    };
    await applyReply(deps, target, "10001", slip);
    expect(writes.due.get("K2-7")).toBe("2027-01-12");
    expect(writes.lines[0]?.predicted).toBeNull();
    log.mockRestore();
  });

  test("the note credits past deliveries only when there are some", async () => {
    const overdue = { ...target, lines: [LineSnapshot.parse({ ...line, promised: "2026-12-10" })] };
    const { deps, writes } = fakePlan(jira);
    await applyReply(deps, overdue, "10001", reply([change("quantity", 40, "40 of 60")]));
    expect(writes.lines[0]?.predicted).toBe("2026-12-19");
    expect(adfText(writes.comments.at(-1)!.body)).not.toContain("past deliveries");
  });

  test("an accepted price keeps the likely date when there is no history to work it out", async () => {
    const known = { ...target, lines: [LineSnapshot.parse({ ...line, predicted: "2026-12-30" })] };
    const { deps, writes } = fakePlan(jira);
    await applyToLines(deps, known, [change("price", { amountMinor: 900, currency: "USD" }, "9")]);
    expect(writes.lines[0]?.predicted).toBe("2026-12-30");
  });

  test("a history that cannot be saved does not undo the plan", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps, writes } = fakePlan(jira, undefined, past);
    deps.updateHistory = async () => {
      throw new Error("storage down");
    };
    await applyReply(deps, target, "10001", slip);
    expect(writes.due.get("K2-7")).toBe("2027-01-12");
    log.mockRestore();
  });
});

describe("a push-out we offered", () => {
  const take = async (shipDate: string, offered = true) => {
    const fake = fakePlan(jira);
    fake.writes.pushOuts.set("PRC-2", { until: IsoDate.parse("2026-12-29"), offered });
    await applyReply(fake.deps, target, "1", reply([change("ship_date", shipDate, "ok")]));
    return fake.writes;
  };

  test("does not move the build again when the supplier takes it", async () => {
    const writes = await take("2026-12-29");
    expect(Object.fromEntries(writes.due)).toEqual({ "PRC-2": "2026-12-29" });
    expect(writes.lines[0]?.status).toBe("confirmed");
  });

  test("one nobody sent spares the build too, but stays the supplier's own delay", async () => {
    const promises = (writes: Awaited<ReturnType<typeof take>>) =>
      writes.history.flatMap((e) => (e.kind === "promise" ? [e.promised] : []));
    const unsent = await take("2026-12-29", false);
    expect([...unsent.due.keys()]).toEqual(["PRC-2"]);
    expect(promises(unsent)).toEqual(["2026-12-22", "2026-12-29"]);
    expect(promises(await take("2026-12-29"))).toEqual(["2026-12-29"]);
  });

  test("a better date that is still past the offer keeps the supplier's record", async () => {
    const fake = fakePlan(jira);
    fake.writes.pushOuts.set("PRC-2", { until: IsoDate.parse("2026-12-29"), offered: true });
    const late = { ...target, lines: [LineSnapshot.parse({ ...line, promised: "2026-12-31" })] };
    await applyReply(fake.deps, late, "1", reply([change("ship_date", "2026-12-30", "ok")]));
    expect(fake.writes.history).toMatchObject([
      { promised: "2026-12-31" },
      { promised: "2026-12-30" },
    ]);
  });

  test("moves it only by the days beyond what we offered", async () => {
    const writes = await take("2026-12-31");
    expect(writes.due.get("K2-7")).toBe("2027-01-07");
    expect(writes.lines[0]?.status).toBe("delayed");
    const note = writes.comments.find(({ key }) => key === "K2-7")!;
    expect(adfText(note.body)).toContain("now ships 2026-12-31, not 2026-12-22");
  });
});

describe("two late parts for one task", () => {
  const second = LineSnapshot.parse({ ...line, key: "PRC-3", lineNo: 2, partNumber: "MC-210" });
  const both = { ...target, lines: [line, second] };
  const world = () =>
    fakePlan([...jira, issue("PRC-3", { issuelinks: blocks("K2-7") })], "2026-12-19T10:00:00.000Z");
  const ships = (lineKey: string, value: string) =>
    Change.parse({
      lineKey,
      kind: "ship_date",
      value,
      evidence: "everything ships late",
      confidence: 0.9,
    });

  test("the same delay moves it once, not twice", async () => {
    const { deps, writes } = world();
    await applyReply(
      deps,
      both,
      "1",
      reply([ships("PRC-2", "2026-12-29"), ships("PRC-3", "2026-12-29")]),
    );
    expect(writes.due.get("K2-7")).toBe("2027-01-12");
    expect(writes.due.get("K2-20")).toBe("2027-01-19");
    expect(writes.comments.filter(({ key }) => key === "K2-7")).toHaveLength(1);
    const note = writes.comments.filter(({ key }) => key === "PRC-1").at(-1);
    expect(adfText(note!.body)).toContain(
      "PRC-3 is now delayed, 2026-12-22 to 2026-12-29, with no dated work left to move",
    );
  });

  test("a longer delay told later only adds the difference", async () => {
    const { deps, writes } = world();
    await applyReply(deps, both, "1", reply([ships("PRC-2", "2026-12-29")]));
    await applyReply(deps, both, "2", reply([ships("PRC-3", "2027-01-01")]));
    expect(writes.due.get("K2-7")).toBe("2027-01-15");
    const last = writes.comments.filter(({ key }) => key === "K2-7").at(-1);
    expect(adfText(last!.body)).toContain("from 2027-01-12 to 2027-01-15 (+3 days)");
  });

  test("a task whose record cannot be saved stays put and is reported", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { deps, writes } = world();
    deps.saveDelay = async (key) => {
      if (key === "K2-7") throw new Error("kvs is down");
    };
    const summary = await applyReply(deps, both, "1", reply([ships("PRC-2", "2026-12-29")]));
    expect(writes.due.has("K2-7")).toBe(false);
    expect(summary).toMatchObject({ moved: ["K2-20"], failed: ["K2-7"] });
  });

  test("a task somebody re-planned moves from their date", async () => {
    const { deps, writes } = world();
    await applyReply(deps, both, "1", reply([ships("PRC-2", "2026-12-29")]));
    await deps.setDue("K2-7", IsoDate.parse("2027-02-01"));
    await applyReply(deps, both, "2", reply([ships("PRC-3", "2026-12-25")]));
    expect(writes.due.get("K2-7")).toBe("2027-02-04");
  });
});

describe("the release behind the work", () => {
  const version = (over: Record<string, unknown> = {}) => ({
    id: "10001",
    name: "1.0",
    releaseDate: "2027-01-14",
    released: false,
    ...over,
  });
  const withRelease = (over = {}) =>
    jira.map((entry) =>
      entry.key === "K2-20"
        ? { ...entry, fields: { ...entry.fields, fixVersions: [version(over)] } }
        : entry,
    );
  const slip = (date = "2026-12-29") => reply([change("ship_date", date, "later")]);

  test("moves when the work lands after it, and the buyer reads both dates", async () => {
    const { deps, writes } = fakePlan(withRelease());
    await applyReply(deps, target, "1", slip());
    expect(Object.fromEntries(writes.releases)).toEqual({ "10001": "2027-01-19" });
    expect(adfText(writes.comments.at(-1)!.body)).toContain(
      "Release 1.0 moved from 2027-01-14 to 2027-01-19.",
    );
  });

  test("stays when the work still fits, or it is already out", async () => {
    const already = [{ releaseDate: "2027-01-31" }, { released: true }, { archived: true }];
    for (const over of already) {
      const { deps, writes } = fakePlan(withRelease(over));
      await applyReply(deps, target, "1", slip());
      expect(writes.releases.size).toBe(0);
    }
  });

  test("a second late line does not pull it back from where the first one put it", async () => {
    const other = LineSnapshot.parse({ ...line, key: "PRC-3", lineNo: 2 });
    const issues = [...withRelease(), issue("PRC-3", { issuelinks: blocks("K2-30") })];
    issues.push(
      issue("K2-30", { duedate: "2027-01-10", fixVersions: [version()] } as JiraIssue["fields"]),
    );
    const { deps, writes } = fakePlan(issues);
    const second = Change.parse({ ...slip().result.changes[0]!, lineKey: "PRC-3" });
    const both = reply([slip("2026-12-29").result.changes[0]!, second]);
    await applyReply(deps, { ...target, lines: [line, other] }, "1", both);
    expect(writes.releases.get("10001")).toBe("2027-01-19");

    const refused = fakePlan(issues);
    const asked: string[] = [];
    refused.deps.setReleaseDate = async (_, date) => {
      asked.push(date);
      throw new Error("Jira 500");
    };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await applyReply(refused.deps, { ...target, lines: [line, other] }, "1", both);
    expect(asked).toEqual(["2027-01-19"]);
    log.mockRestore();
  });

  test("a later line that fails does not leave the release behind", async () => {
    const { deps, writes } = fakePlan(withRelease());
    const plan = { ...deps };
    deps.saveLine = async (saved) => {
      if (saved.key === "PRC-3") throw new Error("Jira 500");
      await plan.saveLine(saved);
    };
    const other = LineSnapshot.parse({ ...line, key: "PRC-3", lineNo: 2 });
    const second = Change.parse({ ...slip().result.changes[0]!, lineKey: "PRC-3" });
    const both = reply([slip().result.changes[0]!, second]);
    await expect(
      applyReply(deps, { ...target, lines: [line, other] }, "1", both),
    ).rejects.toThrow();
    expect(writes.releases.get("10001")).toBe("2027-01-19");
  });

  test("work Lucius could not re-date does not move the release", async () => {
    const { deps, writes } = fakePlan(withRelease());
    const plan = { ...deps };
    deps.setDue = async (key, due) => {
      if (key === "K2-20") throw new Error("Jira 403");
      await plan.setDue(key, due);
    };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await applyReply(deps, target, "1", slip());
    expect(writes.releases.size).toBe(0);
    log.mockRestore();
  });

  test("a release Jira refuses to move is named for the buyer", async () => {
    const { deps, writes } = fakePlan(withRelease());
    deps.setReleaseDate = async () => {
      throw new Error("Jira 403");
    };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await applyReply(deps, target, "1", slip());
    expect(adfText(writes.comments.at(-1)!.body)).toContain(
      "Could not re-date: release 1.0 (version 10001).",
    );
    log.mockRestore();
  });
});

describe("a supplier the plan trusts only past their promise", () => {
  const past = kestrelWorld(IsoDate.parse("2026-12-19")).history.filter(
    (event) => event.supplierId === "sup_jadecrest",
  );
  const careful = () => {
    const fake = fakePlan(jira, undefined, past);
    const jadecrest = kestrelWorld(IsoDate.parse("2026-12-19")).suppliers[0]!;
    fake.deps.getSupplier = async () => ({ ...jadecrest, planOn: "predicted" });
    return fake;
  };
  const slip = (date: string) => reply([change("ship_date", date, "later")]);

  test("moves the work by the slip plus their usual 4 days, and says so", async () => {
    const { deps, writes } = careful();
    await applyReply(deps, target, "1", slip("2026-12-29"));
    expect(writes.due.get("PRC-2")).toBe("2026-12-29");
    expect(writes.due.get("K2-7")).toBe("2027-01-16");
    expect(adfText(writes.comments[0]!.body)).toContain("The plan adds 4 days, their usual delay");
  });

  test("counts the usual delay once, however often they slip", async () => {
    const { deps, writes } = careful();
    await applyReply(deps, target, "1", slip("2026-12-29"));
    const lines = [writes.lines.at(-1)!];
    await applyReply(deps, { ...target, lines }, "2", slip("2026-12-31"));
    expect(writes.due.get("K2-7")).toBe("2027-01-18");
  });

  test("an overdue promise counts from today, not from a day already gone", async () => {
    const { deps, writes } = careful();
    const lines = [LineSnapshot.parse({ ...line, promised: "2026-12-05" })];
    await applyReply(deps, { ...target, lines }, "1", slip("2026-12-10"));
    expect(writes.due.get("K2-7")).toBe("2027-01-19");
  });

  test("a supplier record that cannot be read stops the reply before it writes", async () => {
    const { deps, writes } = careful();
    deps.getSupplier = async () => {
      throw new Error("storage down");
    };
    await expect(applyReply(deps, target, "1", slip("2026-12-29"))).rejects.toThrow("storage down");
    expect(writes.due.size + writes.lines.length).toBe(0);
    expect(writes.comments.length + writes.cards.length + writes.releases.size).toBe(0);

    await applyReply(deps, target, "2", reply([change("quantity", 40, "we can send 40")]));
    expect(writes.lines).toMatchObject([{ qtyConfirmed: 40 }]);
  });
});
