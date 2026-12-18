import {
  Change,
  IsoDate,
  SlipResult,
  daysBetween,
  type AffectedItem,
  type LineSnapshot,
  type ReviewCard,
} from "@lucius/domain";
import type { ExpediterDeps } from "./deps.ts";
import { affectedKind, blockingIssueKeys, issuesByKeysJql, poRequestsJql } from "./links.ts";
import { chasePublicText, chaseRecord, reviewComment } from "./protocol.ts";

/** What Rovo or an MCP client passes in. Inputs are LLM-extracted, so never trusted. */
export interface ActionContext {
  accountId?: string;
  cloudId?: string;
  jira?: { issueKey?: string; projectKey?: string };
}

export type ActionPayload = Record<string, unknown> & { context?: ActionContext };

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** A bad or missing input, reported back to the agent as a readable message. */
class ActionInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ActionInputError";
  }
}

const MAX_LISTED = 50;
const MAX_POS = 25;
const MAX_LINES = 5;

const ISSUE_KEY = /^[A-Z][A-Z0-9]+-\d+$/;
const PROJECT_KEY = /^[A-Z][A-Z0-9]+$/;

function readIssueKey(payload: ActionPayload, name: string, fallback = false): string {
  const raw = payload[name];
  if (raw !== undefined && raw !== null && typeof raw !== "string") {
    throw new ActionInputError(`"${name}" must be a Jira issue key, not ${typeof raw}.`);
  }

  const fromContext = fallback ? payload.context?.jira?.issueKey : undefined;
  const value = typeof raw === "string" && raw.trim() !== "" ? raw.trim() : fromContext;
  if (!value) throw new ActionInputError(`"${name}" is required, for example K2-12.`);

  const key = value.toUpperCase();
  if (!ISSUE_KEY.test(key))
    throw new ActionInputError(`"${name}" is not a Jira issue key: ${value}`);
  return key;
}

function readOptionalProjectKey(payload: ActionPayload, name: string): string | undefined {
  const raw = payload[name];
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw !== "string") throw new ActionInputError(`"${name}" must be a project key.`);

  const key = raw.trim().toUpperCase();
  if (!PROJECT_KEY.test(key))
    throw new ActionInputError(`"${name}" is not a Jira project key: ${raw}`);
  return key;
}

function readRequiredString(payload: ActionPayload, name: string, maxLength: number): string {
  const value = readOptionalString(payload, name, maxLength);
  if (!value) throw new ActionInputError(`"${name}" is required.`);
  return value;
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
    if (!ISSUE_KEY.test(key))
      throw new ActionInputError(`"${name}" contains an invalid key: ${item}`);
    return key;
  });
}

type ReviewDecision = "confirmed" | "corrected" | "dismissed";

function readDecision(payload: ActionPayload): ReviewDecision {
  const raw = payload.decision;
  if (raw === "confirmed" || raw === "corrected" || raw === "dismissed") return raw;
  throw new ActionInputError(`"decision" must be confirmed, corrected or dismissed.`);
}

function isoOr(value: unknown, fallback: IsoDate): IsoDate {
  const parsed = IsoDate.safeParse(value);
  return parsed.success ? parsed.data : fallback;
}

/** One late PO line as a slip chain, using core's plan model. */
async function slipForLine(deps: ExpediterDeps, line: LineSnapshot): Promise<SlipResult | null> {
  const promised = line.promised;
  const predicted = line.predicted;
  if (!promised || !predicted) return null;
  if (daysBetween(promised, predicted) <= 0) return null;

  const buildKeys = await deps.blockedBuildKeys(line.key);
  const affected: AffectedItem[] = [];

  if (buildKeys.length > 0) {
    const builds = await deps.searchIssues(issuesByKeysJql(buildKeys), MAX_LISTED);
    for (const build of builds.issues) {
      affected.push({
        key: build.key,
        kind: affectedKind(build),
        summary: build.fields.summary ?? build.key,
        ownerAccountId: build.fields.assignee?.accountId ?? null,
        via: line.key,
        oldDue: isoOr(build.fields.duedate, promised),
        newDue: predicted,
      });
    }
  }

  return SlipResult.parse({ lineKey: line.key, from: promised, to: predicted, affected });
}

