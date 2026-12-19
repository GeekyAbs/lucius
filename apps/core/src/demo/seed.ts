import {
  DEMO_TEAMS,
  IsoDate,
  IssueKey,
  LineProperty,
  PLAN_LABEL,
  PO_PROJECT_KEY,
  PROCUREMENT_SERVICE_DESK_KEY,
  PROPERTY,
  SeedState,
  type DemoTeam,
  type SimulatorReplyView,
  planKindLabel,
  teamLabel,
} from "@lucius/domain";
import { kestrelWorld, type World } from "@lucius/domain/fixtures";
import type { IssueType, SeedDeps } from "./deps.ts";

export class DemoSeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DemoSeedError";
  }
}

export interface SeedResult {
  suppliers: number;
  pos: number;
  lines: number;
  seededOn: IsoDate;
}

const pickType = (
  types: readonly IssueType[],
  preferred: RegExp,
  { subtask }: { subtask?: boolean } = {},
): IssueType | undefined => {
  const pool = subtask === undefined ? types : types.filter((type) => type.subtask === subtask);
  return pool.find((type) => preferred.test(type.name)) ?? pool[0];
};

/** Prefer a normal task-like type; project templates vary in what they call it. */
export function planIssueType(types: readonly IssueType[]): IssueType | undefined {
  return (
    pickType(types, /\b(task|story|work item)\b/i, { subtask: false }) ??
    pickType(types, /\b(task|story|work item)\b/i)
  );
}

/** Prefer a subtask so the line really is a child of the PO request; next-gen accepts any child. */
export function lineIssueType(types: readonly IssueType[]): IssueType | undefined {
  return (
    pickType(types, /\b(sub-?task|task|work item|question)\b/i, { subtask: true }) ??
    pickType(types, /\b(task|sub-?task|work item|question)\b/i) ??
    types[0]
  );
}

const demoTeams = (world: World): DemoTeam[] =>
  DEMO_TEAMS.filter((team) => (world.teams as readonly string[]).includes(team.name));

/** Links `from` to each target it blocks, skipping links a retry already made. */
const linkMissing = async (deps: SeedDeps, from: string, targets: readonly string[]) => {
  if (targets.length === 0) return;
  const already = new Set(await deps.blockedKeys(from));
  for (const to of targets) {
    if (!already.has(to)) await deps.linkBlocks(from, to);
  }
};

const linkPlan = async (
  deps: SeedDeps,
  planKeys: Readonly<Record<string, string>>,
  item: { ref: string; blocks: readonly string[] },
) => {
  const from = planKeys[item.ref];
  if (!from) return;
  await linkMissing(
    deps,
    from,
    item.blocks.flatMap((ref) => planKeys[ref] ?? []),
  );
};

/** The demo replies as the admin page lists them, with each reply's PO key once it exists. */
const repliesFor = (world: World, poKeys: Readonly<Record<string, string>>): SimulatorReplyView[] =>
  world.replies.map((reply) => ({
    beat: reply.beat,
    poRef: reply.poRef,
    poKey: IssueKey.safeParse(poKeys[reply.poRef]).data ?? null,
    from: reply.from,
    text: reply.text,
  }));

/**
 * Loads Kestrel Robotics into Jira, JSM and Forge storage, dated from the seeding day.
 * A saved SeedState lets a retry pick up after a failed call without duplicating issues.
 */
export async function seedDemoWorld(deps: SeedDeps): Promise<SeedResult> {
  const existing = await deps.getSeedState();
  const seededOn = existing?.seededOn ?? IsoDate.parse(deps.now().toISOString().slice(0, 10));
  const world = kestrelWorld(seededOn);
  const teams = demoTeams(world);
  const lineCount = world.pos.reduce((count, po) => count + po.lines.length, 0);

  // Supplier records, history and teams are plain storage writes, safe to repeat.
  for (const supplier of world.suppliers) {
    await deps.saveSupplier(supplier);
    await deps.saveHistory(
      supplier.id,
      world.history.filter((event) => event.supplierId === supplier.id),
    );
  }
  await deps.saveTeams(teams);

  if (existing?.complete) {
    await deps.saveReplies(repliesFor(world, existing.poKeys));
    return {
      suppliers: world.suppliers.length,
      pos: world.pos.length,
      lines: lineCount,
      seededOn: existing.seededOn,
    };
  }

  // One writer at a time: two admin clicks must not create the same demo world twice.
  // The lock expires, so a crashed load can be retried after the TTL.
  if (!(await deps.claimSeedLock())) {
    throw new DemoSeedError(
      "A demo load is already running. Wait for it to finish, then try again.",
    );
  }
  try {
    return await seedLocked(deps, world, teams, seededOn, existing, lineCount);
  } finally {
    // A failed cleanup must not turn a successful seed into an error; the lock expires anyway.
    await deps.releaseSeedLock().catch((error: unknown) => {
      console.error(
        JSON.stringify({
          event: "demo.lock.release_failed",
          message: error instanceof Error ? error.message : "unknown error",
        }),
      );
    });
  }
}

