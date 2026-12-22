import {
  Autonomy,
  Change,
  IsoDate,
  IsoDateTime,
  IssueKey,
  Dispute,
  Playbook,
  SupplierRequest,
  afterReply,
  autonomyFor,
  changeProblem,
  daysBetween,
  earliestDue,
  lineSlip,
  linesOf,
  supplierDrift,
  type BuildAsk,
  type LineSnapshot,
  type ReviewCard,
  type Supplier,
  type SlipResult,
  requestProblem,
  sentAlongWith,
} from "@lucius/domain";
import type { ExpediterDeps } from "./deps.ts";
import { applyToLines } from "../plan/apply.ts";
import { leadTimeText } from "../plan/notes.ts";
import { loadBlockedItems } from "../plan/graph.ts";
import { blockingIssueKeys, openLinesJql } from "../jira/links.ts";
import { whatNeedsMe, type DigestSection } from "../chase/digest.ts";
import { sendAsk } from "../chase/reverse.ts";
import { ChaseTooSoonError, sendChase } from "../chase/send.ts";
import { logFailure } from "../log.ts";
import {
  askComment,
  autonomyComment,
  deliveryComment,
  reviewComment,
  type DeliveryAsk,
} from "./protocol.ts";

/** Product context Rovo adds to the payload; it only ever supplies a default issue key. */
interface PayloadContext {
  jira?: { issueKey?: string; projectKey?: string };
}

/** What Rovo or an MCP client passes in. Inputs are LLM-extracted, so never trusted. */
export type ActionPayload = Record<string, unknown> & { context?: PayloadContext };

/** Forge's second handler argument; the invoking user comes only from here. */
export interface InvocationContext {
  principal?: { accountId?: string };
}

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
const MAX_LINES = 20;

const isIssueKey = (key: string) => IssueKey.safeParse(key).success;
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
  if (!isIssueKey(key)) throw new ActionInputError(`"${name}" is not a Jira issue key: ${value}`);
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
    if (!isIssueKey(key)) throw new ActionInputError(`"${name}" contains an invalid key: ${item}`);
    return key;
  });
}

/** A whole number, which a model may send as text. Undefined when left out or not a number. */
function readWhole(payload: ActionPayload, name: string): number | undefined {
  const raw = payload[name];
  const value = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  return typeof value === "number" && Number.isInteger(value) ? value : undefined;
}

/** What the buyer wants changed, or undefined for a plain chase. */
function readRequest(payload: ActionPayload): SupplierRequest | undefined {
  const kind = readOptionalString(payload, "request", 20);
  if (!kind) return undefined;
  const parsed = SupplierRequest.safeParse({
    kind,
    askFor: payload.askFor,
    qty: readWhole(payload, "quantity"),
  });
  if (parsed.success) return parsed.data;
  throw new ActionInputError(
    `"request" is expedite or push_out with an askFor date, split with askFor and quantity, reduce with quantity, or lead_time on its own.`,
  );
}

type ReviewDecision = "confirmed" | "corrected" | "dismissed";

function readDecision(payload: ActionPayload): ReviewDecision {
  const raw = payload.decision;
  if (raw === "confirmed" || raw === "corrected" || raw === "dismissed") return raw;
  throw new ActionInputError(`"decision" must be confirmed, corrected or dismissed.`);
}

/** One late PO line as a slip over the work it blocks; null when on time or received. `truncated` when the chain hit the cap. */
async function slipForLine(
  deps: ExpediterDeps,
  line: LineSnapshot,
): Promise<{ slip: SlipResult; truncated: boolean } | null> {
  if (line.status === "received") return null;
  if (!line.promised || !line.predicted || daysBetween(line.promised, line.predicted) <= 0) {
    return null;
  }

  const blocks = await deps.blockedBuildKeys(line.key);
  const { items, truncated } = await loadBlockedItems(
    blocks,
    (keys) => deps.getIssues(keys),
    MAX_LISTED,
  );
  const slip = lineSlip({ key: line.key, from: line.promised, to: line.predicted, blocks }, items);
  return slip && { slip, truncated };
}

