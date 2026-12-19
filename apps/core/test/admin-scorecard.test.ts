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
const supplierId = supplier.id;

const history: HistoryEvent[] = [
  {
    kind: "promise",
    supplierId,
    poNumber: "KR-PO-1",
    lineNo: 1,
    promised: IsoDate.parse("2026-12-01"),
    at: "2026-11-20T00:00:00.000Z" as never,
  },
  {
    kind: "actual",
    supplierId,
    poNumber: "KR-PO-1",
    lineNo: 1,
    received: IsoDate.parse("2026-12-01"),
    at: "2026-12-01T00:00:00.000Z" as never,
  },
  {
    kind: "promise",
    supplierId,
    poNumber: "KR-PO-1",
    lineNo: 2,
    promised: IsoDate.parse("2026-12-03"),
    at: "2026-11-25T00:00:00.000Z" as never,
  },
  {
    kind: "actual",
    supplierId,
    poNumber: "KR-PO-1",
    lineNo: 2,
    received: IsoDate.parse("2026-12-05"),
    at: "2026-12-05T00:00:00.000Z" as never,
  },
  {
    kind: "reply",
    supplierId,
    poNumber: "KR-PO-1",
    hours: 12,
    at: "2026-12-02T00:00:00.000Z" as never,
  },
];

const line: ScorecardLine = {
  poKey: "PRC-1",
  supplierId: supplierId as SupplierId,
  status: "confirmed",
  promised: IsoDate.parse("2026-12-10"),
  predicted: IsoDate.parse("2026-12-14"),
};

function fakeScorecardDeps(
  existing: ScorecardPage | null = null,
  options: { lockHeld?: boolean; pageVersion?: number | null } = {},
) {
  let savedPage = existing;
  let savedScorecard: ScorecardResult | null = null;
  let releases = 0;
  const created: { spaceId: string; spaceKey: string; title: string; html: string }[] = [];
  const updated: { pageId: string; spaceKey: string; version: number; title: string }[] = [];

  const deps: ScorecardDeps = {
    now: () => new Date("2026-12-20T09:00:00Z"),
    claimLock: async () => options.lockHeld !== true,
    releaseLock: async () => {
      releases += 1;
    },
    listSuppliers: async () => [supplier],
    history: async () => history,
    openLines: async () => [line],
    findSpace: async (key) =>
      key === "SUP" ? { id: "space-1" } : key === "OPS" ? { id: "space-2" } : null,
    savedPage: async () => savedPage,
    pageVersion: async () => (options.pageVersion === undefined ? 4 : options.pageVersion),
    createPage: async (input) => {
      created.push(input);
      return {
        pageId: "page-1",
        pageUrl: `/wiki/spaces/${input.spaceKey}/pages/page-1`,
        spaceKey: input.spaceKey,
      };
    },
    updatePage: async (input) => {
      updated.push({
        pageId: input.pageId,
        spaceKey: input.spaceKey,
        version: input.version,
        title: input.title,
      });
      return {
        pageId: input.pageId,
        pageUrl: `/wiki/spaces/${input.spaceKey}/pages/page-1`,
        spaceKey: input.spaceKey,
      };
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
    get releases() {
      return releases;
    },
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
        supplierName: supplier.name,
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
        spaceKey: "SUP",
        title: "Supplier scorecard — week of 2026-12-14",
      }),
    ]);
    expect(fake.created[0]?.html).toContain(supplier.name);
    expect(fake.savedPage).toEqual({
      pageId: "page-1",
      pageUrl: "/wiki/spaces/SUP/pages/page-1",
      spaceKey: "SUP",
    });
    expect(fake.savedScorecard).toEqual(result);
    expect(fake.releases).toBe(1);
  });

  test("updates the saved page with the next version instead of creating another", async () => {
    const fake = fakeScorecardDeps({
      pageId: "page-1",
      pageUrl: "/wiki/spaces/SUP/pages/page-1",
      spaceKey: "SUP",
    });
    await refreshScorecard(fake.deps, "SUP");

    expect(fake.created).toHaveLength(0);
    expect(fake.updated).toEqual([
      {
        pageId: "page-1",
        spaceKey: "SUP",
        version: 4,
        title: "Supplier scorecard — week of 2026-12-14",
      },
    ]);
    expect(fake.releases).toBe(1);
  });

  test("replaces a saved page that was deleted", async () => {
    const fake = fakeScorecardDeps(
      { pageId: "gone", pageUrl: null, spaceKey: "SUP" },
      { pageVersion: null },
    );
    await refreshScorecard(fake.deps, "SUP");

    expect(fake.updated).toHaveLength(0);
    expect(fake.created).toHaveLength(1);
    expect(fake.savedPage).toMatchObject({ pageId: "page-1", spaceKey: "SUP" });
  });

  test("creates a page in a newly requested space instead of reusing another space's page", async () => {
    const fake = fakeScorecardDeps({
      pageId: "page-1",
      pageUrl: "/wiki/spaces/SUP/pages/page-1",
      spaceKey: "SUP",
    });
    await refreshScorecard(fake.deps, "OPS");

    expect(fake.updated).toHaveLength(0);
    expect(fake.created).toEqual([
      expect.objectContaining({ spaceId: "space-2", spaceKey: "OPS" }),
    ]);
    expect(fake.savedPage).toMatchObject({ spaceKey: "OPS" });
  });

  test("refuses a second refresh while one is running and releases nothing", async () => {
    const fake = fakeScorecardDeps(null, { lockHeld: true });
    await expect(refreshScorecard(fake.deps, "SUP")).rejects.toThrow(/already running/);
    expect(fake.created).toHaveLength(0);
    expect(fake.releases).toBe(0);
  });

  test("names an unknown Confluence space", async () => {
    const fake = fakeScorecardDeps();
    await expect(refreshScorecard(fake.deps, "NOPE")).rejects.toThrow(/NOPE/);
    expect(fake.created).toHaveLength(0);
    expect(fake.releases).toBe(1);
  });
});
