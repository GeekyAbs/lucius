import {
  isJiraKey,
  isJiraProjectKey,
  rankAtRisk,
  type AtRiskBuild,
  type BlockingLine,
  type ReviewCardDecision,
  type ReviewDecision,
  type SlipExplanation,
  type SlipHop,
  type SlipHopKind,
  type SupplierDeliveryStats,
  type SupplierProfile,
} from "@lucius/domain";
import type { ExpediterDeps } from "./deps.ts";
import type { JiraIssue, JiraIssueFields } from "./jira.ts";
import {
  atRiskLinesJql,
  blockedIssueKeys,
  blockingIssueKeys,
  daysBetween,
  EVIDENCE_PROPERTY,
  issuesByKeysJql,
  PO_LINE_LABEL,
  PREDICTED_DATE_PROPERTY,
  REVIEW_STATUS_PROPERTY,
  SUPPLIER_HISTORY_PROPERTY,
  SUPPLIER_LOCATION_PROPERTY,
} from "./links.ts";
import { chaseComment, reviewComment } from "./protocol.ts";

/** What Rovo or an MCP client passes in. Inputs are LLM-extracted, so never trusted. */
export interface ActionContext {
  accountId?: string;
  cloudId?: string;
  jira?: { issueKey?: string; projectKey?: string };
}

export type ActionPayload = Record<string, unknown> & { context?: ActionContext };

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** A bad or missing input, reported back to the agent as a readable message. */
export class ActionInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ActionInputError";
  }
}

const MAX_LISTED = 50;
const MAX_LINES = 5;

function isDone(fields: JiraIssueFields): boolean {
  return (fields.status?.statusCategory?.key ?? "").toLowerCase() === "done";
}

/** A missing Jira property comes back as a 404; every other error must surface. */
function isMissingProperty(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    (error as { status?: unknown }).status === 404
  );
}

async function readOptionalProperty(
  deps: ExpediterDeps,
  key: string,
  propertyKey: string,
): Promise<unknown> {
  try {
    return await deps.getIssueProperty(key, propertyKey);
  } catch (error) {
    if (isMissingProperty(error)) return undefined;
    throw error;
  }
}

function readIssueKey(payload: ActionPayload, name: string, fallback = false): string {
  const raw = payload[name];
  if (raw !== undefined && raw !== null && typeof raw !== "string") {
    throw new ActionInputError(`"${name}" must be a Jira issue key, not ${typeof raw}.`);
  }

  const fromContext = fallback ? payload.context?.jira?.issueKey : undefined;
  const value = typeof raw === "string" && raw.trim() !== "" ? raw.trim() : fromContext;
  if (!value) throw new ActionInputError(`"${name}" is required, for example K2-12.`);

  const key = value.toUpperCase();
  if (!isJiraKey(key)) throw new ActionInputError(`"${name}" is not a Jira issue key: ${value}`);
  return key;
}

function readOptionalProjectKey(payload: ActionPayload, name: string): string | undefined {
  const raw = payload[name];
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw !== "string") throw new ActionInputError(`"${name}" must be a project key.`);

  const key = raw.trim().toUpperCase();
  if (!isJiraProjectKey(key))
    throw new ActionInputError(`"${name}" is not a Jira project key: ${raw}`);
  return key;
}

function readOptionalString(
  payload: ActionPayload,
  name: string,
  maxLength: number,
): string | undefined {
  const raw = payload[name];
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw !== "string") throw new ActionInputError(`"${name}" must be text.`);
  return raw.trim().slice(0, maxLength);
}

function readConfirmation(payload: ActionPayload, name: string): void {
  if (payload[name] !== true) {
    throw new ActionInputError(
      `"${name}" must be true. Confirm the exact issue and effect with the user first.`,
    );
  }
}

function readKeyList(payload: ActionPayload, name: string): string[] {
  const raw = payload[name];
  if (raw === undefined || raw === null || raw === "") return [];

  const items = typeof raw === "string" ? raw.split(",") : raw;
  if (!Array.isArray(items)) throw new ActionInputError(`"${name}" must be a list of issue keys.`);

  return items.map((item) => {
    if (typeof item !== "string") throw new ActionInputError(`"${name}" must contain issue keys.`);
    const key = item.trim().toUpperCase();
    if (!isJiraKey(key)) throw new ActionInputError(`"${name}" contains an invalid key: ${item}`);
    return key;
  });
}