async function listAtRiskBuilds(
  deps: ExpediterDeps,
  payload: ActionPayload,
): Promise<{ slips: SlipResult[]; truncated: boolean }> {
  const projectKey = readOptionalProjectKey(payload, "projectKey");
  const search = await deps.searchIssues(openLinesJql(), MAX_LISTED);

  const poKeys = [...new Set(search.issues.flatMap((line) => line.fields.parent?.key ?? []))];
  const lineKeys = new Set(search.issues.map((line) => line.key));
  // The build work a part holds up is usually in another project than the order.
  const inProject = ({ lineKey, affected }: SlipResult) =>
    !projectKey ||
    [lineKey, ...affected.map(({ key }) => key)].some((key) => key.startsWith(`${projectKey}-`));

  const slips: SlipResult[] = [];
  let chainCut = false;
  for (const poKey of poKeys.slice(0, MAX_POS)) {
    const loaded = await deps.loadPo(poKey);
    for (const line of loaded?.lines ?? []) {
      if (!lineKeys.has(line.key)) continue;
      const found = await slipForLine(deps, line);
      if (found && inProject(found.slip)) slips.push(found.slip);
      chainCut ||= found?.truncated ?? false;
    }
  }

  slips.sort(
    (a, b) =>
      daysBetween(b.from, b.to) - daysBetween(a.from, a.to) || a.lineKey.localeCompare(b.lineKey),
  );

  return {
    slips: slips.slice(0, MAX_LISTED),
    truncated: search.truncated || chainCut || poKeys.length > MAX_POS || slips.length > MAX_LISTED,
  };
}

/** The PO lines behind an issue: a PO, one of its lines, or a build task they block. */
/** `poKeys` are the POs the lines were loaded from, never the lines' own user-editable `poKey`. */
async function linesFor(
  deps: ExpediterDeps,
  issueKey: string,
): Promise<{ lines: LineSnapshot[]; poKeys: string[] }> {
  const direct = await deps.loadPo(issueKey);
  if (direct) return { lines: direct.lines, poKeys: [issueKey] };

  const issue = await deps.getIssue(issueKey);
  const parentKey = issue.fields.parent?.key;
  if (parentKey) {
    const lines = (await deps.loadPo(parentKey))?.lines.filter((line) => line.key === issueKey);
    return lines?.length ? { lines, poKeys: [parentKey] } : { lines: [], poKeys: [] };
  }

  const lines: LineSnapshot[] = [];
  const poKeys = new Set<string>();
  for (const blocker of blockingIssueKeys(issue).slice(0, MAX_LINES)) {
    const blocked = await deps.getIssue(blocker);
    const blockerPo = blocked.fields.parent?.key;
    if (!blockerPo) continue;

    const parent = await deps.loadPo(blockerPo);
    const line = parent?.lines.find((entry) => entry.key === blocker);
    if (line) {
      lines.push(line);
      poKeys.add(blockerPo);
    }
  }
  return { lines, poKeys: [...poKeys] };
}

async function explainSlip(
  deps: ExpediterDeps,
  payload: ActionPayload,
): Promise<{
  slips: SlipResult[];
  openCards: ReviewCard[];
  openAsks: BuildAsk[];
  truncated: boolean;
}> {
  const issueKey = readIssueKey(payload, "issueKey", true);
  const { lines, poKeys } = await linesFor(deps, issueKey);

  const slips: SlipResult[] = [];
  let chainCut = false;
  for (const line of lines.slice(0, MAX_LINES)) {
    const found = await slipForLine(deps, line);
    if (found) slips.push(found.slip);
    chainCut ||= found?.truncated ?? false;
  }

  const openCards = (await Promise.all(poKeys.map((key) => deps.store.openCards(key)))).flat();
  const asks = (await Promise.all(poKeys.map((key) => deps.chase.getAsks(key)))).flat();
  const waiting = new Set(lines.flatMap((l) => (l.status === "received" ? [] : [l.key])));
  const openAsks = asks.filter((ask) => ask.status === "open" && waiting.has(ask.lineKey));
  return { slips, openCards, openAsks, truncated: chainCut || lines.length > MAX_LINES };
}

/**
 * After a buyer offered a later date: the days up to when the build needs each part are room in the
 * plan, so a supplier who takes them does not move the build. Later than that is still a slip.
 */
