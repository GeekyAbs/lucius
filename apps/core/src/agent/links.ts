import type { AffectedItem } from "@lucius/domain";
import type { JiraIssue } from "./jira.ts";

/**
 * JQL builders and issue-link walking for the Expediter.
 *
 * Lucius's own data lives in the PO: `lucius.po` on the request,
 * `lucius.line` on each child item, and Forge storage for suppliers, history
 * and review cards (`packages/domain/src/keys.ts`). There is no private label
 * or property scheme here.
 */

/** PO requests touched recently. `loadPo` filters out issues that are not Lucius POs. */
export function poRequestsJql(projectKey?: string): string {
  const clauses = ["updated >= -30d"];
  if (projectKey) clauses.unshift(`project = "${projectKey}"`);
  return `${clauses.join(" AND ")} ORDER BY updated DESC`;
}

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

/** Map a Jira issue type onto the plan model's affected-item kinds. */
export function affectedKind(issue: JiraIssue): AffectedItem["kind"] {
  const name = (issue.fields.issuetype?.name ?? "").toLowerCase();
  if (name.includes("test")) return "test";
  if (name.includes("milestone")) return "milestone";
  if (name.includes("release") || name.includes("version")) return "release";
  return "task";
}
