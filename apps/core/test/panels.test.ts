import { describe, expect, test } from "vite-plus/test";
import {
  BuildAsk,
  ChaseState,
  IsoDate,
  NEW_CHASE,
  PROPERTY,
  ReviewCard,
  type HistoryEvent,
  type Supplier,
} from "@lucius/domain";
import { kestrelWorld } from "@lucius/domain/fixtures";
import type { JiraIssue } from "../src/jira/client.ts";
import { getBoard, getBuildPanel, getPoPanel, type PanelDeps } from "../src/panels/views.ts";

const { suppliers } = kestrelWorld(IsoDate.parse("2026-12-21"));
const jadecrest = suppliers.find(({ id }) => id === "sup_jadecrest")!;

const blocks = (...keys: string[]) =>
  keys.map((key) => ({ id: `l-${key}`, type: { name: "Blocks" }, outwardIssue: { key } }));
const blockedBy = (...keys: string[]) =>
  keys.map((key) => ({ id: `r-${key}`, type: { name: "Blocks" }, inwardIssue: { key } }));
const lineProperty = (key: string, overrides: Record<string, unknown> = {}) => ({
  poKey: "PRC-3",
  lineNo: Number(key.split("-")[1]) - 3,
  partNumber: `MC-${key}`,
  description: "Motor controller",
  qtyOrdered: 60,
  qtyConfirmed: null,
  uom: "ea",
  unitPrice: { amountMinor: 100, currency: "USD" },
  predicted: "2026-12-28",
  status: "pending",
  ...overrides,
});

/** A small Kestrel: PO PRC-3 with two lines, both holding up bring-up K2-4 before EVT K2-1. */
function world(options: { hidden?: string[] } = {}) {
  const issues: JiraIssue[] = [
    {
      id: "103",
      key: "PRC-3",
      fields: { summary: "KR-PO-2041", subtasks: [{ key: "PRC-4" }, { key: "PRC-5" }] },
      properties: {
        [PROPERTY.po]: {
          poNumber: "KR-PO-2041",
          supplierId: "sup_jadecrest",
          currency: "USD",
          orderedOn: "2026-11-21",
        },
      },
    },
    {
      id: "104",
      key: "PRC-4",
      fields: { duedate: "2026-12-24", parent: { key: "PRC-3" }, issuelinks: blocks("K2-4") },
      properties: { [PROPERTY.line]: lineProperty("PRC-4") },
    },
    {
      id: "105",
      key: "PRC-5",
      fields: { duedate: "2026-12-22", parent: { key: "PRC-3" }, issuelinks: blocks("K2-4") },
      properties: { [PROPERTY.line]: lineProperty("PRC-5", { predicted: null }) },
    },
    {
      id: "204",
      key: "K2-4",
      fields: {
        summary: "Drive motor bring-up",
        duedate: "2026-12-26",
        assignee: { accountId: "a1", displayName: "Ines" },
        issuelinks: [...blocks("K2-1"), ...blockedBy("PRC-4", "PRC-5")],
      },
    },
    {
      id: "201",
      key: "K2-1",
      fields: {
        summary: "EVT build",
        duedate: "2026-12-29",
        labels: ["lucius-kind-milestone"],
        issuelinks: blockedBy("K2-4"),
      },
    },
  ].filter(({ key }) => !options.hidden?.includes(key));
  const byKey = new Map(issues.map((issue) => [issue.key, issue]));
  const card = ReviewCard.parse({
    id: "PRC-3:9:1",
    poKey: "PRC-3",
    commentId: "9",
    change: {
      lineKey: "PRC-5",
      kind: "price",
      value: { amountMinor: 120, currency: "USD" },
      evidence: "now 1.20",
      confidence: 0.9,
    },
    reasons: ["price changes need a buyer"],
    status: "open",
    createdAt: "2026-12-20T10:00:00Z",
  });
  const ask = BuildAsk.parse({
    poKey: "PRC-3",
    lineKey: "PRC-4",
    playbook: "expedite",
    askFor: "2026-12-22",
    because: { key: "K2-4", from: "2026-12-30", to: "2026-12-26" },
    status: "open",
    createdAt: "2026-12-20T10:00:00Z",
  });
  const asked: string[] = [];
  const deps: PanelDeps = {
    async search(jql, max) {
      asked.push(jql);
      const found = issues.filter((issue) => issue.properties?.[PROPERTY.line]);
      return { issues: found.slice(0, max), isLast: true, truncated: false };
    },
    getIssues: async (keys) => keys.flatMap((key) => byKey.get(key) ?? []),
    getSupplier: async (id) => suppliers.find((supplier) => supplier.id === id) as Supplier,
    getHistory: async () => [] as HistoryEvent[],
    openCards: async (poKey) => (poKey === "PRC-3" ? [card] : []),
    marker: async () => null,
    getChase: async () =>
      ChaseState.parse({ ...NEW_CHASE, lastChasedAt: "2026-12-20T09:00:00Z", unanswered: 2 }),
    getAsks: async () => [ask],
    canEdit: async (id) => id === "103",
  };
  return { deps, asked, card, ask };
}

