import { isJiraKey } from "@lucius/domain";
import type { JiraIssue } from "./jira.ts";

/** Constants that make up Lucius's own contract with the Jira site. */
export const PO_LINE_LABEL = "lucius-po-line";
export const PREDICTED_DATE_PROPERTY = "lucius.predicted-date";
export const EVIDENCE_PROPERTY = "lucius.evidence";
export const REVIEW_STATUS_PROPERTY = "lucius.review-status";
export const SUPPLIER_HISTORY_PROPERTY = "lucius.supplier-history";
export const SUPPLIER_LOCATION_PROPERTY = "lucius.supplier-location";

/** Escapes a value for a JQL string literal. */
export function escapeJql(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function quoteJql(value: string): string {
  return `"${escapeJql(value)}"`;
}

/** Open PO lines that are past their promised date. */
export function atRiskLinesJql(projectKey?: string): string {
  const clauses = [
    `labels = ${quoteJql(PO_LINE_LABEL)}`,
    "statusCategory != Done",
    "duedate <= now()",
  ];
  if (projectKey) clauses.unshift(`project = ${quoteJql(projectKey)}`);
  return `${clauses.join(" AND ")} ORDER BY duedate ASC`;
}

/** A batch read by key. Callers must validate every key first. */
export function issuesByKeysJql(keys: readonly string[]): string {
  return `key in (${keys.join(", ")})`;
}

/**
 * Issues this one blocks (outward "blocks" links), which is how a PO line holds
 * up build tasks, test slots and milestones.
 */
export function blockedIssueKeys(issue: JiraIssue): string[] {
  const keys = new Set<string>();
  for (const link of issue.fields.issuelinks ?? []) {
    if (link.type?.name?.toLowerCase() !== "blocks") continue;
    if (link.outwardIssue) keys.add(link.outwardIssue.key);
  }
  return [...keys];
}

/** Issues that block this one (inward "blocks" links). */
export function blockingIssueKeys(issue: JiraIssue): string[] {
  const keys = new Set<string>();
  for (const link of issue.fields.issuelinks ?? []) {
    if (link.type?.name?.toLowerCase() !== "blocks") continue;
    if (link.inwardIssue) keys.add(link.inwardIssue.key);
  }
  return [...keys];
}

/** Whole days from one ISO date to another, never negative. */
export function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  if (Number.isNaN(from) || Number.isNaN(to)) return 0;
  return Math.max(0, Math.ceil((to - from) / 86_400_000));
}

export function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** Open child work items of a PO request, falling back to the issue itself. */
export function lineKeysOf(issue: JiraIssue): string[] {
  const openSubtasks = (issue.fields.subtasks ?? [])
    .filter((subtask) => {
      const category = subtask.fields?.status?.statusCategory?.key;
      return category?.toLowerCase() !== "done";
    })
    .map((subtask) => subtask.key)
    .filter(isJiraKey);

  if (openSubtasks.length > 0) return openSubtasks;
  return [issue.key];
}