async function listAtRiskBuilds(
  deps: ExpediterDeps,
  payload: ActionPayload,
): Promise<{ slips: SlipResult[]; truncated: boolean }> {
  const projectKey = readOptionalProjectKey(payload, "projectKey");
  const search = await deps.searchIssues(poRequestsJql(projectKey), MAX_LISTED);

  const slips: SlipResult[] = [];
  for (const poIssue of search.issues.slice(0, MAX_POS)) {
    const loaded = await deps.loadPo(poIssue.key);
    if (!loaded) continue;

    for (const line of loaded.lines) {
      const slip = await slipForLine(deps, line);
      if (slip) slips.push(slip);
    }
  }

  slips.sort(
    (a, b) =>
      daysBetween(b.from, b.to) - daysBetween(a.from, a.to) || a.lineKey.localeCompare(b.lineKey),
  );

  return {
    slips: slips.slice(0, MAX_LISTED),
    truncated: search.truncated || slips.length > MAX_LISTED,
  };
}

/** The PO lines behind an issue: a PO, one of its lines, or a build task they block. */
async function linesFor(deps: ExpediterDeps, issueKey: string): Promise<LineSnapshot[]> {
  const direct = await deps.loadPo(issueKey);
  if (direct) return direct.lines;

  const issue = await deps.getIssue(issueKey);
  if (issue.fields.parent?.key) {
    const parent = await deps.loadPo(issue.fields.parent.key);
    return parent?.lines.filter((line) => line.key === issueKey) ?? [];
  }

  const lines: LineSnapshot[] = [];
  for (const blocker of blockingIssueKeys(issue).slice(0, MAX_LINES)) {
    const blocked = await deps.getIssue(blocker);
    const parentKey = blocked.fields.parent?.key;
    if (!parentKey) continue;

    const parent = await deps.loadPo(parentKey);
    const line = parent?.lines.find((entry) => entry.key === blocker);
    if (line) lines.push(line);
  }
  return lines;
}

async function explainSlip(
  deps: ExpediterDeps,
  payload: ActionPayload,
): Promise<{ slips: SlipResult[] }> {
  const issueKey = readIssueKey(payload, "issueKey", true);
  const lines = await linesFor(deps, issueKey);

  const slips: SlipResult[] = [];
  for (const line of lines.slice(0, MAX_LINES)) {
    const slip = await slipForLine(deps, line);
    if (slip) slips.push(slip);
  }

  return { slips };
}

async function chasePo(
  deps: ExpediterDeps,
  payload: ActionPayload,
): Promise<{
  poKey: string;
  lineKeys: string[];
  publicCommentId: string;
  internalCommentId: string;
}> {
  readConfirmation(payload, "confirmPublicComment");
  const poKey = readIssueKey(payload, "poKey", true);
  const requested = readKeyList(payload, "lineKeys");

  const loaded = await deps.loadPo(poKey);
  if (!loaded) throw new ActionInputError(`${poKey} is not a Lucius purchase order.`);

  const byKey = new Map<string, LineSnapshot>(loaded.lines.map((line) => [line.key, line]));
  const unknown = requested.filter((key) => !byKey.has(key));
  if (unknown.length > 0) {
    throw new ActionInputError(`These lines are not on ${poKey}: ${unknown.join(", ")}`);
  }

  const openKeys = loaded.lines
    .filter((line) => line.status !== "received")
    .map((line) => line.key);
  const lineKeys = requested.length > 0 ? requested : openKeys;
  if (lineKeys.length === 0) {
    throw new ActionInputError(`Every line on ${poKey} is received. Nothing left to chase.`);
  }

  const poIssue = await deps.getIssue(poKey);
  if (!(await deps.canAddComments(poIssue.id))) {
    throw new ActionInputError("You do not have permission to comment on this purchase order.");
  }

  const reason =
    readOptionalString(payload, "reason", 200) ?? "buyer asked from the Expediter agent";
  const requestedAt = deps.now().toISOString();
  const actor = payload.context?.accountId;

  // Supplier-facing text is plain; the machine block stays internal.
  const publicComment = await deps.addComment(poKey, chasePublicText({ lineKeys, reason }), true);
  const internalComment = await deps.addComment(
    poKey,
    chaseRecord({ poKey, lineKeys, reason, requestedAt, actor }),
    false,
  );

  return {
    poKey,
    lineKeys,
    publicCommentId: publicComment.id,
    internalCommentId: internalComment.id,
  };
}

