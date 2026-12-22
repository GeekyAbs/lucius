import { describe, expect, test, vi } from "vite-plus/test";
import {
  BuildAsk,
  Change,
  ChaseState,
  HistoryEvent,
  IssueKey,
  LineSnapshot,
  NEW_CHASE,
  PoProperty,
  ReviewCard,
  Supplier,
} from "@lucius/domain";
import { createExpediterActions } from "../src/agent/actions.ts";
import type { ExpediterDeps } from "../src/agent/deps.ts";
import type { JiraIssue, JiraIssueLink, SearchResult } from "../src/jira/client.ts";
import { blockedIssueKeys } from "../src/jira/links.ts";
import { fakeChase } from "./fake-chase.ts";
import { adfText, fakePlan } from "./fake-plan.ts";

const NOW = "2026-12-18T10:00:00.000Z";

const issue = (key: string, fields: Partial<JiraIssue["fields"]> = {}): JiraIssue => ({
  id: `id-${key}`,
  key,
  fields: { summary: key, ...fields },
});

const blocks = (key: string): JiraIssueLink => ({
  id: `link-out-${key}`,
  type: { name: "Blocks" },
  outwardIssue: { key },
});

const blockedBy = (key: string): JiraIssueLink => ({
  id: `link-in-${key}`,
  type: { name: "Blocks" },
  inwardIssue: { key },
});

const po = PoProperty.parse({
  poNumber: "K2-PO-1",
  supplierId: "sup_motor",
  currency: "USD",
  orderedOn: "2026-12-01",
});

const line = (key: string, overrides: Record<string, unknown> = {}): LineSnapshot =>
  LineSnapshot.parse({
    poKey: "PRC-1",
    lineNo: 1,
    partNumber: "MC-1",
    description: "motor controllers",
    qtyOrdered: 60,
    qtyConfirmed: 40,
    uom: "ea",
    unitPrice: { amountMinor: 120000, currency: "USD" },
    predicted: "2026-12-20",
    status: "delayed",
    key,
    promised: "2026-12-10",
    ...overrides,
  });

const supplier = Supplier.parse({
  id: "sup_motor",
  name: "Motor Co",
  country: "CN",
  timezone: "Asia/Shanghai",
  language: "en",
  contacts: [{ name: "Li Wei", email: "li@example.com", phone: "+8613800138000", role: "sales" }],
  toneNotes: "direct",
  autonomy: "assist",
  planOn: "predicted",
  typicalReplyHours: 24,
});

const history = HistoryEvent.parse({
  supplierId: "sup_motor",
  poNumber: "K2-PO-1",
  at: "2026-12-01T00:00:00Z",
  kind: "promise",
  lineNo: 1,
  promised: "2026-12-10",
});

const change = Change.parse({
  lineKey: "PRC-12",
  kind: "ship_date",
  value: "2026-12-30",
  evidence: "we can ship forty on the thirtieth",
  confidence: 0.9,
});

const card = (overrides: Record<string, unknown> = {}): ReviewCard =>
  ReviewCard.parse({
    id: "card_1",
    poKey: "PRC-1",
    commentId: null,
    change,
    reasons: ["ambiguous date"],
    status: "open",
    createdAt: "2026-12-18T08:00:00Z",
    ...overrides,
  });

interface WorldOptions {
  pos?: Record<string, { po: ReturnType<typeof PoProperty.parse>; lines: LineSnapshot[] }>;
  issues?: JiraIssue[];
  supplier?: Supplier;
  history?: HistoryEvent[];
  cards?: ReviewCard[];
  canAdd?: boolean;
  canEdit?: boolean;
  failComment?: boolean;
  truncated?: boolean;
  now?: string;
}

function makeWorld(options: WorldOptions = {}) {
  const pos = new Map(Object.entries(options.pos ?? {}));
  const issues = new Map((options.issues ?? []).map((entry) => [entry.key, entry]));
  const suppliers = new Map<string, Supplier>(
    options.supplier ? [[options.supplier.id, options.supplier]] : [],
  );
  const histories = new Map<string, HistoryEvent[]>(
    options.history ? [[options.history[0]?.supplierId ?? "", options.history]] : [],
  );
  const cards = new Map<string, ReviewCard>(
    (options.cards ?? []).map((entry) => [entry.id, entry]),
  );
  const comments: { key: string; body: string; isPublic: boolean }[] = [];
  const searches: string[] = [];
  const plan = fakePlan(options.issues ?? []);
  const chase = fakeChase({ now: options.now ?? NOW, cards: options.cards ?? [] });

  const requireIssue = (key: string): JiraIssue => {
    const found = issues.get(key);
    if (!found) throw new Error(`Jira 404 on ${key}`);
    return found;
  };

  const addComment: ExpediterDeps["addComment"] = async (key, body, isPublic = false) => {
    requireIssue(key);
    if (options.failComment) throw new Error("Jira 500 on comment");
    comments.push({ key, body: typeof body === "string" ? body : adfText(body), isPublic });
    return { id: `comment-${comments.length}` };
  };

  const deps: ExpediterDeps = {
    loadPo: async (key) => pos.get(key) ?? null,
    getIssue: async (key) => requireIssue(key),
    searchIssues: async (jql): Promise<SearchResult> => {
      searches.push(jql);
      // Every issue, Lucius or not: the action has to sort out which are PO lines.
      return {
        issues: [...issues.values()],
        isLast: !options.truncated,
        truncated: options.truncated ?? false,
      };
    },
    getIssues: async (keys) => keys.flatMap((key) => issues.get(key) ?? []),
    addComment,
    blockedBuildKeys: async (lineKey) => blockedIssueKeys(requireIssue(lineKey)),
    canAddComments: async () => options.canAdd ?? true,
    canEditIssue: async () => options.canEdit ?? true,
    survey: {
      openPoKeys: async () => [...pos.keys()].map((key) => IssueKey.parse(key)),
      loadPo: async (key) => pos.get(key) ?? null,
      owners: async (keys) =>
        new Map(keys.map((key) => [key, { accountId: "buyer", name: "Priya" }])),
    },
    store: {
      listSuppliers: async () => [],
      updateHistory: async () => {},
      saveSupplier: async (entry) => void suppliers.set(entry.id, entry),
      getSupplier: async (id) => suppliers.get(id),
      getHistory: async (id) => histories.get(id) ?? [],
      getReviewCard: async (id) => cards.get(id),
      saveReviewCard: async (entry) => {
        cards.set(entry.id, entry);
      },
      openCards: async (poKey) =>
        [...cards.values()].filter((entry) => entry.poKey === poKey && entry.status === "open"),
    },
    plan: plan.deps,
    chase: { ...chase.deps, comment: addComment },
    now: () => new Date(options.now ?? NOW),
  };

  return { deps, comments, cards, searches, plan: plan.writes, chase: chase.world, suppliers };
}