async function rememberPushOut(
  deps: ExpediterDeps,
  poKey: IssueKey,
  askFor: IsoDate,
  lines: readonly LineSnapshot[],
): Promise<void> {
  for (const line of lines) {
    const { items, truncated } = await loadBlockedItems(
      await deps.blockedBuildKeys(line.key),
      (keys) => deps.getIssues(keys),
      MAX_LISTED,
    );
    // Without the whole chain the first need is a guess.
    if (truncated) continue;
    const due = earliestDue(items.map((item) => item.due));
    const need = items.find((item) => item.due === due && due !== null);
    if (!need || !due || !line.promised) continue;
    const until = daysBetween(due, askFor) > 0 ? due : askFor;
    if (daysBetween(line.promised, until) <= 0) continue;
    await deps.chase.saveAsk({
      poKey,
      lineKey: line.key,
      playbook: "push_out",
      askFor: until,
      because: { key: IssueKey.parse(need.key), from: due, to: due },
      status: "sent",
      createdAt: IsoDateTime.parse(deps.now().toISOString()),
    });
  }
}

async function chasePo(
  deps: ExpediterDeps,
  payload: ActionPayload,
): Promise<{ poKey: string; lineKeys: string[]; commentId: string }> {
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
  // loadPo lists lines as the app; keep only the ones the user can see before they go public.
  const wanted = requested.length > 0 ? requested : openKeys;
  const visible = new Set<string>((await deps.getIssues(wanted)).map(({ key }) => key));
  const hidden = requested.filter((key) => !visible.has(key));
  if (hidden.length > 0) {
    throw new ActionInputError(`These lines are not on ${poKey}: ${hidden.join(", ")}`);
  }
  // Only after the visibility check, so a hidden line's status never leaks.
  const open = new Set<string>(openKeys);
  const received = requested.filter((key) => !open.has(key));
  if (received.length > 0) {
    throw new ActionInputError(`Already received, nothing to chase: ${received.join(", ")}`);
  }
  const lineKeys = wanted.filter((key) => visible.has(key));
  if (lineKeys.length === 0) {
    throw new ActionInputError(`No open line on ${poKey} left to chase.`);
  }

  const poIssue = await deps.getIssue(poKey);
  if (!(await deps.canAddComments(poIssue.id))) {
    throw new ActionInputError("You do not have permission to comment on this purchase order.");
  }

  const reason = readOptionalString(payload, "reason", 200);
  const chosen = new Set(lineKeys);
  const lines = loaded.lines.filter((line) => chosen.has(line.key));
  const request = readRequest(payload);
  const today = IsoDate.parse(deps.now().toISOString().slice(0, 10));
  const problem = request && requestProblem(request, lines, today);
  if (problem) throw new ActionInputError(problem);
  try {
    const { commentId } = await sendChase(deps.chase, {
      poKey: IssueKey.parse(poKey),
      po: loaded.po,
      lines,
      ...(reason ? { reason } : {}),
      ...(request ? { request } : {}),
    });
    if (request?.kind === "push_out") {
      // The email is out: a failure here must not read as "not sent".
      await rememberPushOut(deps, IssueKey.parse(poKey), request.askFor, lines).catch(
        (error: unknown) => logFailure("expediter.push_out_unsaved", poKey, error),
      );
    }
    return { poKey, lineKeys, commentId };
  } catch (error) {
    if (error instanceof ChaseTooSoonError) throw new ActionInputError(error.message);
    throw error;
  }
}

