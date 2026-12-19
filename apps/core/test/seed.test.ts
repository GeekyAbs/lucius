import { describe, expect, test } from "vite-plus/test";
import {
  PLAN_LABEL,
  PROPERTY,
  SeedState,
  type DemoTeam,
  type HistoryEvent,
  type IsoDate,
  type Supplier,
  type SupplierId,
  planKindLabel,
  teamLabel,
} from "@lucius/domain";
import { kestrelWorld } from "@lucius/domain/fixtures";
import type { CreateSeedIssue, IssueType, SeedDeps } from "../src/demo/deps.ts";
import { DemoSeedError, lineIssueType, planIssueType, seedDemoWorld } from "../src/demo/seed.ts";

interface FakeOptions {
  desk?: boolean;
  existingProject?: { id: string; key: string } | null;
  planTypes?: IssueType[];
  procTypes?: IssueType[];
  failRequestAtCall?: number | null;
  failSaveStateAtCall?: number | null;
  lockHeld?: boolean;
  releaseFails?: boolean;
  existingVersion?: { id: string } | null;
}

function fakeSeedDeps(options: FakeOptions = {}) {
  const today = "2026-12-19";
  let state: SeedState | undefined;
  const suppliers = new Map<string, Supplier>();
  const history = new Map<string, HistoryEvent[]>();
  let teams: DemoTeam[] = [];
  const projects: { key: string; name: string; description: string }[] = [];
  let project = options.existingProject ?? null;
  const versions: { id: string; projectId: string; name: string; releaseDate: IsoDate }[] = [];
  const issues = new Map<string, CreateSeedIssue & { id: string; key: string }>();
  const requests: { key: string; summary: string; description: string }[] = [];
  const properties: { issueKey: string; key: string; value: unknown }[] = [];
  const links: { blocking: string; blocked: string }[] = [];
  const replies: {
    beat: string;
    poRef: string;
    poKey: string | null;
    from: string;
    text: string;
  }[] = [];
  let planCounter = 0;
  let requestCounter = 0;
  let lineCounter = 0;
  let requestCalls = 0;
  let saveCalls = 0;
  let now = new Date(`${today}T10:00:00Z`);

  const deps: SeedDeps = {
    now: () => now,
    getSeedState: async () => (state ? structuredClone(state) : undefined),
    saveSeedState: async (next) => {
      saveCalls += 1;
      if (options.failSaveStateAtCall === saveCalls) throw new Error("storage is unavailable");
      state = SeedState.parse(next);
    },
    claimSeedLock: async () => options.lockHeld !== true,
    releaseSeedLock: async () => {
      if (options.releaseFails) throw new Error("delete failed");
    },
    findIssue: async (projectKey, summary) => {
      for (const issue of issues.values()) {
        if (issue.projectKey === projectKey && issue.summary === summary) return issue.key;
      }
      if (projectKey !== "PRC") return null;
      return requests.find((entry) => entry.summary === summary)?.key ?? null;
    },
    saveSupplier: async (supplier) => {
      suppliers.set(supplier.id, supplier);
    },
    saveHistory: async (id, events) => {
      history.set(id, events);
    },
    saveTeams: async (next) => {
      teams = next;
    },
    saveReplies: async (next) => {
      replies.splice(0, replies.length, ...next);
    },
    findProject: async (key) => (project?.key === key ? project : null),
    createProject: async (input) => {
      projects.push(input);
      project = { id: "10042", key: input.key };
      return project;
    },
    findVersion: async (projectId, name) =>
      versions.find((v) => v.projectId === projectId && v.name === name) ??
      options.existingVersion ??
      null,
    createVersion: async (input) => {
      const created = { id: "20001", ...input };
      versions.push(created);
      return { id: created.id };
    },
    issueTypes: async (projectKey) => {
      if (projectKey === "K2") {
        return (
          options.planTypes ?? [
            { id: "1", name: "Sub-task", subtask: true },
            { id: "2", name: "Task", subtask: false },
          ]
        );
      }
      return (
        options.procTypes ?? [
          { id: "10", name: "Task", subtask: false },
          { id: "11", name: "Sub-task", subtask: true },
          { id: "12", name: "Service Request", subtask: false },
        ]
      );
    },
    createIssue: async (input) => {
      const key = input.projectKey === "K2" ? `K2-${++planCounter}` : `PRC-${100 + ++lineCounter}`;
      issues.set(key, { ...input, id: `id-${key}`, key });
      return { id: `id-${key}`, key };
    },
    linkBlocks: async (blocking, blocked) => {
      links.push({ blocking, blocked });
    },
    blockedKeys: async (blocking) =>
      links.filter((link) => link.blocking === blocking).map((link) => link.blocked),
    findServiceDesk: async (key) =>
      options.desk === false ? null : key === "PRC" ? { id: "55", projectKey: "PRC" } : null,
    requestTypes: async () => [
      { id: "77", name: "Get help" },
      { id: "78", name: "Ask a question" },
    ],
    createRequest: async (input) => {
      requestCalls += 1;
      if (options.failRequestAtCall !== null && requestCalls === options.failRequestAtCall) {
        throw new Error("JSM is unavailable");
      }
      const key = `PRC-${++requestCounter}`;
      requests.push({
        key,
        summary: input.summary,
        description: input.description,
      });
      return { issueKey: key };
    },
    setProperty: async (issueKey, key, value) => {
      properties.push({ issueKey, key, value });
    },
  };

  return {
    deps,
    suppliers,
    history,
    get teams() {
      return teams;
    },
    projects,
    versions,
    issues,
    requests,
    properties,
    links,
    replies,
    get state() {
      return state;
    },
    setNow(date: string) {
      now = new Date(`${date}T10:00:00Z`);
    },
    setFailRequestAtCall(call: number | null) {
      options.failRequestAtCall = call;
      requestCalls = call === null ? 0 : call - 1;
    },
  };
}

