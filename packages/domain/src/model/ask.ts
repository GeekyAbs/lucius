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

/**
 * The other open requests one email settles along with `ask`: same order, same question, same
 * date. An order gets one email a day, so sending them apart would hold the rest back.
 */
export const sentAlongWith = (ask: BuildAsk, asks: readonly BuildAsk[]): BuildAsk[] =>
  asks.filter(
    (other) =>
      other.lineKey !== ask.lineKey &&
      other.status === "open" &&
      other.poKey === ask.poKey &&
      other.playbook === ask.playbook &&
      other.askFor === ask.askFor,
  );

/** When a part is needed: the first dated item it blocks. */
export const earliestDue = (dues: readonly (IsoDate | null)[]): IsoDate | null =>
  dues
    .filter((due) => due !== null)
    .sort()
    .at(0) ?? null;

/**
 * What to ask of a line when the day it is needed moves from `before` to `after`. Needed ahead
 * of the promise: ship sooner. Otherwise the supplier may have the days the build gained, on top
 * of any push-out already `offered`, but never past `after`.
 */
export function buildAsk(
  promised: IsoDate | null,
  before: IsoDate | null,
  after: IsoDate | null,
  offered: IsoDate | null = null,
): Pick<BuildAsk, "playbook" | "askFor"> | null {
  if (!promised || !after || before === after) return null;
  if (daysBetween(after, promised) > 0) return { playbook: "expedite", askFor: after };
  if (!before) return null;
  const base = offered && daysBetween(promised, offered) > 0 ? offered : promised;
  const shifted = addDays(base, daysBetween(before, after));
  const askFor = daysBetween(shifted, after) >= 0 ? shifted : after;
  return daysBetween(promised, askFor) > 0 ? { playbook: "push_out", askFor } : null;
}