/** A corrected value as the agent sends it: JSON for numbers and objects, else the raw text (dates). */
function parseValue(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/** Records the buyer's decision; a confirmed or corrected change is then applied like a trusted reply. */
async function confirmReviewCard(
  deps: ExpediterDeps,
  payload: ActionPayload,
  actor: string | undefined,
): Promise<ReviewCard & { moved: string[] }> {
  readConfirmation(payload, "confirmDecision");
  const cardId = readRequiredString(payload, "cardId", 100);
  const decision = readDecision(payload);
  const note = readOptionalString(payload, "note", 500);
  const value = decision === "corrected" ? readRequiredString(payload, "value", 500) : undefined;
  const picked = readKeyList(payload, "lineKeys");

  const card = await deps.store.getReviewCard(cardId);
  if (!card) throw new ActionInputError(`No review card ${cardId}.`);
  if (card.status !== "open") {
    throw new ActionInputError(`Review card ${cardId} is already ${card.status}.`);
  }

  const poIssue = await deps.getIssue(card.poKey);
  if (!(await deps.canEditIssue(poIssue.id))) {
    throw new ActionInputError("You do not have permission to decide this review card.");
  }

  // Apply before the card is saved, so a failed write leaves the card open to retry.
  let change = card.change;
  let moved: string[] = [];
  let lineKeys: IssueKey[] = [card.change.lineKey];
  if (decision !== "dismissed") {
    const loaded = await deps.loadPo(card.poKey);
    if (!loaded) throw new ActionInputError(`${card.poKey} is no longer a Lucius purchase order.`);
    if (value !== undefined) {
      const parsed = Change.safeParse({ ...card.change, value: parseValue(value) });
      if (!parsed.success) {
        throw new ActionInputError(`"value" does not fit a ${card.change.kind} change.`);
      }
      change = parsed.data;
    }
    if (change.orLines) {
      const open = loaded.lines.filter(({ status }) => status !== "received");
      const could = linesOf(change).filter((key) => open.some((line) => line.key === key));
      if (could.length === 0) {
        throw new ActionInputError("Every line this could be about has arrived. Dismiss the card.");
      }
      lineKeys = could.filter((key) => picked.includes(key));
      if (lineKeys.length === 0 || lineKeys.length < new Set(picked).size) {
        throw new ActionInputError(
          `The supplier did not say which line. Set lineKeys to one or more of ${could.join(", ")}.`,
        );
      }
    }
    // Re-checked on confirm too: a date can fall into the past while the card waits.
    const today = IsoDate.parse(deps.now().toISOString().slice(0, 10));
    for (const key of lineKeys) {
      const line = loaded.lines.find((entry) => entry.key === key);
      if (!line) throw new ActionInputError(`${key} is not a line on ${card.poKey}.`);
      const problem = changeProblem(change, line, today);
      if (problem) {
        const what = value === undefined ? "change" : "corrected value";
        throw new ActionInputError(`The ${what} is rejected: ${problem}.`);
      }
    }
    const { orLines: _, ...settled } = change;
    const changes = lineKeys.map((lineKey): Change => ({ ...settled, lineKey }));
    ({ moved } = await applyToLines(
      deps.plan,
      { poKey: card.poKey, ...loaded },
      changes,
      card.channel,
      IsoDate.parse(card.createdAt.slice(0, 10)),
    ));
    const chase = await deps.chase.getState(card.poKey);
    // Only the check-backs: the buyer decided, the supplier did not write.
    const { checkBack } = afterReply(chase, changes, deps.now());
    await deps.chase.saveState(card.poKey, { ...chase, checkBack });
  }

  const updated: ReviewCard = { ...card, change, status: decision };
  await deps.store.saveReviewCard(updated);

  // The card is the record; the note is best effort and must not fail the action.
  await deps
    .addComment(
      card.poKey,
      reviewComment({
        cardId,
        decision,
        note,
        actor,
        decidedAt: deps.now().toISOString(),
        fact:
          decision === "dismissed"
            ? undefined
            : change.kind === "lead_time"
              ? leadTimeText(lineKeys.join(" and "), change.value)
              : change.orLines
                ? `Applied to ${lineKeys.join(" and ")}.`
                : undefined,
      }),
      false,
    )
    .catch((error: unknown) => {
      console.error(
        JSON.stringify({
          event: "expediter.review.comment_failed",
          cardId,
          message: error instanceof Error ? error.message : "unknown error",
        }),
      );
    });

  return { ...updated, moved };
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
    reliability: supplierDrift(history),
    openLines: loaded.lines.filter((line) => line.status !== "received").length,
  };
}

/**
 * Sends or drops the request Lucius drafted for a line when the build moved. Sending takes along
 * the lines on the order that ask the same.
 */
