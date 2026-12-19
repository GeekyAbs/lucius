import { z } from "zod";
import { Change } from "../reader/change.ts";
import {
  IsoDate,
  IsoDateTime,
  IssueKey,
  SupplierId,
  addDays,
  daysBetween,
} from "../primitives/ids.ts";

export const PlanKind = z.enum(["task", "test", "milestone"]);
export type PlanKind = z.infer<typeof PlanKind>;

/** Label on every demo build-plan item the loader creates. */
export const PLAN_LABEL = "lucius-plan";

/** Build-plan items carry their kind as a label: project issue types differ across sites. */
export function planKindLabel(kind: PlanKind): string {
  return `lucius-kind-${kind}`;
}

export function planKindFromLabels(labels: readonly string[] | undefined): PlanKind | undefined {
  if (!labels) return undefined;
  return PlanKind.options.find((kind) => labels.includes(planKindLabel(kind)));
}

export const AffectedItem = z.object({
  /** Issue key, or the version id for a release. */
  key: z.string().min(1),
  kind: z.enum([...PlanKind.options, "release"]),
  summary: z.string(),
  ownerAccountId: z.string().nullable(),
  /** Display name for mentions and the UI; null when unassigned. */
  ownerName: z.string().nullable(),
  via: IssueKey,
  oldDue: IsoDate,
  newDue: IsoDate,
});
export type AffectedItem = z.infer<typeof AffectedItem>;

export const SlipResult = z.object({
  lineKey: IssueKey,
  from: IsoDate,
  to: IsoDate,
  affected: z.array(AffectedItem),
});
export type SlipResult = z.infer<typeof SlipResult>;

/** An item a PO line blocks, directly or further down, as read from Jira. */
export interface BlockedItem extends Omit<AffectedItem, "via" | "oldDue" | "newDue"> {
  due: IsoDate | null;
  /** Keys this item blocks in turn. */
  blocks: readonly string[];
}

/**
 * Slip propagation over "blocks" links: a line that moves from `from` to `to` pushes every
 * item reachable from it by the same number of days. No slack is assumed, so this is the
 * worst case. Undated items are left out rather than guessed, but still pass the slip on.
 */
export function lineSlip(
  line: { key: IssueKey; from: IsoDate | null; to: IsoDate | null; blocks: readonly string[] },
  items: readonly BlockedItem[],
): SlipResult | null {
  const { from, to } = line;
  if (!from || !to) return null;
  const days = daysBetween(from, to);
  if (days <= 0) return null;

  const byKey = new Map(items.map((item) => [item.key, item]));
  const seen = new Set<string>([line.key]);
  const affected: AffectedItem[] = [];
  const queue: { key: string; via: IssueKey }[] = line.blocks.map((key) => ({
    key,
    via: line.key,
  }));
  for (let next = queue.shift(); next; next = queue.shift()) {
    const item = byKey.get(next.key);
    if (!item || seen.has(item.key)) continue;
    seen.add(item.key);
    const { due, blocks, ...rest } = item;
    if (due) affected.push({ ...rest, via: next.via, oldDue: due, newDue: addDays(due, days) });
    // A release is keyed by version id and blocks nothing further.
    const via = IssueKey.safeParse(item.key).data;
    if (via) queue.push(...blocks.map((key) => ({ key, via })));
  }
  return { lineKey: line.key, from, to, affected };
}

export const ReviewCard = z.object({
  id: z.string().min(1),
  poKey: IssueKey,
  commentId: z.string().nullable(),
  change: Change,
  reasons: z.array(z.string()).min(1),
  status: z.enum(["open", "confirmed", "corrected", "dismissed"]),
  createdAt: IsoDateTime,
});
export type ReviewCard = z.infer<typeof ReviewCard>;

const historyBase = { supplierId: SupplierId, poNumber: z.string().min(1), at: IsoDateTime };

/** Keyed by PO number and line number so past orders need no Jira issue. */
export const HistoryEvent = z.discriminatedUnion("kind", [
  z.object({
    ...historyBase,
    kind: z.literal("promise"),
    lineNo: z.int().positive(),
    promised: IsoDate,
  }),
  z.object({
    ...historyBase,
    kind: z.literal("actual"),
    lineNo: z.int().positive(),
    received: IsoDate,
  }),
  z.object({ ...historyBase, kind: z.literal("reply"), hours: z.number().nonnegative() }),
]);
export type HistoryEvent = z.infer<typeof HistoryEvent>;