describe("listAtRiskBuilds", () => {
  const build = issue("K2-7", {
    summary: "Motor bring-up",
    duedate: "2026-12-15",
    assignee: { accountId: "acc-owner" },
    issuetype: { name: "Build task" },
  });
  const lineIssue = issue("PRC-12", { parent: { key: "PRC-1" }, issuelinks: [blocks("K2-7")] });
  const poIssue = issue("PRC-1");

  test("a call card keeps what the supplier said on the call, on the day they said it", async () => {
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue, issue("PRC-12", { parent: { key: "PRC-1" } })],
      cards: [card({ channel: "call" })],
    });
    const actions = createExpediterActions(fake.deps);
    const result = await actions.confirmReviewCard({
      cardId: "card_1",
      decision: "confirmed",
      confirmDecision: true,
    });
    expect(result.ok).toBe(true);
    expect(fake.plan.lines.at(-1)?.said).toEqual({
      quote: change.evidence,
      channel: "call",
      on: "2026-12-18",
    });
  });

  test("turns a late line into a SlipResult over the build it blocks", async () => {
    const world = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue, lineIssue, build],
    });
    const actions = createExpediterActions(world.deps);

    const result = await actions.listAtRiskBuilds({});

    expect(result).toEqual({
      ok: true,
      data: {
        truncated: false,
        slips: [
          {
            lineKey: "PRC-12",
            from: "2026-12-10",
            to: "2026-12-20",
            affected: [
              {
                key: "K2-7",
                kind: "task",
                summary: "Motor bring-up",
                ownerAccountId: "acc-owner",
                ownerName: null,
                via: "PRC-12",
                oldDue: "2026-12-15",
                newDue: "2026-12-25",
              },
            ],
          },
        ],
      },
    });
  });

  test("a project key finds the slips that hit its build work, or its own lines", async () => {
    const world = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue, lineIssue, build],
    });
    const actions = createExpediterActions(world.deps);
    const found = async (projectKey: string) => {
      const result = await actions.listAtRiskBuilds({ projectKey });
      return result.ok ? result.data.slips.map(({ lineKey }) => lineKey) : result;
    };
    expect(await found("K2")).toEqual(["PRC-12"]);
    expect(await found("PRC")).toEqual(["PRC-12"]);
    expect(await found("OTHER")).toEqual([]);
    // The build work sits in another project than the lines, so Jira cannot do the filtering.
    expect(world.searches.join()).not.toContain("project");
  });

  test("skips on-time, undated and received lines, and issues that are not Lucius POs", async () => {
    const child = (key: string, parent = "PRC-1") => issue(key, { parent: { key: parent } });
    const world = makeWorld({
      pos: {
        "PRC-1": {
          po,
          lines: [
            line("PRC-12", { promised: "2026-12-10", predicted: "2026-12-09" }),
            line("PRC-13", { promised: null, predicted: null }),
            line("PRC-14", { status: "received" }),
          ],
        },
      },
      issues: [poIssue, child("PRC-12"), child("PRC-13"), child("PRC-14"), child("OPS-2", "OPS-1")],
    });
    const actions = createExpediterActions(world.deps);

    const result = await actions.listAtRiskBuilds({});

    expect(result.ok && result.data.slips).toEqual([]);
  });

  test("a line with no blocking work still reports the slip", async () => {
    const world = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue, issue("PRC-12", { parent: { key: "PRC-1" } })],
    });
    const actions = createExpediterActions(world.deps);

    const result = await actions.listAtRiskBuilds({});

    expect(result.ok && result.data.slips[0]?.affected).toEqual([]);
  });

  test("ranks the biggest slip first", async () => {
    const small = line("PRC-12", { promised: "2026-12-10", predicted: "2026-12-12" });
    const big = line("PRC-13", { promised: "2026-12-10", predicted: "2026-12-25" });
    const world = makeWorld({
      pos: { "PRC-1": { po, lines: [small, big] } },
      issues: [
        poIssue,
        issue("PRC-12", { parent: { key: "PRC-1" } }),
        issue("PRC-13", { parent: { key: "PRC-1" } }),
      ],
    });
    const actions = createExpediterActions(world.deps);

    const result = await actions.listAtRiskBuilds({});

    expect(result.ok && result.data.slips.map((entry) => entry.lineKey)).toEqual([
      "PRC-13",
      "PRC-12",
    ]);
  });

  test("reports a truncated PO search", async () => {
    const world = makeWorld({
      pos: { "PRC-1": { po, lines: [] } },
      issues: [poIssue],
      truncated: true,
    });
    const actions = createExpediterActions(world.deps);

    const result = await actions.listAtRiskBuilds({});

    expect(result.ok && result.data.truncated).toBe(true);
  });

  test("rejects a project key that is not one", async () => {
    const world = makeWorld();
    const actions = createExpediterActions(world.deps);

    const result = await actions.listAtRiskBuilds({ projectKey: 'PRC" OR 1=1' });

    expect(result.ok).toBe(false);
    expect(world.searches).toEqual([]);
  });
});

