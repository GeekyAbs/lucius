import {
  IsoDate,
  IssueKey,
  LineProperty,
  PLAN_PROJECT_KEY,
  PROCUREMENT_KEY,
  planKindLabel,
  teamLabel,
  type SeedProgress,
  type SeedState,
  type SimulatorReplyView,
} from "@lucius/domain";
import { kestrelWorld, type World } from "@lucius/domain/fixtures";
import type { IssueType, SeedDeps } from "./deps.ts";

/** Resolvers stop at 25 seconds, so a call hands back well before that and the page calls again. */
const BUDGET_MS = 14_000;

/** One Jira issue to create. Order matters: an issue links to the work it blocks, so that comes first. */
interface Step {
  ref: string;
  projectKey: string;
  summary: string;
  create(): Promise<string>;
  /** Runs on a found issue as well as a new one. */
  complete?(key: string): Promise<void>;
}

/**
 * Loads Kestrel Robotics into Jira and Forge storage, dated from the day of the first call.
 * Does as much as fits in one resolver call; call again until `done`.
 */
export async function seedWorld(deps: SeedDeps): Promise<SeedProgress> {
  if (!(await deps.claimLock())) {
    throw new Error("The demo data is already loading. Try again in a minute.");
  }
  try {
    return await load(deps);
  } finally {
    await deps.releaseLock();
  }
}

async function load(deps: SeedDeps): Promise<SeedProgress> {
  const stopAt = deps.now().getTime() + BUDGET_MS;
  const desk = await deps.findServiceDesk(PROCUREMENT_KEY);
  if (!desk) {
    throw new Error(
      `Create a service space with the key ${PROCUREMENT_KEY} first. Setup step 1 says how.`,
    );
  }

  const project = await deps.findProject(PLAN_PROJECT_KEY);
  const saved = await deps.getState();
  // A deleted build space takes its issues with it, so what was saved about them is void.
  const resumed = saved !== undefined && saved.projectId === project?.id;
  let state = resumed ? saved : await start(deps, project);

  const world = kestrelWorld(state.seededOn);
  const keyOf = (ref: string) => state.keys[ref];
  const steps = await planSteps(deps, { world, desk, versionId: state.versionId, keyOf });
  const progress = (): SeedProgress => {
    const created = steps.filter(({ ref }) => keyOf(ref)).length;
    const { seededOn } = state;
    return { done: created === steps.length, created, total: steps.length, seededOn };
  };

  // Only the first missing issue can exist already: a call that died between Jira and storage.
  let maybeCreated = resumed;
  for (const step of steps) {
    if (keyOf(step.ref)) continue;
    if (deps.now().getTime() >= stopAt) return progress();
    const found = maybeCreated ? await deps.findIssue(step.projectKey, step.summary) : null;
    maybeCreated = false;
    const key = found ?? (await step.create());
    await step.complete?.(key);
    state = { ...state, keys: { ...state.keys, [step.ref]: IssueKey.parse(key) } };
    await deps.saveState(state);
  }
  await deps.mirrorSuppliers(PROCUREMENT_KEY);
  return progress();
}

async function start(deps: SeedDeps, existing: { id: string } | null): Promise<SeedState> {
  const seededOn = IsoDate.parse(deps.now().toISOString().slice(0, 10));
  const world = kestrelWorld(seededOn);
  const project =
    existing ?? (await deps.createProject({ key: PLAN_PROJECT_KEY, name: "Kestrel Robotics K2" }));
  const versionId = await deps.ensureVersion(project.id, world.release);
  for (const supplier of world.suppliers) {
    const history = world.history.filter(({ supplierId }) => supplierId === supplier.id);
    await deps.saveSupplier(supplier, history);
  }
  const state = { seededOn, projectId: project.id, versionId, keys: {} };
  await deps.saveState(state);
  return state;
}

