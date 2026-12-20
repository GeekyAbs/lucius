import { planKindFromLabels, type AffectedItem } from "@lucius/domain";
import type { JiraIssue } from "./client.ts";

/**
 * JQL builders and issue-link walking for the Expediter.
 *
 * Lucius's own data lives in the PO: `lucius.po` on the request,
 * `lucius.line` on each child item, and Forge storage for suppliers, history
 * and review cards (`packages/domain/src/keys.ts`). There is no private label
 * or property scheme here.
 */

/**
 * Dated PO lines not yet received. `luciusLineStatus` is `lucius.line` status, indexed
 * by the `jira:entityProperty` module; `!=` also skips issues without the property.
 */
export function openLinesJql(projectKey?: string): string {
  const clauses = ['luciusLineStatus != "received"', "duedate is not EMPTY"];
  if (projectKey) clauses.unshift(`project = "${projectKey}"`);
  return `${clauses.join(" AND ")} ORDER BY duedate ASC`;
}

/** Every PO line still to arrive, dated or not. */
export const unreceivedLinesJql = () => 'luciusLineStatus != "received" ORDER BY duedate ASC';

/** The same for one service space, or the whole site. */
export const openPartsJql = (projectKey: string | null) =>
  `${projectKey ? `project = "${projectKey}" AND ` : ""}${unreceivedLinesJql()}`;

/** Every PO line, received or not. */
export const allLinesJql = () => "luciusLineStatus is not EMPTY ORDER BY key ASC";

export function issuesByKeysJql(keys: readonly string[]): string {
  return `key in (${keys.join(", ")})`;
}

function linkedKeys(issue: JiraIssue, side: "inward" | "outward"): string[] {
  const keys = new Set<string>();
  for (const link of issue.fields.issuelinks ?? []) {
    if (link.type?.name?.toLowerCase() !== "blocks") continue;
    const target = side === "inward" ? link.inwardIssue : link.outwardIssue;
    if (target) keys.add(target.key);
  }
  return [...keys];
}

/** Issues this one blocks (outward "blocks" links). */
export function blockedIssueKeys(issue: JiraIssue): string[] {
  return linkedKeys(issue, "outward");
}

/** Issues that block this one (inward "blocks" links). */
export function blockingIssueKeys(issue: JiraIssue): string[] {
  return linkedKeys(issue, "inward");
}

/** Map a build item onto the plan model's affected-item kinds: label first, then issue type. */
export function affectedKind(issue: JiraIssue): AffectedItem["kind"] {
  const labelled = planKindFromLabels(issue.fields.labels);
  if (labelled) return labelled;
  const name = issue.fields.issuetype?.name ?? "";
  if (/\btests?\b/i.test(name)) return "test";
  if (/\bmilestones?\b/i.test(name)) return "milestone";
  if (/\b(release|version)s?\b/i.test(name)) return "release";
  return "task";
}
