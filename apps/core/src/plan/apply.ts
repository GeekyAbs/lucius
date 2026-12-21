import {
  addDays,
  daysBetween,
  applyChanges,
  decide,
  delayItem,
  predictDate,
  recordPromise,
  supplierDrift,
  lineSlip,
  releaseMoves,
  reviewCardId,
  IsoDate,
  IsoDateTime,
  type Change,
  type Channel,
  type CheckedReply,
  type HistoryEvent,
  type IssueKey,
  type ItemDelay,
  type LineSnapshot,
  type PoProperty,
  type Release,
  type ReleaseMove,
  type ReviewCard,
  type SlipResult,
  type Supplier,
  type SupplierId,
} from "@lucius/domain";
import type { AdfDoc } from "../jira/comment.ts";
import type { JiraIssue } from "../jira/client.ts";
import { blockedIssueKeys } from "../jira/links.ts";
import { logFailure } from "../log.ts";
import { loadBlockedItems } from "./graph.ts";
import { ownerNote, poNote, type ReplySummary } from "./notes.ts";

/** Everything apply touches. Writes run as the app: a trigger has no user. */
export interface PlanDeps {
  fetchIssues(keys: string[]): Promise<JiraIssue[]>;
  /** Writes `lucius.line`; the promised date is the due date, set with `setDue`. */
  saveLine(line: LineSnapshot): Promise<void>;
  setDue(key: string, due: IsoDate): Promise<void>;
  setReleaseDate(id: string, date: IsoDate): Promise<void>;
  /** `internal` set means a JSM request, where visibility is explicit; unset for plain issues. */
  comment(key: string, body: AdfDoc, internal?: boolean): Promise<void>;
  /** What earlier late parts did to a build item. */
  getDelay(key: string): Promise<ItemDelay | null>;
  saveDelay(key: string, delay: ItemDelay): Promise<void>;
  saveCard(card: ReviewCard): Promise<void>;
  /** How late a line may ship since the build moved out, and whether we told the supplier. */
  pushOut(poKey: IssueKey, lineKey: IssueKey): Promise<{ until: IsoDate; offered: boolean } | null>;
  getHistory(supplierId: SupplierId): Promise<HistoryEvent[]>;
  updateHistory(
    supplierId: SupplierId,
    change: (latest: readonly HistoryEvent[]) => readonly HistoryEvent[],
  ): Promise<void>;
  getSupplier(supplierId: SupplierId): Promise<Supplier | undefined>;
  now(): Date;
}

interface Po {
  poKey: IssueKey;
  po: PoProperty;
  lines: LineSnapshot[];
}