describe("explainSlip", () => {
  const poIssue = issue("PRC-1");
  const lineIssue = issue("PRC-12", { parent: { key: "PRC-1" } });
  const world = () =>
    makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue, lineIssue, issue("K2-7", { issuelinks: [blockedBy("PRC-12")] })],
    });

  test("follows a build that blocks another build", async () => {
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [
        poIssue,
        issue("PRC-12", { parent: { key: "PRC-1" }, issuelinks: [blocks("K2-7")] }),
        issue("K2-7", { duedate: "2026-12-15", issuelinks: [blocks("K2-9")] }),
        issue("K2-9", { duedate: "2026-12-20" }),
      ],
    });
    const result = await createExpediterActions(fake.deps).explainSlip({ issueKey: "PRC-12" });
    expect(
      result.ok && result.data.slips[0]?.affected.map((a) => [a.key, a.via, a.newDue]),
    ).toEqual([
      ["K2-7", "PRC-12", "2026-12-25"],
      ["K2-9", "K2-7", "2026-12-30"],
    ]);
  });

  test("says when a blocks chain is longer than it walks", async () => {
    const builds = Array.from({ length: 60 }, (_, i) =>
      issue(`K2-${i + 100}`, { duedate: "2026-12-20", issuelinks: [blocks(`K2-${i + 101}`)] }),
    );
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [
        poIssue,
        issue("PRC-12", { parent: { key: "PRC-1" }, issuelinks: [blocks("K2-100")] }),
        ...builds,
      ],
    });
    const result = await createExpediterActions(fake.deps).explainSlip({ issueKey: "PRC-12" });
    expect(result.ok && result.data.truncated).toBe(true);
  });

  test("lists the open review cards on the PO", async () => {
    const open = card({ id: "PRC-1:10001:1" });
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue, lineIssue],
      cards: [open, card({ id: "PRC-1:10001:2", status: "dismissed" })],
    });
    const result = await createExpediterActions(fake.deps).explainSlip({ issueKey: "PRC-12" });
    expect(result.ok && result.data.openCards).toEqual([open]);
  });

  test("explains a PO from all of its lines", async () => {
    const actions = createExpediterActions(world().deps);
    const result = await actions.explainSlip({ issueKey: "PRC-1" });
    expect(result.ok && result.data.slips.map((slip) => slip.lineKey)).toEqual(["PRC-12"]);
  });

  test("explains a single line", async () => {
    const actions = createExpediterActions(world().deps);
    const result = await actions.explainSlip({ issueKey: "PRC-12" });
    expect(result.ok && result.data.slips).toHaveLength(1);
  });

  test("explains a build task from the lines that block it", async () => {
    const actions = createExpediterActions(world().deps);
    const result = await actions.explainSlip({ issueKey: "K2-7" });
    expect(result.ok && result.data.slips.map((slip) => slip.lineKey)).toEqual(["PRC-12"]);
  });

  test("uses the issue in context", async () => {
    const actions = createExpediterActions(world().deps);
    const result = await actions.explainSlip({ context: { jira: { issueKey: "PRC-1" } } });
    expect(result.ok && result.data.slips).toHaveLength(1);
  });

  test("returns no slips when the line has no dates", async () => {
    const undated = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12", { promised: null, predicted: null })] } },
      issues: [poIssue, lineIssue],
    });
    const actions = createExpediterActions(undated.deps);
    expect(await actions.explainSlip({ issueKey: "PRC-1" })).toEqual({
      ok: true,
      data: { slips: [], openCards: [], openAsks: [], truncated: false },
    });
  });

  test("rejects a key that is not one", async () => {
    const actions = createExpediterActions(world().deps);
    expect((await actions.explainSlip({ issueKey: "../../etc/passwd" })).ok).toBe(false);
  });
});

describe("chasePo", () => {
  const poIssue = issue("PRC-1");
  const openLine = line("PRC-12");
  const receivedLine = line("PRC-13", { lineNo: 2, status: "received" });
  const world = (overrides: WorldOptions = {}) =>
    makeWorld({
      pos: { "PRC-1": { po, lines: [openLine, receivedLine] } },
      issues: [poIssue, issue("PRC-12"), issue("PRC-13")],
      ...overrides,
    });

  test("chases open lines with one plain public comment", async () => {
    const fake = world();
    const actions = createExpediterActions(fake.deps);

    const result = await actions.chasePo({
      poKey: "PRC-1",
      reason: "no reply",
      confirmPublicComment: true,
    });

    expect(result).toEqual({
      ok: true,
      data: {
        poKey: "PRC-1",
        lineKeys: ["PRC-12"],
        commentId: "comment-1",
      },
    });
    expect(fake.comments).toHaveLength(1);
    expect(fake.comments[0]?.isPublic).toBe(true);
    expect(fake.comments[0]?.body).toContain("Reason: no reply");
    expect(fake.comments[0]?.body).not.toContain("```");
  });

  test("refuses a second chase on the same day and says why", async () => {
    const fake = world();
    const actions = createExpediterActions(fake.deps);
    await actions.chasePo({ poKey: "PRC-1", confirmPublicComment: true });
    expect(await actions.chasePo({ poKey: "PRC-1", confirmPublicComment: true })).toEqual({
      ok: false,
      error: "PRC-1 was already chased in the last 24 hours.",
    });
    expect(fake.comments).toHaveLength(1);
  });

  test("refuses a received line even when named", async () => {
    const fake = world();
    const actions = createExpediterActions(fake.deps);
    expect(
      await actions.chasePo({ poKey: "PRC-1", lineKeys: "PRC-13", confirmPublicComment: true }),
    ).toEqual({ ok: false, error: "Already received, nothing to chase: PRC-13" });
    expect(fake.comments).toEqual([]);
  });

  test("never names a line the user cannot see", async () => {
    const hidden = world({ issues: [poIssue] });
    const actions = createExpediterActions(hidden.deps);

    expect(await actions.chasePo({ poKey: "PRC-1", confirmPublicComment: true })).toEqual({
      ok: false,
      error: "No open line on PRC-1 left to chase.",
    });
    expect(
      await actions.chasePo({ poKey: "PRC-1", lineKeys: "PRC-12", confirmPublicComment: true }),
    ).toEqual({ ok: false, error: "These lines are not on PRC-1: PRC-12" });
    expect(
      await actions.chasePo({ poKey: "PRC-1", lineKeys: "PRC-13", confirmPublicComment: true }),
    ).toEqual({ ok: false, error: "These lines are not on PRC-1: PRC-13" });
    expect(hidden.comments).toEqual([]);
  });

  test("refuses without explicit confirmation", async () => {
    const fake = world();
    const actions = createExpediterActions(fake.deps);
    const result = await actions.chasePo({ poKey: "PRC-1" });
    expect(result.ok).toBe(false);
    expect(fake.comments).toEqual([]);
  });

  test("refuses an issue that is not a Lucius PO", async () => {
    const fake = makeWorld({ issues: [poIssue] });
    const actions = createExpediterActions(fake.deps);
    expect((await actions.chasePo({ poKey: "PRC-1", confirmPublicComment: true })).ok).toBe(false);
  });

  test("refuses lines that are not on the PO", async () => {
    const fake = world();
    const actions = createExpediterActions(fake.deps);
    const result = await actions.chasePo({
      poKey: "PRC-1",
      lineKeys: ["PRC-99"],
      confirmPublicComment: true,
    });
    expect(result.ok).toBe(false);
    expect(fake.comments).toEqual([]);
  });

  test("refuses when every line is received", async () => {
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [receivedLine] } },
      issues: [poIssue],
    });
    const actions = createExpediterActions(fake.deps);
    expect((await actions.chasePo({ poKey: "PRC-1", confirmPublicComment: true })).ok).toBe(false);
  });

  test("refuses when the caller cannot comment", async () => {
    const fake = world({ canAdd: false });
    const actions = createExpediterActions(fake.deps);
    const result = await actions.chasePo({ poKey: "PRC-1", confirmPublicComment: true });
    expect(result).toEqual({
      ok: false,
      error: "You do not have permission to comment on this purchase order.",
    });
    expect(fake.comments).toEqual([]);
  });

  test("rejects an injected key", async () => {
    const fake = world();
    const actions = createExpediterActions(fake.deps);
    expect((await actions.chasePo({ poKey: "PRC-1 OR 1=1", confirmPublicComment: true })).ok).toBe(
      false,
    );
    expect(fake.comments).toEqual([]);
  });

  test("a failed comment is a generic error, not a thrown one", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const fake = world({ failComment: true });
    const actions = createExpediterActions(fake.deps);
    const result = await actions.chasePo({ poKey: "PRC-1", confirmPublicComment: true });
    expect(result.ok).toBe(false);
    log.mockRestore();
  });
});

