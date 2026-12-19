import { IsoDate, type BlockedItem } from "@lucius/domain";
import type { JiraIssue } from "../agent/jira.ts";
import { affectedKind, blockedIssueKeys } from "../agent/links.ts";

/** A Jira issue as a plan item for `lineSlip`. */
function toBlockedItem(issue: JiraIssue): BlockedItem {
  return {
    key: issue.key,
    kind: affectedKind(issue),
    summary: issue.fields.summary ?? issue.key,
    ownerAccountId: issue.fields.assignee?.accountId ?? null,
    due: IsoDate.safeParse(issue.fields.duedate).data ?? null,
    blocks: blockedIssueKeys(issue),
  };
}

/** Everything reachable from `roots` over "blocks" links, fetched a level at a time, up to `max`. */
export async function loadBlockedItems(
  roots: readonly string[],
  fetch: (keys: string[]) => Promise<JiraIssue[]>,
  max = 50,
): Promise<BlockedItem[]> {
  const items = new Map<string, BlockedItem>();
  let frontier = [...new Set(roots)];
  while (frontier.length > 0 && items.size < max) {
    const found = await fetch(frontier.slice(0, max - items.size));
    for (const issue of found) items.set(issue.key, toBlockedItem(issue));
    frontier = [...new Set(found.flatMap(blockedIssueKeys))].filter((key) => !items.has(key));
  }
  return [...items.values()];
}
