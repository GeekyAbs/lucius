import { z } from "zod";
import { IsoDate, IsoDateTime, IssueKey, addDays, daysBetween } from "../primitives/ids.ts";

/** A request to a supplier because the build moved, not because they did. */
export const BuildAsk = z.object({
  poKey: IssueKey,
  lineKey: IssueKey,
  playbook: z.enum(["expedite", "push_out"]),
  /** The ship date to ask for. */
  askFor: IsoDate,
  /** The work item that moved. */
  because: z.object({ key: IssueKey, from: IsoDate.nullable(), to: IsoDate }),
  status: z.enum(["open", "sent", "dismissed"]),
  createdAt: IsoDateTime,
});
export type BuildAsk = z.infer<typeof BuildAsk>;

/** When a part is needed: the first dated item it blocks. */
export const earliestDue = (dues: readonly (IsoDate | null)[]): IsoDate | null =>
  dues
    .filter((due) => due !== null)
    .sort()
    .at(0) ?? null;

/**
 * What to ask of a line when the day it is needed moves from `before` to `after`. Needed ahead
 * of the promise: ship sooner. Needed later: the supplier may have those days, never past `after`.
 */
export function buildAsk(
  promised: IsoDate | null,
  before: IsoDate | null,
  after: IsoDate | null,
): Pick<BuildAsk, "playbook" | "askFor"> | null {
  if (!promised || !after || before === after) return null;
  if (daysBetween(after, promised) > 0) {
    const later = before !== null && daysBetween(before, after) > 0;
    return later ? null : { playbook: "expedite", askFor: after };
  }
  const gained = before ? daysBetween(before, after) : 0;
  if (gained <= 0) return null;
  const shifted = addDays(promised, gained);
  const askFor = daysBetween(shifted, after) >= 0 ? shifted : after;
  return daysBetween(promised, askFor) > 0 ? { playbook: "push_out", askFor } : null;
}