describe("confirmReviewCard", () => {
  describe("a card that names no line", () => {
    const world = () =>
      makeWorld({
        pos: { "PRC-1": { po, lines: [line("PRC-12"), line("PRC-13", { lineNo: 2 })] } },
        issues: [
          issue("PRC-1"),
          issue("PRC-12", { parent: { key: "PRC-1" }, issuelinks: [blocks("K2-7")] }),
          issue("PRC-13", { parent: { key: "PRC-1" }, issuelinks: [blocks("K2-8")] }),
          issue("K2-7", { duedate: "2027-01-05" }),
          issue("K2-8", { duedate: "2027-01-06" }),
        ],
        cards: [card({ change: { ...change, orLines: ["PRC-13"] } })],
      });
    const confirm = { cardId: "card_1", decision: "confirmed", confirmDecision: true };

    test("applies to every line the buyer picks and moves the work behind each", async () => {
      const fake = world();
      const result = await createExpediterActions(fake.deps).confirmReviewCard({
        ...confirm,
        lineKeys: "PRC-12, PRC-13",
      });
      expect(result).toMatchObject({ ok: true, data: { status: "confirmed" } });
      expect(fake.plan.lines.map(({ key, promised }) => [key, promised])).toEqual([
        ["PRC-12", "2026-12-30"],
        ["PRC-13", "2026-12-30"],
      ]);
      expect([...fake.plan.due.keys()]).toEqual(["PRC-12", "K2-7", "PRC-13", "K2-8"]);
      expect(fake.comments.at(-1)?.body).toContain("PRC-12 and PRC-13");
    });

    test("leaves the other line alone", async () => {
      const fake = world();
      await createExpediterActions(fake.deps).confirmReviewCard({
        ...confirm,
        lineKeys: "PRC-13",
      });
      expect(fake.plan.lines.map(({ key }) => key)).toEqual(["PRC-13"]);
    });

    test("asks which line when none is picked, and refuses one it is not about", async () => {
      const fake = world();
      const actions = createExpediterActions(fake.deps);
      expect(await actions.confirmReviewCard(confirm)).toMatchObject({
        ok: false,
        error: expect.stringContaining("PRC-12, PRC-13"),
      });
      expect(await actions.confirmReviewCard({ ...confirm, lineKeys: "PRC-99" })).toMatchObject({
        ok: false,
      });
      expect(fake.plan.lines).toEqual([]);
      expect(fake.cards.get("card_1")?.status).toBe("open");
    });

    test("does not offer or accept a line that arrived while the card waited", async () => {
      const fake = makeWorld({
        pos: {
          "PRC-1": { po, lines: [line("PRC-12", { status: "received" }), line("PRC-13")] },
        },
        issues: [issue("PRC-1"), issue("PRC-12"), issue("PRC-13")],
        cards: [card({ change: { ...change, orLines: ["PRC-13"] } })],
      });
      const result = await createExpediterActions(fake.deps).confirmReviewCard({
        ...confirm,
        lineKeys: "PRC-12, PRC-13",
      });
      expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/of PRC-13\.$/) });
      expect(fake.plan.lines).toEqual([]);
    });

    test("can be dismissed without picking a line", async () => {
      const fake = world();
      const result = await createExpediterActions(fake.deps).confirmReviewCard({
        ...confirm,
        decision: "dismissed",
      });
      expect(result).toMatchObject({ ok: true, data: { status: "dismissed", moved: [] } });
    });
  });

  test("a confirmed lead time is written down with its days", async () => {
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [issue("PRC-1"), issue("PRC-12")],
      cards: [card({ change: { ...change, kind: "lead_time", value: 42 } })],
    });
    await createExpediterActions(fake.deps).confirmReviewCard({
      cardId: "card_1",
      decision: "confirmed",
      confirmDecision: true,
    });
    expect(fake.comments.at(-1)!.body).toContain("Lead time for PRC-12: 42 days");
  });

  test("a confirmed check-back keeps the line quiet until then", async () => {
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [issue("PRC-1"), issue("PRC-12")],
      cards: [card({ change: { ...change, kind: "check_back", value: "2026-12-24" } })],
    });
    fake.chase.states.set("PRC-1", { ...NEW_CHASE, unanswered: 2 });
    const actions = createExpediterActions(fake.deps);
    const result = await actions.confirmReviewCard({
      cardId: "card_1",
      decision: "confirmed",
      confirmDecision: true,
    });
    expect(result.ok).toBe(true);
    // The buyer decided, the supplier did not write, so the silence still counts.
    expect(fake.chase.states.get("PRC-1")).toMatchObject({
      unanswered: 2,
      checkBack: { "PRC-12": "2026-12-24" },
    });
  });

  const poIssue = issue("PRC-1");

  test("records the decision on the card and in an internal note", async () => {
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue, issue("PRC-12", { parent: { key: "PRC-1" } })],
      cards: [card()],
    });
    const actions = createExpediterActions(fake.deps);

    const result = await actions.confirmReviewCard(
      { cardId: "card_1", decision: "confirmed", confirmDecision: true, note: "looks right" },
      { principal: { accountId: "acc-1" } },
    );

    expect(result.ok && result.data).toMatchObject({ id: "card_1", status: "confirmed" });
    expect(fake.cards.get("card_1")?.status).toBe("confirmed");
    expect(fake.comments[0]?.isPublic).toBe(false);
    expect(fake.comments[0]?.body).toContain(`card_1 confirmed by @acc-1 at ${NOW}`);
    expect(fake.comments[0]?.body).toContain("Note: looks right");
  });

  test("takes the actor from the invocation, never the payload", async () => {
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue, issue("PRC-12", { parent: { key: "PRC-1" } })],
      cards: [card()],
    });
    const actions = createExpediterActions(fake.deps);

    // A crafted payload, not something Rovo's types allow.
    const forged: object = { accountId: "acc-forged" };
    await actions.confirmReviewCard({
      cardId: "card_1",
      decision: "confirmed",
      confirmDecision: true,
      context: forged,
    });

    expect(fake.comments[0]?.body).toContain("by an unknown account");
    expect(fake.comments[0]?.body).not.toContain("acc-forged");
  });

  test("refuses a card that is already decided", async () => {
    const fake = makeWorld({ issues: [poIssue], cards: [card({ status: "confirmed" })] });
    const actions = createExpediterActions(fake.deps);

    const result = await actions.confirmReviewCard({
      cardId: "card_1",
      decision: "dismissed",
      confirmDecision: true,
    });

    expect(result).toEqual({ ok: false, error: "Review card card_1 is already confirmed." });
    expect(fake.cards.get("card_1")?.status).toBe("confirmed");
    expect(fake.comments).toEqual([]);
  });

  test("checks every input before saving", async () => {
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue, issue("PRC-12", { parent: { key: "PRC-1" } })],
      cards: [card()],
    });
    const actions = createExpediterActions(fake.deps);

    const result = await actions.confirmReviewCard({
      cardId: "card_1",
      decision: "confirmed",
      note: 42,
      confirmDecision: true,
    });

    expect(result.ok).toBe(false);
    expect(fake.cards.get("card_1")?.status).toBe("open");
  });

  test("requires an existing card", async () => {
    const fake = makeWorld({ issues: [poIssue] });
    const actions = createExpediterActions(fake.deps);
    expect(
      (
        await actions.confirmReviewCard({
          cardId: "card_1",
          decision: "confirmed",
          confirmDecision: true,
        })
      ).ok,
    ).toBe(false);
  });

  test("requires the caller to be able to edit the PO", async () => {
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue, issue("PRC-12", { parent: { key: "PRC-1" } })],
      cards: [card()],
      canEdit: false,
    });
    const actions = createExpediterActions(fake.deps);
    const result = await actions.confirmReviewCard({
      cardId: "card_1",
      decision: "confirmed",
      confirmDecision: true,
    });
    expect(result).toEqual({
      ok: false,
      error: "You do not have permission to decide this review card.",
    });
  });

  test("requires a value when correcting", async () => {
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue, issue("PRC-12", { parent: { key: "PRC-1" } })],
      cards: [card()],
    });
    const actions = createExpediterActions(fake.deps);
    expect(
      (
        await actions.confirmReviewCard({
          cardId: "card_1",
          decision: "corrected",
          confirmDecision: true,
        })
      ).ok,
    ).toBe(false);
  });

  const correctable = (overrides: WorldOptions = {}) =>
    makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue, issue("PRC-12", { parent: { key: "PRC-1" } })],
      cards: [card()],
      ...overrides,
    });
  const correct = (value: string) => ({
    cardId: "card_1",
    decision: "corrected",
    value,
    confirmDecision: true,
  });

  test("a confirmed card moves the work the line blocks", async () => {
    const fake = correctable({
      issues: [
        poIssue,
        issue("PRC-12", { parent: { key: "PRC-1" }, issuelinks: [blocks("K2-7")] }),
        issue("K2-7", { duedate: "2027-01-05" }),
      ],
    });
    const result = await createExpediterActions(fake.deps).confirmReviewCard({
      cardId: "card_1",
      decision: "confirmed",
      confirmDecision: true,
    });
    expect(result.ok && result.data.moved).toEqual(["K2-7"]);
    expect(fake.plan.due.get("K2-7")).toBe("2027-01-25");
  });

  test("a confirmed date that has passed while the card waited is rejected and stays open", async () => {
    const fake = correctable({ now: "2027-01-02T10:00:00.000Z" });
    const result = await createExpediterActions(fake.deps).confirmReviewCard({
      cardId: "card_1",
      decision: "confirmed",
      confirmDecision: true,
    });
    expect(result).toEqual({ ok: false, error: "The change is rejected: date_in_past." });
    expect(fake.cards.get("card_1")?.status).toBe("open");
  });

  test("applies a corrected value to the card's change", async () => {
    const fake = correctable();
    const actions = createExpediterActions(fake.deps);

    const result = await actions.confirmReviewCard(correct("2026-12-31"));

    expect(result.ok && result.data).toMatchObject({
      status: "corrected",
      change: { ...change, value: "2026-12-31" },
    });
    expect(fake.cards.get("card_1")?.change.value).toBe("2026-12-31");
    expect(fake.plan.due.get("PRC-12")).toBe("2026-12-31");
  });

  test("rejects a value that does not fit the change or the line", async () => {
    const fake = correctable();
    const actions = createExpediterActions(fake.deps);

    expect(await actions.confirmReviewCard(correct("next week"))).toEqual({
      ok: false,
      error: '"value" does not fit a ship_date change.',
    });
    expect(await actions.confirmReviewCard(correct("2026-12-01"))).toEqual({
      ok: false,
      error: "The corrected value is rejected: date_in_past.",
    });
    expect(fake.cards.get("card_1")?.status).toBe("open");
  });

  test("rejects a correction when the line is no longer on the PO", async () => {
    const fake = correctable({ pos: { "PRC-1": { po, lines: [] } } });
    const actions = createExpediterActions(fake.deps);
    expect(await actions.confirmReviewCard(correct("2026-12-31"))).toEqual({
      ok: false,
      error: "PRC-12 is not a line on PRC-1.",
    });
  });

  test("a failed note does not undo the saved decision", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue, issue("PRC-12", { parent: { key: "PRC-1" } })],
      cards: [card()],
      failComment: true,
    });
    const actions = createExpediterActions(fake.deps);

    const result = await actions.confirmReviewCard({
      cardId: "card_1",
      decision: "confirmed",
      confirmDecision: true,
    });

    expect(result.ok).toBe(true);
    expect(fake.cards.get("card_1")?.status).toBe("confirmed");
    log.mockRestore();
  });

  test("rejects an unknown decision", async () => {
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue, issue("PRC-12", { parent: { key: "PRC-1" } })],
      cards: [card()],
    });
    const actions = createExpediterActions(fake.deps);
    expect(
      (
        await actions.confirmReviewCard({
          cardId: "card_1",
          decision: "approve",
          confirmDecision: true,
        })
      ).ok,
    ).toBe(false);
  });
});