/** Apply changes to their lines, then move and tell everything a slipped line blocks. */
export async function applyToLines(
  deps: PlanDeps,
  { poKey, po, lines }: Po,
  changes: readonly Change[],
  channel: Channel = "reply",
  /** The day the supplier said it; a buyer approving a card later is not a new statement. */
  saidOn?: IsoDate,
): Promise<Omit<ReplySummary, "cards" | "unclear" | "leadTimes">> {
  const applied: ReplySummary["applied"] = [];
  const moved: string[] = [];
  const failed: string[] = [];
  const cut: string[] = [];
  const releases = new Map<string, ReleaseMove>();
  /** Release dates Jira refused, by version id: two projects can both have a 1.0. */
  const stuck = new Map<string, ReleaseMove>();
  /** Work re-dated so far, over every line: two lines can push one release, and the later date wins. */
  const landed: { due: IsoDate; releases: Release[] }[] = [];
  const at = IsoDateTime.parse(deps.now().toISOString());
  const today = IsoDate.parse(at.slice(0, 10));
  // Predictions are a bonus: without the history the reply still moves the plan.
  const history = await deps.getHistory(po.supplierId).catch((error: unknown) => {
    logFailure("plan.history_unread", po.supplierId, error);
    return [];
  });
  const drift = supplierDrift(history);
  // Everything the new dates need is read before the first write, so a failed read moves nothing.
  const redated = lines.filter(({ key }) =>
    changes.some((c) => c.lineKey === key && c.kind === "ship_date"),
  );
  // Other changes land without the supplier record.
  const supplier = redated.length > 0 ? await deps.getSupplier(po.supplierId) : undefined;
  /** Days the plan adds to a promise, for a supplier it is set to trust only past their promise. */
  const usualDelay = supplier?.planOn === "predicted" ? Math.max(0, drift?.days ?? 0) : 0;
  const rooms = new Map(
    await Promise.all(
      redated.map(async ({ key }) => [key, await deps.pushOut(poKey, key)] as const),
    ),
  );
  for (const line of lines) {
    const room = rooms.get(line.key);
    const { line: changed, slipDays } = applyChanges(line, changes, room?.until);
    if (changed === line) continue;
    // The date is what people ask about, so its sentence wins over the others.
    const mine = changes.filter(({ lineKey }) => lineKey === line.key);
    const told = mine.find(({ kind }) => kind === "ship_date") ?? mine[0];
    // They pressed a button in the email, so there are no words to show.
    const quote = channel === "link" ? null : (told?.evidence ?? null);
    const next = {
      ...changed,
      // Without the history, an unchanged date keeps the prediction it had.
      predicted:
        drift || changed.promised !== line.promised
          ? predictDate(changed.promised, drift, today)
          : line.predicted,
      said: { quote, channel, on: saidOn ?? today },
    };
    // Read the whole chain before writing anything, so a failed read moves nothing.
    let slip: SlipResult | null = null;
    const delays = new Map<string, ItemDelay>();
    let releasesOf = new Map<string, Release[]>();
    if (slipDays > 0 && next.promised) {
      const [issue] = await deps.fetchIssues([line.key]);
      const blocks = issue ? blockedIssueKeys(issue) : [];
      const graph = await loadBlockedItems(blocks, (keys) => deps.fetchIssues(keys));
      if (graph.truncated) cut.push(line.key);
      releasesOf = graph.releases;
      const from = addDays(next.promised, -slipDays);
      // From the first promise to the likely arrival, so the usual delay counts once however often they slip.
      const likely = addDays(next.promised, usualDelay);
      const planned = usualDelay > 0 && daysBetween(likely, today) > 0 ? today : likely;
      const moves = lineSlip({ key: line.key, from, to: next.promised, blocks }, graph.items);
      // The work moves by the days past the room; people read the date the supplier had promised.
      slip = moves && { ...moves, from: line.promised ?? from };
      for (const { key, oldDue } of slip?.affected ?? []) {
        const seen = await deps.getDelay(key);
        delays.set(key, delayItem(seen, oldDue, { key: line.key, from, to: planned }));
      }
      // Another late part may already have moved an item this far; then there is nothing to tell.
      if (slip) {
        const affected = slip.affected.map((item) => ({
          ...item,
          newDue: delays.get(item.key)?.due ?? item.newDue,
        }));
        slip = { ...slip, affected: affected.filter((item) => item.newDue !== item.oldDue) };
      }
    }

    await deps.saveLine(next);
    const { promised } = next;
    if (promised && promised !== line.promised) {
      await deps.setDue(line.key, promised);
      const order = { supplierId: po.supplierId, poNumber: po.poNumber, lineNo: line.lineNo };
      await deps
        .updateHistory(po.supplierId, (latest) =>
          recordPromise(latest, order, {
            from: line.promised,
            to: promised,
            at,
            agreed: room?.offered === true && daysBetween(promised, room.until) >= 0,
          }),
        )
        .catch((error: unknown) => logFailure("plan.history_failed", line.key, error));
    }
    applied.push({
      lineKey: line.key,
      status: next.status,
      slip,
      predicted: drift && next.predicted,
    });
    if (!slip) continue;

    const cause = {
      poNumber: po.poNumber,
      lineNo: line.lineNo,
      partNumber: line.partNumber,
      supplier: supplier?.name ?? po.supplierId,
      usualDelay,
      quote,
      channel,
    };
    for (const item of slip.affected) {
      const delay = delays.get(item.key);
      delays.delete(item.key);
      try {
        // Before the date: a moved item without a record would have its delay counted again.
        if (delay) await deps.saveDelay(item.key, delay);
        await deps.setDue(item.key, item.newDue);
        moved.push(item.key);
        landed.push({ due: item.newDue, releases: releasesOf.get(item.key) ?? [] });
      } catch (error) {
        failed.push(item.key);
        logFailure("plan.redate_failed", item.key, error);
        continue;
      }
      await deps.comment(item.key, ownerNote(item, slip, cause)).catch((error: unknown) => {
        logFailure("plan.note_failed", item.key, error);
      });
    }
    for (const move of releaseMoves(landed)) {
      if ([releases, stuck].some((tried) => tried.get(move.id)?.to === move.to)) continue;
      try {
        await deps.setReleaseDate(move.id, move.to);
        releases.set(move.id, move);
        stuck.delete(move.id);
      } catch (error) {
        stuck.set(move.id, move);
        logFailure("plan.release_failed", move.id, error);
      }
    }
    // What is left did not move, but this line now holds it up too.
    for (const [key, delay] of delays) {
      await deps.saveDelay(key, delay).catch((error: unknown) => {
        logFailure("plan.delay_unsaved", key, error);
      });
    }
  }
  failed.push(...[...stuck.values()].map(({ id, name }) => `release ${name} (version ${id})`));
  return { applied, moved, releases: [...releases.values()], failed, cut };
}

/** The decide step for one checked supplier reply or call: apply what code trusts, card the rest. */
export async function applyReply(
  deps: PlanDeps,
  target: Po,
  commentId: string,
  checked: CheckedReply,
  channel: Channel = "reply",
): Promise<ReplySummary> {
  const { apply, review } = decide(checked.result.changes, target.lines);
  const createdAt = IsoDateTime.parse(deps.now().toISOString());
  const cards: ReviewCard[] = review.map(({ change, reasons }, n) => ({
    id: reviewCardId(target.poKey, commentId, n + 1),
    poKey: target.poKey,
    commentId,
    change,
    reasons,
    channel,
    status: "open",
    createdAt,
  }));
  for (const card of cards) await deps.saveCard(card);

  const summary: ReplySummary = {
    ...(await applyToLines(deps, target, apply, channel)),
    cards,
    unclear: checked.result.unclear.map((entry) => entry.question),
    leadTimes: apply.flatMap(({ kind, lineKey, value }) =>
      kind === "lead_time" ? [{ lineKey, days: value }] : [],
    ),
  };
  const note = poNote(summary, channel);
  if (note) await deps.comment(target.poKey, note, true);
  return summary;
}

/** A supplier's answer on the confirm page. They pressed a button, so nobody is shown a quote. */
export async function applyLinkAnswer(deps: PlanDeps, target: Po, change: Change): Promise<void> {
  const summary = await applyToLines(deps, target, [change], "link");
  const note = poNote({ ...summary, cards: [], unclear: [], leadTimes: [] }, "link");
  if (note) await deps.comment(target.poKey, note, true);
}
