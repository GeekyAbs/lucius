import { describe, expect, test } from "vite-plus/test";
import { SeedState, type HistoryEvent, type Supplier } from "@lucius/domain";
import { kestrelWorld } from "@lucius/domain/fixtures";
import type { SeedDeps } from "../src/demo/deps.ts";
import { demoLoaded, seedWorld, simulatorReplies } from "../src/demo/seed.ts";

const TODAY = SeedState.shape.seededOn.parse("2026-12-20");
const world = kestrelWorld(TODAY);

type NewIssue = Parameters<SeedDeps["createIssue"]>[0];

/** A site where every created issue takes `msPerIssue`. */
function site({ msPerIssue = 0 } = {}) {
  let clock = Date.parse(`${TODAY}T10:00:00Z`);
  let next = 1;
  const made = new Map<string, Partial<NewIssue> & { summary: string }>();
  const s = {
    made,
    state: undefined as SeedState | undefined,
    project: null as { id: string } | null,
    desk: { id: "14" } as { id: string } | null,
    locked: false,
    suppliers: [] as Supplier[],
    history: [] as HistoryEvent[],
    requests: new Map<string, Parameters<SeedDeps["createRequest"]>[0]>(),
    mirrored: 0,
    lookups: 0,
    pos: new Map<string, unknown>(),
    failSave: false,
    add(projectKey: string, issue: Partial<NewIssue> & { summary: string }) {
      clock += msPerIssue;
      const key = `${projectKey}-${next++}`;
      made.set(key, { ...issue, projectKey });
      return key;
    },
  };
  const deps: SeedDeps = {
    now: () => new Date(clock),
    claimLock: async () => !s.locked,
    releaseLock: async () => {},
    getState: async () => s.state,
    async saveState(state) {
      if (s.failSave && Object.keys(state.keys).length > 0) throw new Error("storage is down");
      s.state = SeedState.parse(state);
    },
    async saveSupplier(supplier, history) {
      s.suppliers.push(supplier);
      s.history.push(...history);
    },
    async mirrorSuppliers() {
      s.mirrored += 1;
    },
    findServiceDesk: async () => s.desk,
    plainRequestType: async () => "321",
    findProject: async () => s.project,
    createProject: async () => (s.project = { id: `p${next++}` }),
    ensureVersion: async () => "v1",
    issueTypes: async () => [
      { id: "1", name: "Epic", subtask: false },
      { id: "2", name: "Task", subtask: false },
      { id: "3", name: "Sub-task", subtask: true },
    ],
    async findIssue(projectKey, summary) {
      s.lookups += 1;
      return (
        [...made].find(([, i]) => i.projectKey === projectKey && i.summary === summary)?.[0] ?? null
      );
    },
    createIssue: async (issue) => s.add(issue.projectKey, issue),
    async linkBlocks(key, blocks) {
      const issue = made.get(key);
      if (issue) made.set(key, { ...issue, blocks });
    },
    async createRequest(input) {
      const key = s.add("PRC", { summary: input.summary });
      s.requests.set(key, input);
      return key;
    },
    async savePo(key, po) {
      s.pos.set(key, po);
    },
  };
  return { s, deps };
}

async function loadAll(deps: SeedDeps) {
  let calls = 0;
  let progress;
  do {
    progress = await seedWorld(deps);
    calls += 1;
  } while (!progress.done && calls < 100);
  return { calls, progress };
}

describe("seedWorld", () => {
  test("creates the plan, the orders and their lines, each linked to the work it blocks", async () => {
    const { s, deps } = site();
    const { calls, progress } = await loadAll(deps);

    expect(calls).toBe(1);
    expect(progress).toEqual({ done: true, created: 54, total: 54, seededOn: TODAY });
    expect(s.suppliers).toHaveLength(6);
    expect(s.history).toHaveLength(world.history.length);
    expect(s.pos.size).toBe(14);
    expect(s.mirrored).toBe(1);

    const keys = s.state?.keys ?? {};
    expect(s.requests.get(keys["po-jc-1"] ?? "")).toEqual({
      deskId: "14",
      typeId: "321",
      summary: "KR-PO-2041: Motor controllers for EVT",
      description: expect.stringContaining("KR-PO-2041"),
    });
    const line = s.made.get(keys["po-jc-1-l1"] ?? "");
    expect(line).toMatchObject({
      projectKey: "PRC",
      typeId: "3",
      parentKey: keys["po-jc-1"],
      dueDate: "2026-12-23",
      blocks: [keys["motor-bringup"]],
      line: { partNumber: "MC-400", poKey: keys["po-jc-1"] },
    });
    expect(s.made.get(keys["motor-bringup"] ?? "")).toMatchObject({
      typeId: "2",
      blocks: [keys["evt"]],
      labels: ["lucius-kind-task", "lucius-team-electrical"],
    });
  });

  test("hands back before the resolver limit and finishes over several calls", async () => {
    const { s, deps } = site({ msPerIssue: 1000 });
    const first = await seedWorld(deps);
    expect(first).toMatchObject({ done: false, created: 14, total: 54 });
    expect(demoLoaded(s.state)).toBe(false);

    const { progress } = await loadAll(deps);
    expect(progress.done).toBe(true);
    expect(demoLoaded(s.state)).toBe(true);
    expect(s.made.size).toBe(54);
    // One look per call for an issue an interrupted call may have left, not one per issue.
    expect(s.lookups).toBeLessThan(5);
    expect(s.suppliers).toHaveLength(6);
  });

  test("picks up an issue whose key was never saved", async () => {
    const { s, deps } = site();
    s.failSave = true;
    await expect(seedWorld(deps)).rejects.toThrow("storage is down");
    s.failSave = false;
    await loadAll(deps);
    expect(s.made.size).toBe(54);
  });

  test("a second load changes nothing, so supplier settings and history stay", async () => {
    const { s, deps } = site();
    await loadAll(deps);
    await loadAll(deps);
    expect(s.made.size).toBe(54);
    expect(s.suppliers).toHaveLength(6);
    expect(s.history).toHaveLength(world.history.length);
  });

  test("starts over when the build space was deleted", async () => {
    const { s, deps } = site();
    await loadAll(deps);
    const before = s.state?.projectId;
    s.project = null;
    s.made.clear();
    await loadAll(deps);
    expect(s.state?.projectId).not.toBe(before);
    expect(s.made.size).toBe(54);
  });

  test("says what to do without a procurement space, and runs once at a time", async () => {
    const { s, deps } = site();
    s.desk = null;
    await expect(seedWorld(deps)).rejects.toThrow("key PRC");
    s.locked = true;
    await expect(seedWorld(deps)).rejects.toThrow("already loading");
    expect(s.made.size).toBe(0);
  });
});

test("plan items come after the work they block", () => {
  const seen = new Set<string>();
  for (const { ref, blocks } of world.plan) {
    expect(blocks.filter((to) => !seen.has(to))).toEqual([]);
    seen.add(ref);
  }
});

test("simulator replies point at the seeded requests", async () => {
  const { s, deps } = site();
  expect(simulatorReplies(undefined, TODAY).every(({ poKey }) => poKey === null)).toBe(true);
  await loadAll(deps);
  const replies = simulatorReplies(s.state, TODAY);
  expect(replies).toHaveLength(7);
  expect(replies[0]).toMatchObject({
    beat: "customs partial",
    poNumber: "KR-PO-2041",
    poKey: s.state?.keys["po-jc-1"],
  });
});