async function planSteps(
  deps: SeedDeps,
  {
    world,
    desk,
    versionId,
    keyOf,
  }: {
    world: World;
    desk: { id: string };
    versionId: string;
    keyOf: (ref: string) => string | undefined;
  },
): Promise<Step[]> {
  const [planTypes, lineTypes, requestTypeId] = await Promise.all([
    deps.issueTypes(PLAN_PROJECT_KEY),
    deps.issueTypes(PROCUREMENT_KEY),
    deps.plainRequestType(desk.id),
  ]);
  const taskType = need(
    planTypes.find(({ name }) => name === "Task") ?? planTypes.find(isPlain),
    `${PLAN_PROJECT_KEY} has no work type for build tasks.`,
  );
  const lineType = need(
    lineTypes.find(({ subtask }) => subtask),
    `${PROCUREMENT_KEY} has no sub-task work type, which purchase order lines need.`,
  );
  const requestType = need(
    requestTypeId,
    `${PROCUREMENT_KEY} has no request type that asks only for a summary and description.`,
  );
  const blocked = (refs: readonly string[]) =>
    refs.map((ref) => need(keyOf(ref), `The demo plan item ${ref} is missing.`));

  const items = world.plan.map((item): Step => ({
    ref: item.ref,
    projectKey: PLAN_PROJECT_KEY,
    summary: item.summary,
    create: () =>
      deps.createIssue({
        projectKey: PLAN_PROJECT_KEY,
        typeId: taskType.id,
        summary: item.summary,
        dueDate: item.due,
        labels: [planKindLabel(item.kind), teamLabel(item.team)],
        versionId,
        blocks: [],
      }),
    // Business spaces have no link field on their create screen, and Jira drops it without an error.
    complete: (key) => deps.linkBlocks(key, blocked(item.blocks)),
  }));

  const orders = world.pos.flatMap((po): Step[] => {
    const { poNumber } = po.property;
    const request = `${poNumber}: ${po.summary}`;
    return [
      {
        ref: po.ref,
        projectKey: PROCUREMENT_KEY,
        summary: request,
        create: () =>
          deps.createRequest({
            deskId: desk.id,
            typeId: requestType,
            summary: request,
            description: `Purchase order ${poNumber}. Lucius demo data: Kestrel Robotics is fictional.`,
          }),
        complete: (key) => deps.savePo(key, po.property),
      },
      ...po.lines.map(({ ref, promised, blocks, ...line }): Step => {
        const summary = `${poNumber} line ${line.lineNo}: ${line.partNumber}, ${line.description}`;
        return {
          ref,
          projectKey: PROCUREMENT_KEY,
          summary,
          create: () => {
            const poKey = IssueKey.parse(keyOf(po.ref));
            return deps.createIssue({
              projectKey: PROCUREMENT_KEY,
              typeId: lineType.id,
              summary,
              parentKey: poKey,
              dueDate: promised,
              line: LineProperty.parse({ ...line, poKey }),
              blocks: blocked(blocks),
            });
          },
        };
      }),
    ];
  });
  return [...items, ...orders];
}

const isPlain = ({ subtask, name }: IssueType) => !subtask && name !== "Epic";

function need<T>(value: T | null | undefined, problem: string): T {
  if (value === null || value === undefined) throw new Error(problem);
  return value;
}

/** Whether a load has run to the end on this site. */
export function demoLoaded(state: SeedState | undefined): boolean {
  if (!state) return false;
  const { plan: items, pos } = kestrelWorld(state.seededOn);
  const refs = [...items, ...pos, ...pos.flatMap(({ lines }) => lines)].map(({ ref }) => ref);
  return refs.every((ref) => state.keys[ref]);
}

/** The reply library for the supplier simulator, pointing at the seeded requests when there are any. */
export function simulatorReplies(
  state: SeedState | undefined,
  today: IsoDate,
): SimulatorReplyView[] {
  const world = kestrelWorld(state?.seededOn ?? today);
  const numbers = new Map(world.pos.map(({ ref, property }) => [ref, property.poNumber]));
  return world.replies.map(({ beat, poRef, from, text }) => ({
    beat,
    poNumber: numbers.get(poRef) ?? poRef,
    poKey: state?.keys[poRef] ?? null,
    from,
    text,
  }));
}
