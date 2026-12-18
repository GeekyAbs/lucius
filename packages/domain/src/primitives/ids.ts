import { z } from "zod";

export const IsoDate = z.iso.date().brand<"IsoDate">();
export type IsoDate = z.infer<typeof IsoDate>;

export const IsoDateTime = z.iso.datetime().brand<"IsoDateTime">();
export type IsoDateTime = z.infer<typeof IsoDateTime>;

export const IssueKey = z
  .string()
  .regex(/^[A-Z][A-Z0-9]+-\d+$/)
  .brand<"IssueKey">();
export type IssueKey = z.infer<typeof IssueKey>;

export const SupplierId = z
  .string()
  .regex(/^sup_[a-z0-9_]+$/)
  .brand<"SupplierId">();
export type SupplierId = z.infer<typeof SupplierId>;

export const Currency = z.string().regex(/^[A-Z]{3}$/);

export const Money = z.object({
  amountMinor: z.int().nonnegative(),
  currency: Currency,
});
export type Money = z.infer<typeof Money>;

const DAY_MS = 86_400_000;
const toUtcMs = (date: IsoDate) => Date.parse(`${date}T00:00:00Z`);

export function addDays(date: IsoDate, days: number): IsoDate {
  if (!Number.isInteger(days)) throw new RangeError(`addDays needs whole days, got ${days}`);
  return IsoDate.parse(new Date(toUtcMs(date) + days * DAY_MS).toISOString().slice(0, 10));
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS);
}