describe("supplierProfile", () => {
  const poIssue = issue("PRC-1");

  test("reads the supplier and history from core storage", async () => {
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [poIssue],
      supplier,
      history: [history],
    });
    const actions = createExpediterActions(fake.deps);

    const result = await actions.supplierProfile({ poKey: "PRC-1" });

    expect(result).toEqual({
      ok: true,
      data: { supplier, history: [history], reliability: null, openLines: 1 },
    });
  });

  test("fails when the supplier record is missing", async () => {
    const fake = makeWorld({ pos: { "PRC-1": { po, lines: [] } }, issues: [poIssue] });
    const actions = createExpediterActions(fake.deps);
    expect((await actions.supplierProfile({ poKey: "PRC-1" })).ok).toBe(false);
  });

  test("fails on an issue that is not a Lucius PO", async () => {
    const fake = makeWorld({ issues: [poIssue] });
    const actions = createExpediterActions(fake.deps);
    expect((await actions.supplierProfile({ poKey: "PRC-1" })).ok).toBe(false);
  });

  test("uses the issue in context", async () => {
    const fake = makeWorld({
      pos: { "PRC-1": { po, lines: [] } },
      issues: [poIssue],
      supplier,
    });
    const actions = createExpediterActions(fake.deps);
    const result = await actions.supplierProfile({ context: { jira: { issueKey: "PRC-1" } } });
    expect(result.ok).toBe(true);
  });
});

