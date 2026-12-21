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

/** How the supplier answered: by email, on a call, or through the link in a chase email. */
export const Channel = z.enum(["reply", "call", "link"]);
export type Channel = z.infer<typeof Channel>;

/** The last thing the supplier said that changed a line. A link press has no words to quote. */
export const Said = z.object({
  quote: z.string().min(1).nullable(),
  channel: Channel,
  on: IsoDate,
});
export type Said = z.infer<typeof Said>;

/** Parts that came wrong, broken or short, as the buyer reported it. Kept after the rest is promised. */
export const Dispute = z.object({
  usable: z.int().nonnegative(),
  problem: z.string().min(1).max(200),
  on: IsoDate,
});
export type Dispute = z.infer<typeof Dispute>;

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
  said: Said.nullable().default(null),
  dispute: Dispute.nullable().default(null),
};

export const withinOrder = (line: { qtyOrdered: number; qtyConfirmed: number | null }) =>
  line.qtyConfirmed === null || line.qtyConfirmed <= line.qtyOrdered;
/** A dispute is about parts still owed. */
const disputeFits = (line: { qtyOrdered: number; dispute: Dispute | null }) =>
  line.dispute === null || line.dispute.usable < line.qtyOrdered;
const nothingOwed = { message: "a dispute leaves nothing owed", path: ["dispute"] };
export const overOrder = { message: "qtyConfirmed exceeds qtyOrdered", path: ["qtyConfirmed"] };

/** `lucius.line` on each line work item. The promised date is the item's due date, not stored here. */
export const LineProperty = z
  .object(lineShape)
  .refine(withinOrder, overOrder)
  .refine(disputeFits, nothingOwed);
export type LineProperty = z.infer<typeof LineProperty>;

export const LineSnapshot = z
  .object({ ...lineShape, key: IssueKey, promised: IsoDate.nullable() })
  .refine(withinOrder, overOrder)
  .refine(disputeFits, nothingOwed);
export type LineSnapshot = z.infer<typeof LineSnapshot>;

const CANCELLED = /^(won.?t (do|fix)|cancell?ed|declined|duplicate|rejected)$/i;

/** Does this Jira resolution mean the line is off the order, rather than delivered? */
export const isCancelled = (resolution: string | null | undefined): boolean =>
  CANCELLED.test(resolution ?? "");
