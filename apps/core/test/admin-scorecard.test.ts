import { describe, expect, test } from "vite-plus/test";
import {
  IsoDate,
  type HistoryEvent,
  type ScorecardLine,
  type ScorecardResult,
  type SupplierId,
} from "@lucius/domain";
import { kestrelWorld } from "@lucius/domain/fixtures";
import {
  refreshScorecard,
  type ScorecardDeps,
  type ScorecardPage,
} from "../src/admin/scorecard.ts";

const supplier = kestrelWorld(IsoDate.parse("2026-12-20")).suppliers[0]!;

const history: HistoryEvent[] = [
  {
    kind: "promise",
    supplierId: "sup_jadecrest" as SupplierId,
    poNumber: "KR-PO-1",
    lineNo: 1,
    promised: "2026-12-01" as never,
    at: "2026-11-20T00:00:00.000Z" as never,
  },
  {
    kind: "actual",
    supplierId: "sup_jadecrest" as SupplierId,
    poNumber: "KR-PO-1",
    lineNo: 1,
    received: "2026-12-01" as never,
    at: "2026-12-01T00:00:00.000Z" as never,
  },
  {
    kind: "promise",
    supplierId: "sup_jadecrest" as SupplierId,
    poNumber: "KR-PO-1",
    lineNo: 2,
    promised: "2026-12-03" as never,
    at: "2026-11-25T00:00:00.000Z" as never,
  },
  {
    kind: "actual",
    supplierId: "sup_jadecrest" as SupplierId,
    poNumber: "KR-PO-1",
    lineNo: 2,
    received: "2026-12-05" as never,
    at: "2026-12-05T00:00:00.000Z" as never,
  },
  {
    kind: "reply",
    supplierId: "sup_jadecrest" as SupplierId,
    poNumber: "KR-PO-1",
    hours: 12,
    at: "2026-12-02T00:00:00.000Z" as never,
  },
];

const line: ScorecardLine = {
  poKey: "PRC-1",
  supplierId: "sup_jadecrest" as SupplierId,
  status: "confirmed",
  promised: "2026-12-10" as never,
  predicted: "2026-12-14" as never,
};

function fakeScorecardDeps(existing: ScorecardPage | null = null) {
  let savedPage = existing;
  let savedScorecard: ScorecardResult | null = null;
  const created: { spaceId: string; title: string; html: string }[] = [];
  const updated: { pageId: string; version: number; title: string }[] = [];

  const deps: ScorecardDeps = {
    now: () => new Date("2026-12-20T09:00:00Z"),
    listSuppliers: async () => [supplier],
    history: async () => history,
    openLines: async () => [line],
    findSpace: async (key) => (key === "SUP" ? { id: "space-1" } : null),
    savedPage: async () => savedPage,
    pageVersion: async () => 4,
    createPage: async (input) => {
      created.push(input);
      return { pageId: "page-1", pageUrl: "/wiki/spaces/SUP/pages/page-1" };
    },
    updatePage: async (input) => {
      updated.push({ pageId: input.pageId, version: input.version, title: input.title });
      return { pageId: input.pageId, pageUrl: "/wiki/spaces/SUP/pages/page-1" };
    },
    savePage: async (page) => {
      savedPage = page;
    },
    saveScorecard: async (result) => {
      savedScorecard = result;
    },
  };
  return {
    deps,
    created,
    updated,
    get savedPage() {
      return savedPage;
    },
    get savedScorecard() {
      return savedScorecard;
    },
  };
}

describe("scorecard refresh", () => {
  test("scores suppliers and creates the Confluence page for the week", async () => {
    const fake = fakeScorecardDeps();
    const result = await refreshScorecard(fake.deps, "SUP");

    // Sunday 2026-12-20 belongs to the week of Monday 2026-12-14.
    expect(result.weekOf).toBe("2026-12-14");
    expect(result.pageId).toBe("page-1");
    expect(result.suppliers).toEqual([
      expect.objectContaining({
        supplierName: "Jadecrest Motion Co.",
        openPos: 1,
        openLines: 1,
        lateLines: 1,
        onTimeDeliveries: 1,
        lateDeliveries: 1,
        onTimeRate: 0.5,
        medianReplyHours: 12,
      }),
    ]);

    expect(fake.created).toEqual([
      expect.objectContaining({
        spaceId: "space-1",
        title: "Supplier scorecard — week of 2026-12-14",
      }),
    ]);
    expect(fake.created[0]?.html).toContain("Jadecrest Motion Co.");
    expect(fake.savedPage).toEqual({
      pageId: "page-1",
      pageUrl: "/wiki/spaces/SUP/pages/page-1",
    });
    expect(fake.savedScorecard).toEqual(result);
  });

  test("updates the saved page with the next version instead of creating another", async () => {
    const fake = fakeScorecardDeps({ pageId: "page-1", pageUrl: "/wiki/spaces/SUP/pages/page-1" });
    await refreshScorecard(fake.deps, "SUP");

    expect(fake.created).toHaveLength(0);
    expect(fake.updated).toEqual([
      { pageId: "page-1", version: 4, title: "Supplier scorecard — week of 2026-12-14" },
    ]);
  });

  test("names an unknown Confluence space", async () => {
    const fake = fakeScorecardDeps();
    await expect(refreshScorecard(fake.deps, "NOPE")).rejects.toThrow(/NOPE/);
    expect(fake.created).toHaveLength(0);
  });
});