describe("setChaseAutonomy", () => {
  const world = (overrides: WorldOptions = {}) =>
    makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [issue("PRC-1")],
      supplier,
      ...overrides,
    });
  const input = { poKey: "PRC-1", autonomy: "lead", confirmChange: true };

  test("changes one playbook and leaves the rest", async () => {
    const fake = world();
    const actions = createExpediterActions(fake.deps);
    const context = { principal: { accountId: "acc-1" } };
    expect(await actions.setChaseAutonomy({ ...input, playbook: "late" }, context)).toEqual({
      ok: true,
      data: {
        supplier: "Motor Co",
        autonomy: {
          confirm: "assist",
          check_date: "assist",
          late: "lead",
          expedite: "assist",
          push_out: "assist",
          resolve: "assist",
        },
      },
    });
    expect(fake.suppliers.get("sup_motor")).toMatchObject({
      autonomy: "assist",
      playbooks: { late: "lead" },
    });
    expect(fake.comments).toHaveLength(1);
    expect(fake.comments[0]).toMatchObject({ key: "PRC-1", isPublic: false });
    expect(fake.comments[0]?.body).toContain("late chases to Motor Co set to lead by @acc-1");
  });

  test("without a playbook it sets the supplier's default and clears the exceptions", async () => {
    const fake = world({ supplier: { ...supplier, playbooks: { late: "off" } } });
    const actions = createExpediterActions(fake.deps);
    await actions.setChaseAutonomy(input);
    expect(fake.suppliers.get("sup_motor")).toMatchObject({ autonomy: "lead", playbooks: {} });
    expect(fake.comments[0]?.body).toContain("The default for chases to Motor Co set to lead");
  });

  test("refuses without confirmation, permission, a known value or a supplier record", async () => {
    const run = (overrides: Record<string, unknown>) =>
      createExpediterActions(world().deps).setChaseAutonomy({ ...input, ...overrides });
    expect((await run({ confirmChange: false })).ok).toBe(false);
    expect((await run({ autonomy: "always" })).ok).toBe(false);
    expect((await run({ playbook: "nag" })).ok).toBe(false);
    expect((await run({ playbook: " " })).ok).toBe(false);
    const locked = world({ canEdit: false });
    expect((await createExpediterActions(locked.deps).setChaseAutonomy(input)).ok).toBe(false);
    expect(locked.suppliers.get("sup_motor")).toEqual(supplier);
    const fake = world();
    fake.suppliers.clear();
    expect(await createExpediterActions(fake.deps).setChaseAutonomy(input)).toEqual({
      ok: false,
      error: "No supplier record for sup_motor.",
    });
  });
});