function readDecision(payload: ActionPayload): ReviewDecision {
  const raw = payload.decision;
  if (raw === "confirm" || raw === "correct" || raw === "chase-again") return raw;
  throw new ActionInputError(`"decision" must be confirm, correct or chase-again.`);
}

/** The predicted date core keeps on the line, else the promise itself. */
async function predictedDate(deps: ExpediterDeps, issue: JiraIssue): Promise<string | null> {
  const property = await readOptionalProperty(deps, issue.key, PREDICTED_DATE_PROPERTY);
  if (typeof property === "string" && !Number.isNaN(Date.parse(property))) return property;
  return issue.fields.duedate ?? null;
}

async function evidenceFor(deps: ExpediterDeps, key: string): Promise<string | undefined> {
  const property = await readOptionalProperty(deps, key, EVIDENCE_PROPERTY);
  return typeof property === "string" && property.trim() !== "" ? property : undefined;
}

function hopKind(issue: JiraIssue): SlipHopKind {
  const name = (issue.fields.issuetype?.name ?? "").toLowerCase();
  if (name.includes("test")) return "test-slot";
  if (name.includes("milestone")) return "milestone";
  if (name.includes("release") || name.includes("version")) return "release";
  return "build-task";
}

function latestDate(dates: readonly string[]): string | undefined {
  return [...dates].sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1);
}

async function listAtRiskBuilds(
  deps: ExpediterDeps,
  payload: ActionPayload,
): Promise<{ builds: AtRiskBuild[]; truncated: boolean }> {
  const projectKey = readOptionalProjectKey(payload, "projectKey");
  const search = await deps.searchIssues(atRiskLinesJql(projectKey), MAX_LISTED);
  const lines = search.issues;

  const buildKeys = new Set<string>();
  for (const line of lines) for (const key of blockedIssueKeys(line)) buildKeys.add(key);

  const buildSearch =
    buildKeys.size > 0
      ? await deps.searchIssues(issuesByKeysJql([...buildKeys]), MAX_LISTED)
      : null;
  const builds = buildSearch?.issues ?? [];
  const buildByKey = new Map(builds.map((build) => [build.key, build]));

  // One round of property reads, not one per line.
  const withPredicted = await Promise.all(
    lines.map(async (line) => ({
      line,
      predicted: line.fields.duedate ? await predictedDate(deps, line) : null,
    })),
  );

  const blockedByBuild = new Map<string, BlockingLine[]>();
  for (const { line, predicted } of withPredicted) {
    const promisedDate = line.fields.duedate;
    if (!promisedDate || !predicted) continue;

    const blocking: BlockingLine = {
      poKey: line.fields.parent?.key ?? line.key,
      lineKey: line.key,
      part: line.fields.summary ?? line.key,
      supplier: { name: line.fields.reporter?.displayName ?? "unknown supplier" },
      promisedDate,
      predictedDate: predicted,
    };

    for (const buildKey of blockedIssueKeys(line)) {
      if (!buildByKey.has(buildKey)) continue;
      const existing = blockedByBuild.get(buildKey) ?? [];
      existing.push(blocking);
      blockedByBuild.set(buildKey, existing);
    }
  }

  const atRisk: AtRiskBuild[] = [];
  for (const [key, blockingLines] of blockedByBuild) {
    const build = buildByKey.get(key);
    if (!build) continue;

    const latestPredicted = latestDate(blockingLines.map((line) => line.predictedDate));
    const dueDate = build.fields.duedate ?? latestPredicted;
    if (!dueDate) continue;

    atRisk.push({
      key,
      summary: build.fields.summary ?? key,
      dueDate,
      daysLate: latestPredicted ? daysBetween(dueDate, latestPredicted) : 0,
      blockedBy: blockingLines,
    });
  }

  return {
    builds: rankAtRisk(atRisk).slice(0, MAX_LISTED),
    truncated: search.truncated || (buildSearch?.truncated ?? false),
  };
}