describe("demo seeder", () => {
  test("loads Kestrel into K2, the Procurement service desk and storage", async () => {
    const world = kestrelWorld("2026-12-19" as IsoDate);
    const fake = fakeSeedDeps();
    const result = await seedDemoWorld(fake.deps);

    expect(result).toEqual({ suppliers: 6, pos: 14, lines: 30, seededOn: "2026-12-19" });
    expect(fake.projects).toEqual([
      expect.objectContaining({
        key: "K2",
        name: "Kestrel Robotics K2",
      }),
    ]);
    expect(fake.versions).toEqual([
      {
        id: "20001",
        projectId: "10042",
        name: "1.0",
        releaseDate: world.release.releaseDate,
      },
    ]);
    expect(fake.requests).toHaveLength(14);
    expect(fake.requests[0]?.summary).toBe("KR-PO-2041 — Motor controllers for EVT");

    const planIssues = [...fake.issues.values()].filter((i) => i.projectKey === "K2");
    expect(planIssues).toHaveLength(world.plan.length);
    expect(planIssues[0]?.dueDate).toBe(world.plan[0]?.due);
    expect(planIssues[0]?.labels).toEqual([
      PLAN_LABEL,
      planKindLabel("milestone"),
      teamLabel("Electrical"),
    ]);
    expect(planIssues.find((i) => i.summary === "Thermal chamber run")?.labels).toContain(
      "lucius-kind-test",
    );
    // Every plan item is in the release the loader created.
    expect(planIssues.every((i) => i.fixVersions?.[0]?.id === "20001")).toBe(true);

    const lineIssues = [...fake.issues.values()].filter((i) => i.parentKey);
    expect(lineIssues).toHaveLength(30);
    expect(lineIssues.every((i) => i.issueTypeId === "11")).toBe(true);
    const firstLine = lineIssues.find(
      (i) => i.summary === "KR-PO-2041 line 1: MC-400 — Drive motor controller, 48 V",
    );
    expect(firstLine).toBeDefined();
    expect(firstLine?.dueDate).toBe(world.pos[0]?.lines[0]?.promised);
    const lineProp = firstLine?.properties?.[0];
    expect(lineProp?.key).toBe(PROPERTY.line);
    expect(lineProp?.value).toMatchObject({
      poKey: "PRC-1",
      lineNo: 1,
      partNumber: "MC-400",
      status: "pending",
    });
    expect(lineProp?.value).not.toHaveProperty("promised");
    expect(lineProp?.value).not.toHaveProperty("blocks");

    for (const po of world.pos) {
      const key = fake.state?.poKeys[po.ref];
      expect(key).toBeTruthy();
      expect(fake.properties.some((p) => p.issueKey === key && p.key === PROPERTY.po)).toBe(true);
    }

    expect(fake.suppliers.size).toBe(6);
    expect(fake.history.get("sup_jadecrest" as SupplierId)).toHaveLength(27);
    expect(fake.teams.map((team) => team.name)).toEqual(["Mechanical", "Electrical", "Supply"]);

    // Plan links point at the blocked target; line links point at the blocked build item.
    const evt = fake.state?.planKeys["evt"];
    const motor = fake.state?.planKeys["motor-bringup"];
    expect(fake.links).toContainEqual({ blocking: motor, blocked: evt });
    const poLine = fake.state?.poKeys["po-jc-1"];
    expect(poLine).toBe("PRC-1");
    expect(fake.links).toContainEqual({
      blocking: fake.state?.lineKeys["po-jc-1-l1"],
      blocked: motor,
    });

    expect(fake.state?.complete).toBe(true);
    expect(fake.state?.projectId).toBe("10042");
    expect(fake.state?.serviceDeskId).toBe("55");
    expect(fake.state?.requestTypeId).toBe("77");
    expect(fake.state?.versionId).toBe("20001");

    // The simulator library is stored with each reply's own PO key.
    expect(fake.replies).toHaveLength(world.replies.length);
    for (const reply of fake.replies) {
      expect(reply.poKey).toBe(fake.state?.poKeys[reply.poRef]);
      expect(reply.poKey).not.toBeNull();
    }
  });

  test("refuses a second load while one is running", async () => {
    const fake = fakeSeedDeps({ lockHeld: true });
    await expect(seedDemoWorld(fake.deps)).rejects.toThrow(/already running/);
    expect(fake.issues.size).toBe(0);
    expect(fake.requests).toHaveLength(0);
    expect(fake.state).toBeUndefined();
  });

  test("a retry adopts an issue created before its key was saved", async () => {
    // Third save: the first plan issue was created, but its key never reached SeedState.
    const fake = fakeSeedDeps({ failSaveStateAtCall: 3 });
    await expect(seedDemoWorld(fake.deps)).rejects.toThrow("storage is unavailable");
    expect([...fake.issues.values()].filter((i) => i.projectKey === "K2")).toHaveLength(1);
    expect(fake.state?.planKeys).toEqual({});

    const result = await seedDemoWorld(fake.deps);
    expect(result).toEqual({ suppliers: 6, pos: 14, lines: 30, seededOn: "2026-12-19" });
    expect([...fake.issues.values()].filter((i) => i.projectKey === "K2")).toHaveLength(10);
    expect(fake.state?.complete).toBe(true);

    // A retry never replays a Blocks link it already made.
    const pairs = fake.links.map((link) => `${link.blocking}->${link.blocked}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  test("a completed seed is a no-op on a later day", async () => {
    const fake = fakeSeedDeps();
    await seedDemoWorld(fake.deps);
    const issueCount = fake.issues.size;
    const requestCount = fake.requests.length;
    const linkCount = fake.links.length;

    fake.setNow("2026-12-25");
    const again = await seedDemoWorld(fake.deps);
    expect(again.seededOn).toBe("2026-12-19");
    expect(fake.issues.size).toBe(issueCount);
    expect(fake.requests).toHaveLength(requestCount);
    expect(fake.links).toHaveLength(linkCount);
    expect(fake.state?.seededOn).toBe("2026-12-19");
  });

  test("a failed seed resumes from SeedState without duplicating issues", async () => {
    const fake = fakeSeedDeps({ failRequestAtCall: 5 });
    await expect(seedDemoWorld(fake.deps)).rejects.toThrow("JSM is unavailable");
    expect(fake.state?.complete).toBe(false);
    expect(fake.requests).toHaveLength(4);
    expect(fake.issues.size).toBe(10 + 2 + 2 + 1 + 2); // plan plus lines of first 4 POs
    const planKeys = fake.state?.planKeys;

    fake.setFailRequestAtCall(null);
    const result = await seedDemoWorld(fake.deps);
    expect(result).toEqual({ suppliers: 6, pos: 14, lines: 30, seededOn: "2026-12-19" });
    expect(fake.requests).toHaveLength(14);
    expect(fake.state?.planKeys).toEqual(planKeys);
    expect([...fake.issues.values()].filter((i) => i.projectKey === "K2")).toHaveLength(10);
    expect([...fake.issues.values()].filter((i) => i.parentKey)).toHaveLength(30);
    expect(fake.state?.complete).toBe(true);
  });

  test("a failed lock cleanup does not fail a finished seed", async () => {
    const fake = fakeSeedDeps({ releaseFails: true });
    const result = await seedDemoWorld(fake.deps);
    expect(result).toEqual({ suppliers: 6, pos: 14, lines: 30, seededOn: "2026-12-19" });
    expect(fake.state?.complete).toBe(true);
  });

  test("needs the Procurement service desk before it creates anything", async () => {
    const fake = fakeSeedDeps({ desk: false });
    await expect(seedDemoWorld(fake.deps)).rejects.toBeInstanceOf(DemoSeedError);
    await expect(seedDemoWorld(fake.deps)).rejects.toThrow(/PRC/);
    expect(fake.projects).toHaveLength(0);
    expect(fake.issues.size).toBe(0);
    expect(fake.state).toBeUndefined();
  });

  test("adopts an existing K2 project and version", async () => {
    const fake = fakeSeedDeps({
      existingProject: { id: "777", key: "K2" },
      existingVersion: { id: "888" },
    });
    await seedDemoWorld(fake.deps);
    expect(fake.projects).toHaveLength(0);
    expect(fake.versions).toHaveLength(0);
    expect(fake.state?.projectId).toBe("777");
    expect(fake.state?.versionId).toBe("888");
  });

  test("picks createable issue types by preference", () => {
    expect(
      planIssueType([
        { id: "1", name: "Sub-task", subtask: true },
        { id: "2", name: "Bug", subtask: false },
        { id: "3", name: "Story", subtask: false },
      ])?.id,
    ).toBe("3");
    expect(
      lineIssueType([
        { id: "10", name: "Task", subtask: false },
        { id: "11", name: "Sub-task", subtask: true },
      ])?.id,
    ).toBe("11");
    expect(lineIssueType([{ id: "10", name: "Service Request", subtask: false }])?.id).toBe("10");
  });
});
