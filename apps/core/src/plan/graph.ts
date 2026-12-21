import { IsoDate, type BlockedItem, type Release } from "@lucius/domain";
import type { JiraIssue } from "../jira/client.ts";
import { affectedKind, blockedIssueKeys } from "../jira/links.ts";

/** A Jira issue as a plan item for `lineSlip`. */
function toBlockedItem(issue: JiraIssue): BlockedItem {
  return {
    key: issue.key,
    kind: affectedKind(issue),
    summary: issue.fields.summary ?? issue.key,
    ownerAccountId: issue.fields.assignee?.accountId ?? null,
    ownerName: issue.fields.assignee?.displayName ?? null,
    due: IsoDate.safeParse(issue.fields.duedate).data ?? null,
    blocks: blockedIssueKeys(issue),
  };
}

/** The dated releases an issue belongs to that are still to come. */
function openReleases(issue: JiraIssue): Release[] {
  return (issue.fields.fixVersions ?? []).flatMap(
    ({ id, name, releaseDate, released, archived }) => {
      const date = IsoDate.safeParse(releaseDate).data;
      return date && !released && !archived ? [{ id, name, date }] : [];
    },
  );
}

/** Everything reachable from `roots` over "blocks" links, fetched a level at a time, up to `max`. */
export async function loadBlockedItems(
  roots: readonly string[],
  fetch: (keys: string[]) => Promise<JiraIssue[]>,
  max = 50,
): Promise<{ items: BlockedItem[]; releases: Map<string, Release[]>; truncated: boolean }> {
  const items = new Map<string, BlockedItem>();
  const releases = new Map<string, Release[]>();
  const asked = new Set<string>();
  let pending = [...new Set(roots)];
  while (pending.length > 0 && asked.size < max) {
    const batch = pending.slice(0, max - asked.size);
    pending = pending.slice(batch.length);
    for (const key of batch) asked.add(key);
    for (const issue of await fetch(batch)) {
      items.set(issue.key, toBlockedItem(issue));
      releases.set(issue.key, openReleases(issue));
      for (const key of blockedIssueKeys(issue)) {
        if (!asked.has(key) && !pending.includes(key)) pending.push(key);
      }
    }
  }
  return { items: [...items.values()], releases, truncated: pending.length > 0 };
}