async function confirmReviewCard(deps: ExpediterDeps, payload: ActionPayload): Promise<ReviewCard> {
  readConfirmation(payload, "confirmDecision");
  const cardId = readRequiredString(payload, "cardId", 100);
  const decision = readDecision(payload);

  const card = await deps.store.getReviewCard(cardId);
  if (!card) throw new ActionInputError(`No review card ${cardId}.`);

  const poIssue = await deps.getIssue(card.poKey);
  if (!(await deps.canEditIssue(poIssue.id))) {
    throw new ActionInputError("You do not have permission to decide this review card.");
  }

  let change = card.change;
  if (decision === "corrected") {
    const raw = payload.change;
    if (raw === undefined || raw === null || raw === "") {
      throw new ActionInputError('"change" is required when the decision is corrected.');
    }

    let value: unknown = raw;
    if (typeof raw === "string") {
      try {
        value = JSON.parse(raw);
      } catch {
        throw new ActionInputError('"change" is not valid JSON.');
      }
    }

    const parsed = Change.safeParse(value);
    if (!parsed.success) throw new ActionInputError('"change" is not a valid supplier change.');
    change = parsed.data;
  }

  // The card is the durable record, so a repeated decision is a no-op.
  if (card.status === decision) return card;

  const updated: ReviewCard = { ...card, change, status: decision };
  await deps.store.saveReviewCard(updated);

  const note = readOptionalString(payload, "note", 500);
  const actor = payload.context?.accountId;
  const decidedAt = deps.now().toISOString();
  await deps
    .addComment(
      card.poKey,
      reviewComment({ cardId, poKey: card.poKey, decision, note, actor, decidedAt }),
      false,
    )
    .catch((error: unknown) => {
      // The decision is saved; the note is best effort and must not fail the action.
      console.error(
        JSON.stringify({
          event: "expediter.review.comment_failed",
          cardId,
          message: error instanceof Error ? error.message : "unknown error",
        }),
      );
    });

  return updated;
}

async function supplierProfile(deps: ExpediterDeps, payload: ActionPayload) {
  const poKey = readIssueKey(payload, "poKey", true);
  const loaded = await deps.loadPo(poKey);
  if (!loaded) throw new ActionInputError(`${poKey} is not a Lucius purchase order.`);

  const [supplier, history] = await Promise.all([
    deps.store.getSupplier(loaded.po.supplierId),
    deps.store.getHistory(loaded.po.supplierId),
  ]);
  if (!supplier) throw new ActionInputError(`No supplier record for ${loaded.po.supplierId}.`);

  return {
    supplier,
    history,
    openLines: loaded.lines.filter((line) => line.status !== "received").length,
  };
}

function action<T>(
  run: (payload: ActionPayload) => Promise<T>,
): (payload?: ActionPayload, context?: ActionContext) => Promise<ActionResult<T>> {
  return async (payload = {}, context = {}) => {
    // Forge passes context either as a second argument or nested in the payload.
    const merged: ActionPayload = { ...payload, context: { ...payload.context, ...context } };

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
