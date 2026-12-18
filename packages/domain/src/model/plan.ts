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

export const AffectedItem = z.object({
  /** Issue key, or the version id for a release. */
  key: z.string().min(1),
  kind: z.enum(["task", "test", "milestone", "release"]),
  summary: z.string(),
  ownerAccountId: z.string().nullable(),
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

/** An item a PO line blocks, as read from Jira. */
export interface BlockedItem extends Omit<AffectedItem, "via" | "oldDue" | "newDue"> {
  due: IsoDate | null;
}

/**
 * One hop of slip propagation: a line predicted after its promise pushes every item it
 * blocks by the same number of days. No slack is assumed, so this is the worst case.
 * Undated items are left out rather than guessed.
 */
export function lineSlip(
  line: { key: IssueKey; promised: IsoDate | null; predicted: IsoDate | null },
  blocked: readonly BlockedItem[],
): SlipResult | null {
  const { promised, predicted } = line;
  if (!promised || !predicted) return null;
  const days = daysBetween(promised, predicted);
  if (days <= 0) return null;
  return {
    lineKey: line.key,
    from: promised,
    to: predicted,
    affected: blocked.flatMap(({ due, ...item }) =>
      due ? [{ ...item, via: line.key, oldDue: due, newDue: addDays(due, days) }] : [],
    ),
  };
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
