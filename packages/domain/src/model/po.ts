import { z } from "zod";
import { Currency, IsoDate, IssueKey, Money, SupplierId } from "../primitives/ids.ts";

/** `lucius.po` on the PO request. */
export const PoProperty = z.object({
  poNumber: z.string().min(1),
  supplierId: SupplierId,
  currency: Currency,
  orderedOn: IsoDate,
});
export type PoProperty = z.infer<typeof PoProperty>;

export const LineStatus = z.enum([
  "pending",
  "confirmed",
  "partial",
  "delayed",
  "disputed",
  "received",
]);
export type LineStatus = z.infer<typeof LineStatus>;

const lineShape = {
  poKey: IssueKey,
  lineNo: z.int().positive(),
  partNumber: z.string().min(1),
  description: z.string(),
  qtyOrdered: z.int().positive(),
  qtyConfirmed: z.int().nonnegative().nullable(),
  uom: z.string().min(1),
  unitPrice: Money,
  predicted: IsoDate.nullable(),
  status: LineStatus,
};

export const withinOrder = (line: { qtyOrdered: number; qtyConfirmed: number | null }) =>
  line.qtyConfirmed === null || line.qtyConfirmed <= line.qtyOrdered;
export const overOrder = { message: "qtyConfirmed exceeds qtyOrdered", path: ["qtyConfirmed"] };

/** `lucius.line` on each line work item. The promised date is the item's due date, not stored here. */
export const LineProperty = z.object(lineShape).refine(withinOrder, overOrder);
export type LineProperty = z.infer<typeof LineProperty>;

export const LineSnapshot = z
  .object({ ...lineShape, key: IssueKey, promised: IsoDate.nullable() })
  .refine(withinOrder, overOrder);
export type LineSnapshot = z.infer<typeof LineSnapshot>;

const CANCELLED = /^(won.?t (do|fix)|cancell?ed|declined|duplicate|rejected)$/i;

/** Does this Jira resolution mean the line is off the order, rather than delivered? */
export const isCancelled = (resolution: string | null | undefined): boolean =>
  CANCELLED.test(resolution ?? "");
