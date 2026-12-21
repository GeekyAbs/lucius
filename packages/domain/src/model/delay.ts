import { z } from "zod";
import { IsoDate, IssueKey, addDays, daysBetween } from "../primitives/ids.ts";

/** Why a build item sits where Lucius put it: its own date, and the late parts behind the move. */
export const ItemDelay = z.object({
  /** The date it had before any part was late. */
  base: IsoDate,
  /** The date Lucius gave it. Any other date in Jira means a person re-planned it. */
  due: IsoDate,
  /** Per late line: the date first promised and the date it ships now. */
  lines: z.record(IssueKey, z.object({ from: IsoDate, to: IsoDate })),
});
export type ItemDelay = z.infer<typeof ItemDelay>;

/**
 * Where an item due on `due` lands once a line slips. Parts arrive side by side, so the longest
 * delay counts, not the sum of them.
 */
export function delayItem(
  seen: ItemDelay | null,
  due: IsoDate,
  slip: { key: IssueKey; from: IsoDate; to: IsoDate },
): ItemDelay {
  const { base, lines }: Pick<ItemDelay, "base" | "lines"> =
    seen?.due === due ? seen : { base: due, lines: {} };
  const { key, from, to } = slip;
  const late: ItemDelay["lines"] = { ...lines, [key]: { from: lines[key]?.from ?? from, to } };
  const days = Object.values(late).map((line) => daysBetween(line.from, line.to));
  const moved = addDays(base, Math.max(...days));
  return { base, due: daysBetween(due, moved) > 0 ? moved : due, lines: late };
}