async function decideBuildAsk(
  deps: ExpediterDeps,
  payload: ActionPayload,
  actor: string | undefined,
): Promise<BuildAsk & { alsoSent: IssueKey[] }> {
  readConfirmation(payload, "confirmDecision");
  const lineKey = readIssueKey(payload, "lineKey", true);
  const { decision } = payload;
  if (decision !== "send" && decision !== "dismiss") {
    throw new ActionInputError(`"decision" must be send or dismiss.`);
  }

  const poKey = (await deps.getIssue(lineKey)).fields.parent?.key;
  const loaded = poKey ? await deps.loadPo(poKey) : null;
  const line = loaded?.lines.find(({ key }) => key === lineKey);
  if (!poKey || !loaded || !line) {
    throw new ActionInputError(`${lineKey} is not a line on a Lucius purchase order.`);
  }
  if (line.status === "received" && decision === "send") {
    throw new ActionInputError(`${lineKey} has already arrived.`);
  }
  const poIssue = await deps.getIssue(poKey);
  if (!(await deps.canEditIssue(poIssue.id))) {
    throw new ActionInputError("You do not have permission to decide this request.");
  }
  if (decision === "send" && !(await deps.canAddComments(poIssue.id))) {
    throw new ActionInputError("You do not have permission to comment on this purchase order.");
  }
  const asks = await deps.chase.getAsks(poKey);
  const ask = asks.find((entry) => entry.lineKey === lineKey && entry.status === "open");
  if (!ask) throw new ActionInputError(`No open request for ${lineKey}.`);

  const status = decision === "send" ? "sent" : "dismissed";
  const along = status === "sent" ? sentAlongWith(ask, asks) : [];
  const alongKeys = along.map((other) => other.lineKey);
  // loadPo lists lines as the app; only what this person can see goes into a public email.
  const visible = new Set<string>((await deps.getIssues(alongKeys)).map(({ key }) => key));
  const others = along.flatMap((other) => {
    const its = loaded.lines.find(({ key }) => key === other.lineKey);
    return its && its.status !== "received" && visible.has(its.key)
      ? [{ ask: other, line: its }]
      : [];
  });
  const alsoSent = others.map((other) => other.ask.lineKey);
  try {
    if (status === "sent") await sendAsk(deps.chase, ask, { po: loaded.po, line }, others);
    else await deps.chase.saveAsk({ ...ask, status });
  } catch (error) {
    if (error instanceof ChaseTooSoonError) throw new ActionInputError(error.message);
    throw error;
  }
  const note = askComment({
    lineKeys: [lineKey, ...alsoSent],
    status,
    actor,
    decidedAt: deps.now().toISOString(),
  });
  await deps
    .addComment(poKey, note, false)
    .catch((error: unknown) => logFailure("expediter.ask.comment_failed", lineKey, error));
  return { ...ask, status, alsoSent };
}

/** A delivery that came wrong, broken or short: the line stays open and the supplier owes the rest. */
async function reportDelivery(
  deps: ExpediterDeps,
  payload: ActionPayload,
  actor: string | undefined,
): Promise<{ lineKey: string; asked: DeliveryAsk }> {
  readConfirmation(payload, "confirmPublicComment");
  const lineKey = readIssueKey(payload, "lineKey", true);
  const problem = readRequiredString(payload, "problem", 200);
  const usable = readWhole(payload, "usable");

  const poKey = (await deps.getIssue(lineKey)).fields.parent?.key;
  const loaded = poKey ? await deps.loadPo(poKey) : null;
  const line = loaded?.lines.find(({ key }) => key === lineKey);
  if (!poKey || !loaded || !line) {
    throw new ActionInputError(`${lineKey} is not a line on a Lucius purchase order.`);
  }
  if (line.status === "received") {
    throw new ActionInputError(`${lineKey} is closed as arrived. Reopen it in Jira first.`);
  }
  if (usable === undefined || usable < 0 || usable >= line.qtyOrdered) {
    throw new ActionInputError(
      `"usable" must be a whole number from 0 to ${line.qtyOrdered - 1}. If everything is fine, close ${lineKey} in Jira.`,
    );
  }
  const poIssue = await deps.getIssue(poKey);
  if (!(await deps.canEditIssue(poIssue.id)) || !(await deps.canAddComments(poIssue.id))) {
    throw new ActionInputError("You do not have permission to report this delivery.");
  }

  const on = IsoDate.parse(deps.now().toISOString().slice(0, 10));
  const dispute = Dispute.parse({ usable, problem, on });
  const disputed: LineSnapshot = { ...line, status: "disputed", dispute };
  await deps.plan.saveLine(disputed);
  // "Check back on the 28th" was about the shipment; the missing part is a new question.
  try {
    const state = await deps.chase.getState(poKey);
    const { [IssueKey.parse(lineKey)]: until, ...checkBack } = state.checkBack;
    if (until) await deps.chase.saveState(poKey, { ...state, checkBack });
  } catch (error) {
    logFailure("expediter.check_back_kept", poKey, error);
  }
  let asked: DeliveryAsk = "now";
  try {
    const chase = { poKey: IssueKey.parse(poKey), po: loaded.po, lines: [disputed] };
    await sendChase(deps.chase, chase);
  } catch (error) {
    // The report stands either way; the watch asks once the order may be emailed again.
    asked = error instanceof ChaseTooSoonError ? "later" : "unsure";
    if (asked === "unsure") logFailure("expediter.dispute_unsent", poKey, error);
  }
  const note = deliveryComment({
    line: lineKey,
    dispute,
    ordered: line.qtyOrdered,
    asked,
    actor,
  });
  await deps
    .addComment(poKey, note, false)
    .catch((error: unknown) => logFailure("expediter.delivery.comment_failed", lineKey, error));
  return { lineKey, asked };
}

