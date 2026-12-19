import {
  applyChanges,
  decide,
  lineSlip,
  reviewCardId,
  IsoDateTime,
  type Change,
  type CheckedReply,
  type IsoDate,
  type IssueKey,
  type LineSnapshot,
  type PoProperty,
  type ReviewCard,
  type SlipResult,
} from "@lucius/domain";
import type { AdfDoc } from "../jira/comment.ts";
import type { JiraIssue } from "../jira/client.ts";
import { blockedIssueKeys } from "../jira/links.ts";
import { loadBlockedItems } from "./graph.ts";
import { ownerNote, poNote, type ReplySummary } from "./notes.ts";

/** Everything apply touches. Writes run as the app: a trigger has no user. */
export interface PlanDeps {
  fetchIssues(keys: string[]): Promise<JiraIssue[]>;
  /** Writes `lucius.line`; the promised date is the due date, set with `setDue`. */
  saveLine(line: LineSnapshot): Promise<void>;
  setDue(key: string, due: IsoDate): Promise<void>;
  /** `internal` set means a JSM request, where visibility is explicit; unset for plain issues. */
  comment(key: string, body: AdfDoc, internal?: boolean): Promise<void>;
  saveCard(card: ReviewCard): Promise<void>;
  supplierName(po: PoProperty): Promise<string>;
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
  { po, lines }: Po,
  changes: readonly Change[],
): Promise<Omit<ReplySummary, "cards" | "unclear">> {
  const applied: ReplySummary["applied"] = [];
  const failed: string[] = [];
  for (const line of lines) {
    const { line: next, slipDays } = applyChanges(line, changes);
    if (next === line) continue;
    await deps.saveLine(next);
    if (next.promised && next.promised !== line.promised)
      await deps.setDue(line.key, next.promised);

    let slip: SlipResult | null = null;
    if (slipDays > 0) {
      const [issue] = await deps.fetchIssues([line.key]);
      const blocks = issue ? blockedIssueKeys(issue) : [];
      const items = await loadBlockedItems(blocks, (keys) => deps.fetchIssues(keys));
      slip = lineSlip({ key: line.key, from: line.promised, to: next.promised, blocks }, items);
    }
    applied.push({ lineKey: line.key, status: next.status, slip });
    if (!slip) continue;

    const quote = changes.find((c) => c.lineKey === line.key && c.kind === "ship_date");
    const cause = {
      poNumber: po.poNumber,
      lineNo: line.lineNo,
      partNumber: line.partNumber,
      supplier: await deps.supplierName(po),
      quote: quote?.evidence ?? null,
    };
    for (const item of slip.affected) {
      try {
        await deps.setDue(item.key, item.newDue);
        await deps.comment(item.key, ownerNote(item, slip, cause));
      } catch (error) {
        failed.push(item.key);
        console.error(
          JSON.stringify({
            event: "plan.redate_failed",
            key: item.key,
            message: error instanceof Error ? error.message : "unknown error",
          }),
        );
      }
    }
  }
  return { applied, failed };
}

/** The decide step for one checked supplier reply: apply what code trusts, card the rest. */
export async function applyReply(
  deps: PlanDeps,
  target: Po,
  commentId: string,
  checked: CheckedReply,
): Promise<ReplySummary> {
  const { apply, review } = decide(checked.result.changes);
  const createdAt = IsoDateTime.parse(deps.now().toISOString());
  const cards: ReviewCard[] = review.map(({ change, reasons }, n) => ({
    id: reviewCardId(target.poKey, commentId, n + 1),
    poKey: target.poKey,
    commentId,
    change,
    reasons,
    status: "open",
    createdAt,
  }));
  for (const card of cards) await deps.saveCard(card);

  const summary: ReplySummary = {
    ...(await applyToLines(deps, target, apply)),
    cards,
    unclear: checked.result.unclear.map((entry) => entry.question),
  };
  const note = poNote(summary);
  if (note) await deps.comment(target.poKey, note, true);
  return summary;
}
