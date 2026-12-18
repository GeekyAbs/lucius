import { z } from "zod";
import { Currency, IsoDate, IssueKey, Money, SupplierId } from "./ids.ts";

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

/** `lucius.line` on each line work item. The promised date is the item's due date, not stored here. */
export const LineProperty = z.object({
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
});
export type LineProperty = z.infer<typeof LineProperty>;

export const LineSnapshot = LineProperty.extend({
  key: IssueKey,
  promised: IsoDate.nullable(),
});
export type LineSnapshot = z.infer<typeof LineSnapshot>;