async function explainSlip(
  deps: ExpediterDeps,
  payload: ActionPayload,
): Promise<{ lines: SlipExplanation[] }> {
  const issueKey = readIssueKey(payload, "issueKey", true);
  const root = await deps.getIssue(issueKey);

  const blocking = blockingIssueKeys(root);
  const lineKeys = root.fields.subtasks?.length
    ? root.fields.subtasks.map((subtask) => subtask.key)
    : blocking.length > 0
      ? blocking
      : [root.key];

  const lines: SlipExplanation[] = [];
  for (const key of lineKeys.slice(0, MAX_LINES)) {
    if (!isJiraKey(key)) continue;

    const line = key === root.key ? root : await deps.getIssue(key);
    const promisedDate = line.fields.duedate;
    const predicted = (await predictedDate(deps, line)) ?? promisedDate;
    if (!promisedDate || !predicted) continue;

    const daysLost = daysBetween(promisedDate, predicted);
    const chain: SlipHop[] = [{ key: line.key, kind: "line", daysLost }];
    const seen = new Set<string>([line.key]);
    let frontier = blockedIssueKeys(line).filter((hop) => !seen.has(hop));

    for (let depth = 0; depth < 4 && frontier.length > 0; depth += 1) {
      const hops = (await deps.searchIssues(issuesByKeysJql(frontier), MAX_LISTED)).issues;
      const next: string[] = [];
      for (const hop of hops) {
        if (seen.has(hop.key)) continue;
        seen.add(hop.key);
        chain.push({ key: hop.key, kind: hopKind(hop), daysLost });
        for (const child of blockedIssueKeys(hop)) if (!seen.has(child)) next.push(child);
      }
      frontier = next;
    }

    lines.push({
      poKey: line.fields.parent?.key ?? line.key,
      lineKey: line.key,
      promisedDate,
      predictedDate: predicted,
      daysLost,
      chain,
      evidence: await evidenceFor(deps, line.key),
    });
  }

  return { lines };
}

async function chasePo(
  deps: ExpediterDeps,
  payload: ActionPayload,
): Promise<{ poKey: string; lineKeys: string[]; commentId: string }> {
  readConfirmation(payload, "confirmPublicComment");
  const poKey = readIssueKey(payload, "poKey", true);
  const requested = readKeyList(payload, "lineKeys");
  const po = await deps.getIssue(poKey);

  if (po.fields.issuetype?.subtask) {
    throw new ActionInputError(`${poKey} is a PO line. Pass the purchase order it belongs to.`);
  }

  const children = po.fields.subtasks ?? [];
  if (children.length === 0) {
    throw new ActionInputError(`${poKey} has no PO lines. Chasing needs at least one line.`);
  }

  const childKeys = new Set(children.map((child) => child.key));
  const unknown = requested.filter((key) => !childKeys.has(key));
  if (unknown.length > 0) {
    throw new ActionInputError(`These lines are not on ${poKey}: ${unknown.join(", ")}`);
  }

  const openKeys = children
    .filter((child) => !isDone(child.fields ?? {}))
    .map((child) => child.key);
  const lineKeys = requested.length > 0 ? requested : openKeys;
  if (lineKeys.length === 0) {
    throw new ActionInputError(`Every line on ${poKey} is done. Nothing left to chase.`);
  }

  // Validate each line is really a Lucius PO line of this PO before writing publicly.
  const lines = await Promise.all(lineKeys.map((key) => deps.getIssue(key)));
  for (const line of lines) {
    if (!line.fields.labels?.includes(PO_LINE_LABEL)) {
      throw new ActionInputError(`${line.key} is not a Lucius PO line.`);
    }
    if (line.fields.parent?.key !== poKey) {
      throw new ActionInputError(`${line.key} does not belong to ${poKey}.`);
    }
  }

  const reason =
    readOptionalString(payload, "reason", 200) ?? "buyer asked from the Expediter agent";
  const comment = chaseComment({
    poKey,
    lineKeys,
    reason,
    requestedAt: deps.now().toISOString(),
  });

  const result = await deps.addComment(poKey, comment, true);
  return { poKey, lineKeys, commentId: result.id };
}