describe("decideBuildAsk", () => {
  const ask = BuildAsk.parse({
    poKey: "PRC-1",
    lineKey: "PRC-12",
    playbook: "expedite",
    askFor: "2026-12-21",
    because: { key: "K2-3", from: "2026-12-28", to: "2026-12-21" },
    status: "open",
    createdAt: NOW,
  });
  const world = (overrides: WorldOptions = {}) => {
    const fake = makeWorld({
      pos: {
        "PRC-1": { po, lines: [line("PRC-12", { promised: "2026-12-24", predicted: null })] },
      },
      issues: [issue("PRC-1"), issue("PRC-12", { parent: { key: "PRC-1" } })],
      ...overrides,
    });
    fake.chase.asks.set("PRC-12", ask);
    return { fake, actions: createExpediterActions(fake.deps) };
  };
  const send = { lineKey: "PRC-12", decision: "send", confirmDecision: true };

  test("explain-slip shows the request, and sending it emails the supplier", async () => {
    const { fake, actions } = world();
    expect(await actions.explainSlip({ issueKey: "PRC-1" })).toMatchObject({
      ok: true,
      data: { openAsks: [{ lineKey: "PRC-12", askFor: "2026-12-21" }] },
    });
    const context = { principal: { accountId: "acc-1" } };
    expect(await actions.decideBuildAsk(send, context)).toMatchObject({
      ok: true,
      data: { status: "sent" },
    });
    expect(fake.comments[0]).toMatchObject({ key: "PRC-1", isPublic: true });
    expect(fake.comments[0]?.body).toContain("Can you ship by 2026-12-21 instead");
    expect(fake.chase.asks.get("PRC-12")?.status).toBe("sent");
    expect(fake.comments[1]).toMatchObject({ key: "PRC-1", isPublic: false });
    expect(fake.comments[1]?.body).toContain("Request for PRC-12 sent by @acc-1");
    expect((await actions.decideBuildAsk(send)).ok).toBe(false);
  });

  test("one email covers every line with the same request, and only those", async () => {
    const keys = ["PRC-12", "PRC-13", "PRC-14", "PRC-15"];
    const { fake, actions } = world({
      pos: {
        "PRC-1": {
          po,
          lines: keys.map((key, i) =>
            line(key, {
              lineNo: i + 1,
              promised: "2026-12-24",
              predicted: null,
              ...(key === "PRC-15" ? { status: "received" } : {}),
            }),
          ),
        },
      },
      issues: [issue("PRC-1"), ...keys.map((key) => issue(key, { parent: { key: "PRC-1" } }))],
    });
    const other = (lineKey: string, askFor = "2026-12-21") =>
      fake.chase.asks.set(lineKey, BuildAsk.parse({ ...ask, lineKey, askFor }));
    other("PRC-13");
    other("PRC-14", "2026-12-22");
    other("PRC-15");

    expect(await actions.decideBuildAsk(send)).toMatchObject({
      ok: true,
      data: { lineKey: "PRC-12", alsoSent: ["PRC-13"] },
    });

    expect(fake.comments.filter(({ isPublic }) => isPublic)).toHaveLength(1);
    expect(fake.comments[0]?.body).toContain("Line 1:");
    expect(fake.comments[0]?.body).toContain("Line 2:");
    expect(fake.comments[0]?.body).not.toContain("Line 3:");
    expect(fake.comments[1]?.body).toContain("Request for PRC-12, PRC-13 sent");
    expect(keys.map((key) => fake.chase.asks.get(key)?.status)).toEqual([
      "sent",
      "sent",
      "open",
      "open",
    ]);
  });

  test("a line the buyer cannot see stays out of the email and the answer", async () => {
    const lines = ["PRC-12", "PRC-13"].map((key, i) =>
      line(key, { lineNo: i + 1, promised: "2026-12-24", predicted: null }),
    );
    // PRC-13 is on the order, but Jira does not show it to this person.
    const { fake, actions } = world({ pos: { "PRC-1": { po, lines } } });
    fake.chase.asks.set("PRC-13", BuildAsk.parse({ ...ask, lineKey: "PRC-13" }));

    expect(await actions.decideBuildAsk(send)).toMatchObject({ ok: true, data: { alsoSent: [] } });
    expect(fake.comments[0]?.body).not.toContain("Line 2:");
    expect(fake.chase.asks.get("PRC-13")?.status).toBe("open");
  });

  test("a request that cannot be saved after the email does not undo the others", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const keys = ["PRC-12", "PRC-13"];
    const { fake, actions } = world({
      pos: {
        "PRC-1": {
          po,
          lines: keys.map((key) => line(key, { promised: "2026-12-24", predicted: null })),
        },
      },
      issues: [issue("PRC-1"), ...keys.map((key) => issue(key, { parent: { key: "PRC-1" } }))],
    });
    fake.chase.asks.set("PRC-13", BuildAsk.parse({ ...ask, lineKey: "PRC-13" }));
    fake.deps.chase.saveAsk = async (entry) => {
      if (entry.lineKey === "PRC-12") throw new Error("kvs is down");
      fake.chase.asks.set(entry.lineKey, entry);
    };

    expect((await actions.decideBuildAsk(send)).ok).toBe(true);
    expect(fake.chase.asks.get("PRC-13")?.status).toBe("sent");
  });

  test("dismissing sends nothing", async () => {
    const { fake, actions } = world();
    await actions.decideBuildAsk({ ...send, decision: "dismiss" });
    expect(fake.comments).toMatchObject([{ key: "PRC-1", isPublic: false }]);
    expect(fake.chase.asks.get("PRC-12")?.status).toBe("dismissed");
  });

  test("refuses without confirmation, permission or an open request", async () => {
    expect((await world().actions.decideBuildAsk({ ...send, confirmDecision: false })).ok).toBe(
      false,
    );
    expect((await world().actions.decideBuildAsk({ ...send, decision: "maybe" })).ok).toBe(false);
    expect((await world({ canEdit: false }).actions.decideBuildAsk(send)).ok).toBe(false);
    expect((await world({ canAdd: false }).actions.decideBuildAsk(send)).ok).toBe(false);
    const arrived = world({
      pos: { "PRC-1": { po, lines: [line("PRC-12", { status: "received" })] } },
    });
    expect((await arrived.actions.decideBuildAsk(send)).ok).toBe(false);
    expect(await arrived.actions.explainSlip({ issueKey: "PRC-1" })).toMatchObject({
      ok: true,
      data: { openAsks: [] },
    });
    expect(arrived.fake.comments).toEqual([]);
    const { fake, actions } = world();
    fake.chase.asks.clear();
    expect(await actions.decideBuildAsk(send)).toEqual({
      ok: false,
      error: "No open request for PRC-12.",
    });
  });
});