/** The creating half of the loader; the caller holds the seed lock. */
async function seedLocked(
  deps: SeedDeps,
  world: World,
  teams: DemoTeam[],
  seededOn: IsoDate,
  existing: SeedState | undefined,
  lineCount: number,
): Promise<SeedResult> {
  // A retry may have created an issue whose key was never saved; adopt by summary.
  const reconcile = existing !== undefined;
  let state = existing;
  if (!state) {
    const desk = await deps.findServiceDesk(PROCUREMENT_SERVICE_DESK_KEY);
    if (!desk) {
      throw new DemoSeedError(
        "No Procurement service desk with key PRC was found. Create a Service management space named Procurement with key PRC in Jira, then load the demo data again. A project created with POST /rest/api/3/project has no service desk behind it.",
      );
    }
    const requestTypes = await deps.requestTypes(desk.id);
    const requestType =
      requestTypes.find((type) =>
        /\b(get help|general|something else|request)\b/i.test(type.name),
      ) ?? requestTypes[0];
    if (!requestType) {
      throw new DemoSeedError(
        "The Procurement service desk has no request types. Add a request type in Jira, then load the demo data again.",
      );
    }

    let project = await deps.findProject(PO_PROJECT_KEY);
    if (!project) {
      project = await deps.createProject({
        key: PO_PROJECT_KEY,
        name: "Kestrel Robotics K2",
        description: "Kestrel Robotics K2 warehouse robot build plan (Lucius demo world).",
      });
    }
    state = SeedState.parse({
      complete: false,
      seededOn,
      projectKey: project.key,
      projectId: project.id,
      serviceDeskId: desk.id,
      requestTypeId: requestType.id,
      planKeys: {},
      poKeys: {},
      lineKeys: {},
      versionId: null,
      teams,
    });
    await deps.saveSeedState(state);
  }

  const save = async (next: SeedState) => {
    state = next;
    await deps.saveSeedState(next);
  };

  let versionId = state.versionId;
  if (!versionId) {
    const version =
      (await deps.findVersion(state.projectId, world.release.name)) ??
      (await deps.createVersion({
        projectId: state.projectId,
        name: world.release.name,
        releaseDate: world.release.releaseDate,
      }));
    versionId = version.id;
    await save({ ...state, versionId });
  }

  const planType = planIssueType(await deps.issueTypes(state.projectKey));
  if (!planType) {
    throw new DemoSeedError(
      `The ${state.projectKey} project has no issue types to create build plan items with.`,
    );
  }

  for (const item of world.plan) {
    if (state.planKeys[item.ref]) continue;
    const found = reconcile ? await deps.findIssue(state.projectKey, item.summary) : null;
    const key =
      found ??
      (
        await deps.createIssue({
          projectKey: state.projectKey,
          issueTypeId: planType.id,
          summary: item.summary,
          description: `Kestrel Robotics demo ${item.kind} for the ${item.team} team.`,
          dueDate: item.due,
          labels: [PLAN_LABEL, planKindLabel(item.kind), teamLabel(item.team)],
          fixVersions: [{ id: versionId }],
        })
      ).key;
    await save({
      ...state,
      planKeys: { ...state.planKeys, [item.ref]: IssueKey.parse(key) },
    });
  }
  for (const item of world.plan) await linkPlan(deps, state.planKeys, item);

  const procLineType = lineIssueType(await deps.issueTypes(PROCUREMENT_SERVICE_DESK_KEY));
  if (!procLineType) {
    throw new DemoSeedError(
      `The ${PROCUREMENT_SERVICE_DESK_KEY} project has no issue types to create PO lines with.`,
    );
  }

  // Plan keys are final by now; the snapshot keeps them readable through later saves.
  const planKeys = state.planKeys;
  for (const po of world.pos) {
    let poKey = state.poKeys[po.ref];
    if (!poKey) {
      const summary = `${po.property.poNumber} — ${po.summary}`;
      const found = reconcile ? await deps.findIssue(PROCUREMENT_SERVICE_DESK_KEY, summary) : null;
      const key =
        found ??
        (
          await deps.createRequest({
            serviceDeskId: state.serviceDeskId,
            requestTypeId: state.requestTypeId,
            summary,
            description: `Demo purchase order ${po.property.poNumber} for ${po.summary}. Kestrel Robotics is a fictional company.`,
          })
        ).issueKey;
      poKey = IssueKey.parse(key);
      await save({ ...state, poKeys: { ...state.poKeys, [po.ref]: poKey } });
    }
    // Repeatable: repairs the property after a partial run or a manual edit.
    await deps.setProperty(poKey, PROPERTY.po, po.property);

    for (const line of po.lines) {
      let lineKey = state.lineKeys[line.ref];
      if (!lineKey) {
        const { ref: _, promised, blocks: __, ...rest } = line;
        const property = LineProperty.parse({ ...rest, poKey });
        const summary = `${po.property.poNumber} line ${line.lineNo}: ${line.partNumber} — ${line.description}`;
        const found = reconcile
          ? await deps.findIssue(PROCUREMENT_SERVICE_DESK_KEY, summary)
          : null;
        const key =
          found ??
          (
            await deps.createIssue({
              projectKey: PROCUREMENT_SERVICE_DESK_KEY,
              issueTypeId: procLineType.id,
              parentKey: poKey,
              summary,
              description: `${line.description} (${line.partNumber}), ${line.qtyOrdered} ${line.uom}. Promised ${promised ?? "not set"}.`,
              ...(promised ? { dueDate: promised } : {}),
              labels: ["lucius-line"],
              properties: [{ key: PROPERTY.line, value: property }],
            })
          ).key;
        lineKey = IssueKey.parse(key);
        await save({
          ...state,
          lineKeys: { ...state.lineKeys, [line.ref]: lineKey },
        });
      }
      await linkMissing(
        deps,
        lineKey,
        line.blocks.flatMap((ref) => planKeys[ref] ?? []),
      );
    }
  }

  await deps.saveReplies(repliesFor(world, state.poKeys));
  await save({ ...state, complete: true });
  return {
    suppliers: world.suppliers.length,
    pos: world.pos.length,
    lines: lineCount,
    seededOn: state.seededOn,
  };
}
