import {
  IsoDateTime,
  IssueKey,
  autonomyFor,
  buildAsk,
  earliestDue,
  storageKey,
  type BuildAsk,
  type IsoDate,
  type LineSnapshot,
  type PoProperty,
} from "@lucius/domain";
import type { JiraIssue } from "../jira/client.ts";
import { adf } from "../jira/comment.ts";
import { blockedIssueKeys, blockingIssueKeys } from "../jira/links.ts";
import { logFailure } from "../log.ts";
import { loadBlockedItems } from "../plan/graph.ts";
import type { ChaseDeps } from "./deps.ts";
import { ChaseTooSoonError, sendChase } from "./send.ts";
import type { SurveyDeps } from "./survey.ts";

/** Most work items walked back from one that moved. */
const MAX_WALK = 50;

export interface ReverseDeps extends SurveyDeps {
  fetchIssues(keys: string[]): Promise<JiraIssue[]>;
}

export interface PlanMove {
  key: IssueKey;
  from: IsoDate | null;
  to: IsoDate;
  changelogId: string;
}

/** Everything that blocks `key`, directly or further up. PO lines are the ones with a parent PO. */
async function blockersOf(deps: ReverseDeps, key: IssueKey): Promise<JiraIssue[]> {
  const seen = new Map<string, JiraIssue>();
  let pending: string[] = [key];
  while (pending.length > 0 && seen.size < MAX_WALK) {
    const found = await deps.fetchIssues(pending.slice(0, MAX_WALK - seen.size));
    for (const issue of found) seen.set(issue.key, issue);
    pending = [...new Set(found.flatMap(blockingIssueKeys))].filter((next) => !seen.has(next));
  }
  if (pending.length > 0) logFailure("reverse.chain_too_long", key, new Error("walk cut short"));
  seen.delete(key);
  return [...seen.values()];
}

/** Sends the request as a chase, so the daily limit and the link rules hold for it too. */
export async function sendAsk(
  deps: ChaseDeps,
  ask: BuildAsk,
  { po, line }: { po: PoProperty; line: LineSnapshot },
  /** Requests for other lines that ask the same, see `sentAlongWith`. */
  others: readonly { ask: BuildAsk; line: LineSnapshot }[] = [],
): Promise<{ commentId: string }> {
  const { poKey, playbook, askFor } = ask;
  const lines = [line, ...others.map((other) => other.line)];
  const sent = await sendChase(deps, { poKey, po, lines, request: { kind: playbook, askFor } });
  // The email is out, so one failed save must neither stop the rest nor read as "not sent".
  for (const each of [ask, ...others.map((other) => other.ask)]) {
    await deps
      .saveAsk({ ...each, status: "sent" })
      .catch((error: unknown) => logFailure("reverse.ask_unsaved", each.lineKey, error));
  }
  return sent;
}

async function tellBuyer(
  deps: ReverseDeps,
  ask: BuildAsk,
  { po, line }: { po: PoProperty; line: LineSnapshot },
): Promise<void> {
  const { poKey, lineKey, askFor, because } = ask;
  const supplier = (await deps.chase.getSupplier(po.supplierId))?.name ?? po.supplierId;
  const owner = (await deps.owners([poKey])).get(poKey);
  const why =
    ask.playbook === "expedite"
      ? `${line.partNumber} is now needed by ${askFor}, but ${supplier} promised ${line.promised}. Lucius can ask them to ship sooner.`
      : `${line.partNumber} is needed later. Lucius can offer ${supplier} until ${askFor}.`;
  const moved = `${because.key} moved from ${because.from ?? "no date"} to ${because.to}, so ${why}`;
  await deps.chase.comment(
    poKey,
    adf([
      [...(owner ? [{ mention: owner.accountId, name: owner.name }, " "] : []), moved],
      [`Nothing has been sent. Tell Expediter to send or dismiss the request for ${lineKey}.`],
    ]),
    false,
  );
}

async function askForLine(deps: ReverseDeps, move: PlanMove, issue: JiraIssue): Promise<void> {
  const poKey = IssueKey.safeParse(issue.fields.parent?.key).data;
  const loaded = poKey && (await deps.loadPo(poKey));
  const line = loaded ? loaded.lines.find(({ key }) => key === issue.key) : undefined;
  if (!poKey || !loaded || !line || line.status === "received") return;

  const { items, truncated } = await loadBlockedItems(blockedIssueKeys(issue), (keys) =>
    deps.fetchIssues(keys),
  );
  // Without the whole chain the first need is a guess, and a guess must not reach a supplier.
  if (truncated) {
    logFailure("reverse.chain_too_long", line.key, new Error("no request drafted"));
    return;
  }
  const after = earliestDue(items.map(({ due }) => due));
  const before = earliestDue(items.map(({ key, due }) => (key === move.key ? move.from : due)));
  if (before === after) return;

  const stored = (await deps.chase.getAsks(poKey)).find((ask) => ask.lineKey === line.key);
  const last = stored?.status === "dismissed" ? undefined : stored;
  const offered = last?.playbook === "push_out" ? last.askFor : null;
  const wanted = buildAsk(line.promised, before, after, offered);
  const supplier = (await deps.chase.getSupplier(loaded.po.supplierId)) ?? null;
  const autonomy = wanted && autonomyFor(supplier, wanted.playbook);
  // Undoing a pull-in only withdraws it; that is no reason to offer the supplier extra days.
  const { because } = stored ?? {};
  const undone =
    wanted?.playbook === "push_out" &&
    stored?.playbook === "expedite" &&
    (stored.status === "open" ||
      (stored.status === "dismissed" && because?.key === move.key && because.from === move.to));
  if (!wanted || autonomy === "off" || undone) {
    if (last && (last.status === "open" || offered)) {
      await deps.chase.saveAsk({ ...last, status: "dismissed" });
    }
    return;
  }
  const { key, from, to } = move;
  const ask: BuildAsk = {
    ...wanted,
    poKey,
    lineKey: line.key,
    because: { key, from, to },
    status: "open",
    createdAt: IsoDateTime.parse(deps.chase.now().toISOString()),
  };
  await deps.chase.saveAsk(ask);
  if (autonomy === "lead") {
    try {
      await sendAsk(deps.chase, ask, { po: loaded.po, line });
      return;
    } catch (error) {
      // Already chased today: the request stays open and the buyer hears about it instead.
      if (!(error instanceof ChaseTooSoonError)) throw error;
    }
  }
  await tellBuyer(deps, ask, { po: loaded.po, line });
}

/** A build item got a new date from a person: see what that means for the parts it waits on. */
export async function planMoved(deps: ReverseDeps, move: PlanMove): Promise<void> {
  const claim = storageKey.planChange(move.changelogId);
  if (!(await deps.chase.claim(claim))) return;
  for (const issue of await blockersOf(deps, move.key)) {
    if (!issue.fields.parent) continue;
    await askForLine(deps, move, issue).catch((error: unknown) =>
      logFailure("reverse.line_failed", issue.key, error),
    );
  }
  await deps.chase.finish(claim, 7);
}