describe("asking the supplier to change the order", () => {
  const world = (over: Partial<WorldOptions> = {}, due = "2027-01-05") =>
    makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12", { promised: "2026-12-29" })] } },
      issues: [
        issue("PRC-1"),
        issue("PRC-12", { parent: { key: "PRC-1" }, issuelinks: [blocks("K2-7")] }),
        issue("K2-7", { duedate: due }),
      ],
      ...over,
    });
  const send = (fake: ReturnType<typeof makeWorld>, input: object) =>
    createExpediterActions(fake.deps).chasePo({
      poKey: "PRC-1",
      confirmPublicComment: true,
      ...input,
    });

  test("the email carries the request", async () => {
    const fake = world();
    const input = { request: "split", askFor: "2026-12-24", quantity: 20 };
    expect((await send(fake, input)).ok).toBe(true);
    expect(fake.comments[0]!.body).toContain("Can you ship 20 of the 60 by 2026-12-24");
  });

  test("a lead-time question changes nothing, so it carries no confirm link", async () => {
    const fake = world();
    expect((await send(fake, { request: "lead_time" })).ok).toBe(true);
    expect(fake.comments[0]!.body).toContain("current lead time");
    expect(fake.comments[0]!.body).toContain("Reply to this email with the answer.");
    expect(fake.comments[0]!.body).not.toMatch(/Confirm or change|Give a ship date/);
    expect(fake.chase.links.size).toBe(0);
  });

  test("days the buyer offers are the build's to lose, but only up to when it needs the part", async () => {
    const fake = world();
    await send(fake, { request: "push_out", askFor: "2027-01-20" });
    expect(fake.chase.asks.get("PRC-12")).toMatchObject({
      playbook: "push_out",
      askFor: "2027-01-05",
      status: "sent",
    });
  });

  test("an offer past a need the promise already misses leaves no room", async () => {
    const fake = world({}, "2026-12-20");
    await send(fake, { request: "push_out", askFor: "2027-01-20" });
    expect(fake.chase.asks.size).toBe(0);
  });

  test("a request that makes no sense is refused before anything is sent", async () => {
    const fake = world();
    for (const input of [
      { request: "expedite", askFor: "2027-01-20" },
      { request: "expedite" },
      { request: "reduce", quantity: "lots" },
      { request: "refund" },
    ]) {
      expect((await send(fake, input)).ok).toBe(false);
    }
    expect(fake.comments).toEqual([]);
  });
});

describe("reportDelivery", () => {
  const world = (over: Partial<WorldOptions> = {}) =>
    makeWorld({
      pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
      issues: [issue("PRC-1"), issue("PRC-12", { parent: { key: "PRC-1" } })],
      ...over,
    });
  const input = {
    lineKey: "PRC-12",
    usable: 48,
    problem: "12 cracked housings",
    confirmPublicComment: true,
  };

  test("marks the line disputed, asks the supplier for the rest, and records who said so", async () => {
    const fake = world();
    const result = await createExpediterActions(fake.deps).reportDelivery(input, {
      principal: { accountId: "acc-buyer" },
    });
    expect(result).toEqual({ ok: true, data: { lineKey: "PRC-12", asked: "now" } });
    expect(fake.plan.lines).toMatchObject([
      {
        key: "PRC-12",
        status: "disputed",
        dispute: { usable: 48, problem: "12 cracked housings", on: "2026-12-18" },
      },
    ]);
    const [email, note] = fake.comments;
    expect(email).toMatchObject({ isPublic: true });
    expect(email!.body).toContain("48 of 60 arrived usable (12 cracked housings)");
    expect(note).toMatchObject({ isPublic: false });
    expect(note!.body).toContain("@acc-buyer");
  });

  test("an older check-back for the line no longer holds the question back", async () => {
    const fake = world();
    await fake.deps.chase.saveState("PRC-1", {
      ...NEW_CHASE,
      checkBack: ChaseState.shape.checkBack.parse({
        "PRC-12": "2026-12-28",
        "PRC-13": "2026-12-28",
      }),
    });
    await createExpediterActions(fake.deps).reportDelivery(input);
    const { checkBack } = await fake.deps.chase.getState("PRC-1");
    expect(checkBack).toEqual({ "PRC-13": "2026-12-28" });
  });

  test("already emailed today: the line is still disputed and the watch asks tomorrow", async () => {
    const fake = world();
    const actions = createExpediterActions(fake.deps);
    await actions.chasePo({ poKey: "PRC-1", confirmPublicComment: true });
    const result = await actions.reportDelivery(input);
    expect(result).toEqual({ ok: true, data: { lineKey: "PRC-12", asked: "later" } });
    expect(fake.plan.lines).toMatchObject([{ key: "PRC-12", status: "disputed" }]);
    expect(fake.comments.at(-1)!.body).toContain("asked about the rest later");
  });

  test("an email Jira does not confirm is not called sent or limited", async () => {
    const fake = world({ failComment: true });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await createExpediterActions(fake.deps).reportDelivery(input);
    expect(result).toMatchObject({ ok: true, data: { asked: "unsure" } });
    log.mockRestore();
  });

  test("refuses a full delivery, a received line, and people who may not edit", async () => {
    const report = async (fake: ReturnType<typeof makeWorld>, over = {}) =>
      createExpediterActions(fake.deps).reportDelivery({ ...input, ...over });
    expect((await report(world(), { usable: 60 })).ok).toBe(false);
    expect((await report(world(), { usable: -1 })).ok).toBe(false);
    expect((await report(world(), { problem: "" })).ok).toBe(false);
    expect((await report(world(), { confirmPublicComment: false })).ok).toBe(false);
    expect((await report(world({ canEdit: false }))).ok).toBe(false);
    const received = { "PRC-1": { po, lines: [line("PRC-12", { status: "received" })] } };
    expect((await report(world({ pos: received }))).ok).toBe(false);
  });
});

test("needsMe needs a person, and answers for them", async () => {
  const fake = makeWorld({
    pos: { "PRC-1": { po, lines: [line("PRC-12")] } },
    issues: [issue("PRC-1")],
    cards: [card()],
  });
  const { needsMe } = createExpediterActions(fake.deps);
  expect((await needsMe({})).ok).toBe(false);
  const mine = await needsMe({}, { principal: { accountId: "buyer" } });
  expect(mine).toMatchObject({ ok: true, data: { orders: 1 } });
  expect(JSON.stringify(mine)).toContain("ship date on PRC-12");

  // An order behind issue security: the app reads it, this person may not.
  fake.deps.getIssues = async () => [];
  const hidden = await needsMe({}, { principal: { accountId: "buyer" } });
  expect(hidden).toEqual({ ok: true, data: { orders: 0, sections: [] } });
});
