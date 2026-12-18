import { z } from "zod";
import { Change } from "./change.ts";
import { IsoDate, IsoDateTime, IssueKey, SupplierId } from "./ids.ts";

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
  daysLost: z.int(),
  affected: z.array(AffectedItem),
});
export type SlipResult = z.infer<typeof SlipResult>;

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
