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
import type { JiraIssue } from "./jira.ts";
import {
  atRiskLinesJql,
  blockedIssueKeys,
  blockingIssueKeys,
  daysBetween,
  EVIDENCE_PROPERTY,
  issuesByKeysJql,
  lineKeysOf,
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

function readIssueKey(payload: ActionPayload, name: string, fallback = false): string {
  const raw = payload[name];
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
  const property = await deps
    .getIssueProperty(issue.key, PREDICTED_DATE_PROPERTY)
    .catch(() => null);
  if (typeof property === "string" && !Number.isNaN(Date.parse(property))) return property;
  return issue.fields.duedate ?? null;
}

async function evidenceFor(deps: ExpediterDeps, key: string): Promise<string | undefined> {
  const property = await deps.getIssueProperty(key, EVIDENCE_PROPERTY).catch(() => null);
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
): Promise<AtRiskBuild[]> {
  const projectKey = readOptionalProjectKey(payload, "projectKey");
  const lines = (await deps.searchIssues(atRiskLinesJql(projectKey), MAX_LISTED)).issues;

  const buildKeys = new Set<string>();
  for (const line of lines) for (const key of blockedIssueKeys(line)) buildKeys.add(key);

  const builds =
    buildKeys.size > 0
      ? (await deps.searchIssues(issuesByKeysJql([...buildKeys]), MAX_LISTED)).issues
      : [];
  const buildByKey = new Map(builds.map((build) => [build.key, build]));

  const blockedByBuild = new Map<string, BlockingLine[]>();
  for (const line of lines) {
    const promisedDate = line.fields.duedate;
    if (!promisedDate) continue;

    const predicted = (await predictedDate(deps, line)) ?? promisedDate;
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

  return rankAtRisk(atRisk).slice(0, MAX_LISTED);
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
  const poKey = readIssueKey(payload, "poKey", true);
  const requested = readKeyList(payload, "lineKeys");
  const po = await deps.getIssue(poKey);

  if (po.fields.issuetype?.subtask) {
    throw new ActionInputError(`${poKey} is a PO line. Pass the purchase order it belongs to.`);
  }

  const available = new Set(lineKeysOf(po));
  const unknown = requested.filter((key) => !available.has(key));
  if (unknown.length > 0) {
    throw new ActionInputError(`These lines are not on ${poKey}: ${unknown.join(", ")}`);
  }

  const lineKeys = requested.length > 0 ? requested : [...available];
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
  const lineKey = readIssueKey(payload, "lineKey");
  const decision = readDecision(payload);
  const note = readOptionalString(payload, "note", 500);
  const decidedAt = deps.now().toISOString();

  await deps.getIssue(lineKey);
  const result = await deps.addComment(
    lineKey,
    reviewComment({ lineKey, decision, note, decidedAt }),
  );

  const record: ReviewCardDecision = { lineKey, decision, ...(note ? { note } : {}) };
  await deps.setIssueProperty(lineKey, REVIEW_STATUS_PROPERTY, { ...record, decidedAt });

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
    deps.getIssueProperty(poKey, SUPPLIER_HISTORY_PROPERTY).catch(() => null),
    deps.getIssueProperty(poKey, SUPPLIER_LOCATION_PROPERTY).catch(() => null),
  ]);

  return {
    name: po.fields.reporter?.displayName ?? "unknown supplier",
    ...(typeof location === "string" && location !== "" ? { location } : {}),
    parts: lines.map((line) => line.fields?.summary ?? line.key),
    history: supplierHistory(history),
    openLines: lines.filter(
      (line) => (line.fields?.status?.statusCategory?.key ?? "").toLowerCase() !== "done",
    ).length,
  };
}

function action<T>(
  run: (payload: ActionPayload) => Promise<T>,
): (payload?: ActionPayload) => Promise<ActionResult<T>> {
  return async (payload = {}) => {
    try {
      return { ok: true, data: await run(payload) };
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