/** The daily digest on demand, for the orders of the person asking. */
async function needsMe(
  deps: ExpediterDeps,
  actor: string | undefined,
): Promise<{ orders: number; sections: DigestSection[] }> {
  if (!actor) throw new ActionInputError("Lucius cannot tell who is asking.");
  return whatNeedsMe(
    { ...deps.survey, chase: deps.chase },
    actor,
    async (keys) => new Set((await deps.getIssues(keys)).map(({ key }) => key)),
  );
}

/** Who chases this PO's supplier: Lucius, a buyer, or nobody; for one playbook or all of them. */
async function setChaseAutonomy(
  deps: ExpediterDeps,
  payload: ActionPayload,
  actor: string | undefined,
): Promise<{ supplier: string; autonomy: Record<Playbook, Autonomy> }> {
  readConfirmation(payload, "confirmChange");
  const poKey = readIssueKey(payload, "poKey", true);
  const autonomy = Autonomy.safeParse(payload.autonomy).data;
  if (!autonomy) throw new ActionInputError(`"autonomy" must be ${Autonomy.options.join(", ")}.`);
  const named = readOptionalString(payload, "playbook", 50);
  const playbook = Playbook.safeParse(named).data;
  // Blank is not "left out": that would reset every playbook.
  if (payload.playbook !== undefined && payload.playbook !== null && !playbook) {
    throw new ActionInputError(`"playbook" must be one of ${Playbook.options.join(", ")}.`);
  }

  const loaded = await deps.loadPo(poKey);
  if (!loaded) throw new ActionInputError(`${poKey} is not a Lucius purchase order.`);
  const poIssue = await deps.getIssue(poKey);
  if (!(await deps.canEditIssue(poIssue.id))) {
    throw new ActionInputError("You do not have permission to change how this supplier is chased.");
  }
  const supplier = await deps.store.getSupplier(loaded.po.supplierId);
  if (!supplier) throw new ActionInputError(`No supplier record for ${loaded.po.supplierId}.`);

  const updated: Supplier = playbook
    ? { ...supplier, playbooks: { ...supplier.playbooks, [playbook]: autonomy } }
    : { ...supplier, autonomy, playbooks: {} };
  await deps.store.saveSupplier(updated);
  const note = autonomyComment({
    supplier: updated.name,
    playbook,
    autonomy,
    actor,
    decidedAt: deps.now().toISOString(),
  });
  await deps
    .addComment(poKey, note, false)
    .catch((error: unknown) => logFailure("expediter.autonomy.comment_failed", poKey, error));
  const of = (name: Playbook) => autonomyFor(updated, name);
  return {
    supplier: updated.name,
    autonomy: {
      confirm: of("confirm"),
      check_date: of("check_date"),
      late: of("late"),
      expedite: of("expedite"),
      push_out: of("push_out"),
      resolve: of("resolve"),
    },
  };
}

function action<T>(
  run: (payload: ActionPayload, actor: string | undefined) => Promise<T>,
): (payload?: ActionPayload, context?: InvocationContext) => Promise<ActionResult<T>> {
  return async (payload = {}, context = {}) => {
    try {
      return { ok: true, data: await run(payload, context.principal?.accountId) };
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

/** The nine actions, bound to a dependency set. Forge wires the real one; tests wire a fake. */
export function createExpediterActions(deps: ExpediterDeps) {
  return {
    listAtRiskBuilds: action((payload) => listAtRiskBuilds(deps, payload)),
    explainSlip: action((payload) => explainSlip(deps, payload)),
    chasePo: action((payload) => chasePo(deps, payload)),
    confirmReviewCard: action((payload, actor) => confirmReviewCard(deps, payload, actor)),
    supplierProfile: action((payload) => supplierProfile(deps, payload)),
    decideBuildAsk: action((payload, actor) => decideBuildAsk(deps, payload, actor)),
    reportDelivery: action((payload, actor) => reportDelivery(deps, payload, actor)),
    needsMe: action((_, actor) => needsMe(deps, actor)),
    setChaseAutonomy: action((payload, actor) => setChaseAutonomy(deps, payload, actor)),
  };
}