describe("getPoPanel", () => {
  test("the order's lines, worst first, with what to decide and how it was chased", async () => {
    const { deps, card, ask } = world();
    const panel = await getPoPanel(deps, { poKey: "PRC-3" });
    expect(panel.parts.map(({ line, risk }) => [line.key, risk.level, risk.margin])).toEqual([
      ["PRC-4", "late", -2],
      ["PRC-5", "fits", 4],
    ]);
    expect(panel.parts[0]!.chain.map(({ key }) => key)).toEqual(["K2-4", "K2-1"]);
    expect(panel).toMatchObject({
      supplier: { name: jadecrest.name },
      cards: [card],
      asks: [ask],
      chase: { unanswered: 2 },
      connect: null,
      alternates: ["Quillbridge Components"],
      canEdit: true,
    });
  });

  test("refuses an issue that is not an order", async () => {
    const { deps } = world();
    await expect(getPoPanel(deps, { poKey: "K2-4" })).rejects.toThrow("not a Lucius purchase");
  });
});

describe("getBuildPanel", () => {
  test("walks back from a milestone to every part it waits on", async () => {
    const { deps } = world();
    const panel = await getBuildPanel(deps, { issueKey: "K2-1" });
    expect(panel.item).toMatchObject({ key: "K2-1", kind: "milestone", due: "2026-12-29" });
    expect(panel.parts.map(({ line }) => line.key)).toEqual(["PRC-4", "PRC-5"]);
    expect(panel.parts[0]!.chain.map(({ key }) => key)).toEqual(["K2-4", "K2-1"]);
  });

  test("shows nothing the person cannot open", async () => {
    const { deps } = world({ hidden: ["K2-1"] });
    expect(await getBuildPanel(deps, { issueKey: "K2-1" })).toEqual({
      item: null,
      parts: [],
      truncated: false,
    });
  });

  test("work nothing is ordered for has no parts", async () => {
    const { deps } = world({ hidden: ["PRC-4", "PRC-5"] });
    expect((await getBuildPanel(deps, { issueKey: "K2-1" })).parts).toEqual([]);
  });
});

test("getBoard lists every open part, what waits for a buyer, and each supplier", async () => {
  const { deps, card } = world();
  const board = await getBoard(deps, { projectKey: null });
  expect(board.parts).toHaveLength(2);
  expect(board.cards).toEqual([card]);
  expect(board.suppliers).toEqual([
    expect.objectContaining({ id: "sup_jadecrest", openLines: 2, lateLines: 1, drift: null }),
  ]);
});

test("a card that names no line shows only where every line it could be about is listed", async () => {
  const { deps, card } = world();
  const unnamed = { ...card, change: { ...card.change, orLines: ["PRC-4"] } } as ReviewCard;
  // PRC-5 holds up nothing in K2, so K2's board does not list it.
  const apart: PanelDeps = {
    ...deps,
    search: async (...args) => {
      const page = await deps.search(...args);
      const issues = page.issues.map((issue) =>
        issue.key === "PRC-5" ? { ...issue, fields: { ...issue.fields, issuelinks: [] } } : issue,
      );
      return { ...page, issues };
    },
  };
  const cardsOn = async (projectKey: string, from: PanelDeps) =>
    (await getBoard({ ...from, openCards: async () => [unnamed] }, { projectKey })).cards;
  expect(await cardsOn("K2", deps)).toEqual([unnamed]);
  expect(await cardsOn("K2", apart)).toEqual([]);
  expect(await cardsOn("PRC", apart)).toEqual([unnamed]);
});