async function confirmReviewCard(
  deps: ExpediterDeps,
  payload: ActionPayload,
): Promise<{ lineKey: string; decision: ReviewDecision; commentId: string }> {
  readConfirmation(payload, "confirmDecision");
  const lineKey = readIssueKey(payload, "lineKey");
  const decision = readDecision(payload);
  const note = readOptionalString(payload, "note", 500);
  const decidedAt = deps.now().toISOString();
  const actor = payload.context?.accountId;

  const line = await deps.getIssue(lineKey);
  if (!line.fields.labels?.includes(PO_LINE_LABEL)) {
    throw new ActionInputError(`${lineKey} is not a Lucius PO line.`);
  }
  if (!line.fields.parent?.key || !isJiraKey(line.fields.parent.key)) {
    throw new ActionInputError(`${lineKey} has no purchase order above it.`);
  }

  const record: ReviewCardDecision & { decidedAt: string; actor?: string } = {
    lineKey,
    decision,
    ...(note ? { note } : {}),
    decidedAt,
    ...(actor ? { actor } : {}),
  };

  // Property first: it is the durable record. If the comment fails, put the
  // property back so a retry cannot duplicate the decision comment.
  const previous = await readOptionalProperty(deps, lineKey, REVIEW_STATUS_PROPERTY);
  await deps.setIssueProperty(lineKey, REVIEW_STATUS_PROPERTY, record);

  let result: { id: string };
  try {
    result = await deps.addComment(
      lineKey,
      reviewComment({ lineKey, decision, note, decidedAt, actor }),
    );
  } catch (error) {
    if (previous === undefined) {
      await deps.deleteIssueProperty(lineKey, REVIEW_STATUS_PROPERTY).catch(() => undefined);
    } else {
      await deps.setIssueProperty(lineKey, REVIEW_STATUS_PROPERTY, previous).catch(() => undefined);
    }
    throw error;
  }

  return { lineKey, decision, commentId: result.id };
}

function supplierHistory(value: unknown): SupplierDeliveryStats {
  const record =
    typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const count = (field: string) =>
    typeof record[field] === "number" && Number.isFinite(record[field])
      ? (record[field] as number)
      : 0;

  return {
    onTime: count("onTime"),
    late: count("late"),
    averageDaysLate: count("averageDaysLate"),
  };
}

async function supplierProfile(
  deps: ExpediterDeps,
  payload: ActionPayload,
): Promise<SupplierProfile> {
  const poKey = readIssueKey(payload, "poKey", true);
  const po = await deps.getIssue(poKey);
  const lines = po.fields.subtasks ?? [];

  const [history, location] = await Promise.all([
    readOptionalProperty(deps, poKey, SUPPLIER_HISTORY_PROPERTY),
    readOptionalProperty(deps, poKey, SUPPLIER_LOCATION_PROPERTY),
  ]);

  return {
    name: po.fields.reporter?.displayName ?? "unknown supplier",
    ...(typeof location === "string" && location !== "" ? { location } : {}),
    parts: lines.map((line) => line.fields?.summary ?? line.key),
    history: supplierHistory(history),
    openLines: lines.filter((line) => !isDone(line.fields ?? {})).length,
  };
}

function action<T>(
  run: (payload: ActionPayload) => Promise<T>,
): (payload?: ActionPayload, context?: ActionContext) => Promise<ActionResult<T>> {
  return async (payload = {}, context = {}) => {
    // Forge passes context either as a second argument or nested in the payload.
    const merged: ActionPayload = {
      ...payload,
      context: { ...payload.context, ...context },
    };

    try {
      return { ok: true, data: await run(merged) };
    } catch (error) {
      if (error instanceof ActionInputError) return { ok: false, error: error.message };
      const message = error instanceof Error ? error.message : "unknown error";
      console.error(JSON.stringify({ event: "expediter.action.failed", message }));
      return {
        ok: false,
        error: "Lucius could not complete that request. Check the key and try again.",
      };
    }
  };
}

/** The five actions, bound to a dependency set. Forge wires the real one; tests wire a fake. */
export function createExpediterActions(deps: ExpediterDeps) {
  return {
    listAtRiskBuilds: action((payload) => listAtRiskBuilds(deps, payload)),
    explainSlip: action((payload) => explainSlip(deps, payload)),
    chasePo: action((payload) => chasePo(deps, payload)),
    confirmReviewCard: action((payload) => confirmReviewCard(deps, payload)),
    supplierProfile: action((payload) => supplierProfile(deps, payload)),
  };
}
