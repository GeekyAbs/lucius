import { daysBetween, type IsoDate } from "../primitives/ids.ts";

/** An unreleased Jira version with a date. */
export interface Release {
  id: string;
  name: string;
  date: IsoDate;
}

export interface ReleaseMove extends Omit<Release, "date"> {
  from: IsoDate;
  to: IsoDate;
}

/**
 * Releases that can no longer hold their date, because work in them now ends later. A release
 * has slack that build work does not, so it moves only as far as its last item, never earlier.
 */
export function releaseMoves(
  work: readonly { due: IsoDate; releases: readonly Release[] }[],
): ReleaseMove[] {
  const moves = new Map<string, ReleaseMove>();
  for (const { due, releases } of work) {
    for (const { id, name, date } of releases) {
      const to = moves.get(id)?.to ?? date;
      if (daysBetween(to, due) > 0) moves.set(id, { id, name, from: date, to: due });
    }
  }
  return [...moves.values()];
}
