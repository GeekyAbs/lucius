import api, { assumeTrustedRoute, authorize } from "@forge/api";
import { blockedIssueKeys } from "./links.ts";
import { commentPayload, type AdfDoc } from "./comment.ts";

/**
 * The slice of the Jira Cloud REST API core needs.
 *
 * The agent's reads run as the invoking user, so it only sees what they can see:
 * https://developer.atlassian.com/platform/forge/read-jira-issues-with-a-rovo-mcp-tool/
 * Comments are posted as the app, so they show as Lucius, after the Authorize API
 * checks the user may comment (see `canAddComments`). The plan step (`plan/`) reads and
 * writes as the app with `asApp`, because a supplier reply has no user behind it.
 */

export interface JiraIssueLink {
  id: string;
  type?: { name?: string; inward?: string; outward?: string };
  inwardIssue?: { key: string };
  outwardIssue?: { key: string };
}

interface JiraIssueFields {
  summary?: string;
  duedate?: string | null;
  status?: { name?: string; statusCategory?: { key?: string } };
  issuetype?: { name?: string; subtask?: boolean };
  project?: { id?: string; key?: string; name?: string };
  reporter?: { accountId?: string; displayName?: string; accountType?: string };
  assignee?: { accountId?: string; displayName?: string } | null;
  issuelinks?: JiraIssueLink[];
  labels?: string[];
  fixVersions?: {
    id: string;
    name: string;
    releaseDate?: string;
    released?: boolean;
    archived?: boolean;
  }[];
  parent?: { key: string; fields?: JiraIssueFields };
  subtasks?: { key: string; fields?: JiraIssueFields }[];
  resolution?: { name?: string } | null;
  statuscategorychangedate?: string | null;
  [customField: `customfield_${string}`]: unknown;
}

export interface JiraIssue {
  id: string;
  key: string;
  fields: JiraIssueFields;
  /** Entity properties, when the search asked for them. Anyone can edit them, so parse before use. */
  properties?: Record<string, unknown>;
}

export interface CommentResult {
  id: string;
}

/** Fields every read asks for, so links and child work items arrive in one call. */
const ISSUE_FIELDS = [
  "summary",
  "duedate",
  "status",
  "issuetype",
  "project",
  "reporter",
  "assignee",
  "issuelinks",
  "labels",
  "fixVersions",
  "parent",
  "subtasks",
  "resolution",
  "statuscategorychangedate",
] as const;

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  asApp?: boolean;
}

interface ForgeRequestInit {
  method: string;
  headers: Record<string, string>;
  body?: string;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const init: ForgeRequestInit = {
    method: options.method ?? "GET",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
  };
  if (options.body !== undefined) init.body = JSON.stringify(options.body);

  // Every dynamic segment above goes through encodeURIComponent, so the path is safe.
  const client = options.asApp ? api.asApp() : api.asUser();
  const response = await client.requestJira(assumeTrustedRoute(path), init);

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    const error = new Error(`Jira ${response.status} on ${path}: ${detail.slice(0, 300)}`);
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }

  // Some writes (entity properties, issue edits) succeed with an empty body.
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export interface SearchResult {
  issues: JiraIssue[];
  isLast: boolean;
  nextPageToken?: string;
  /** True when the caller's cap was reached before Jira ran out of results. */
  truncated: boolean;
}

/** JQL results up to `maxResults`, following continuation tokens. */
export async function searchIssues(
  jql: string,
  maxResults = 50,
  { asApp = false, properties }: { asApp?: boolean; properties?: string[] } = {},
): Promise<SearchResult> {
  const issues: JiraIssue[] = [];
  let nextPageToken: string | undefined;
  let isLast = false;

  for (let page = 0; page < 10 && !isLast && issues.length < maxResults; page += 1) {
    const response = await request<{
      issues?: JiraIssue[];
      isLast?: boolean;
      nextPageToken?: string;
    }>("/rest/api/3/search/jql", {
      method: "POST",
      body: {
        jql,
        fields: [...ISSUE_FIELDS],
        ...(properties ? { properties } : {}),
        maxResults: Math.min(100, maxResults - issues.length),
        ...(nextPageToken ? { nextPageToken } : {}),
      },
      asApp,
    });

    issues.push(...(response.issues ?? []));
    nextPageToken = response.nextPageToken;
    isLast = response.isLast ?? !nextPageToken;
  }

  return {
    issues: issues.slice(0, maxResults),
    isLast,
    ...(nextPageToken ? { nextPageToken } : {}),
    truncated: !isLast,
  };
}

/** Most keys Jira takes in one bulk read. */
const BULK_KEYS = 100;

/**
 * Issues by key, in the order asked; ones that are gone or hidden are left out. Not a search:
 * `key in (...)` lags behind writes, and finds nothing at all for keys a deleted space had before.
 * https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-bulkfetch-post
 */
export async function getIssues(
  keys: readonly string[],
  { asApp = false, properties }: { asApp?: boolean; properties?: string[] } = {},
): Promise<JiraIssue[]> {
  const wanted = [...new Set(keys.map((key) => key.toUpperCase()))];
  const pages: Promise<{ issues?: JiraIssue[] }>[] = [];
  for (let at = 0; at < wanted.length; at += BULK_KEYS) {
    pages.push(
      request("/rest/api/3/issue/bulkfetch", {
        method: "POST",
        body: {
          issueIdsOrKeys: wanted.slice(at, at + BULK_KEYS),
          fields: [...ISSUE_FIELDS],
          ...(properties ? { properties } : {}),
        },
        asApp,
      }),
    );
  }
  const found = (await Promise.all(pages)).flatMap(({ issues }) => issues ?? []);
  const byKey = new Map(found.map((issue) => [issue.key, issue]));
  return wanted.flatMap((key) => byKey.get(key) ?? []);
}

export async function getIssue(
  key: string,
  fields: readonly string[] = ISSUE_FIELDS,
): Promise<JiraIssue> {
  const query = fields.map((field) => encodeURIComponent(field)).join(",");
  return request<JiraIssue>(`/rest/api/3/issue/${encodeURIComponent(key)}?fields=${query}`);
}

/** A comment on an issue. Visibility is always explicit: JSM defaults vary by site. */
export async function addComment(
  key: string,
  body: string | AdfDoc,
  isPublic = false,
): Promise<CommentResult> {
  const result = await request<CommentResult>(
    `/rest/api/3/issue/${encodeURIComponent(key)}/comment`,
    { method: "POST", body: commentPayload(body, isPublic), asApp: true },
  );

  return { id: result.id };
}

/** Build tasks, test slots and milestones this PO line blocks. */
export async function blockedBuildKeys(lineKey: string): Promise<string[]> {
  return blockedIssueKeys(await getIssue(lineKey, ["issuelinks"]));
}

/** Whether the invoking user may comment on this issue. */
export async function canAddComments(issueId: string): Promise<boolean> {
  const check = authorize().onJiraIssue(issueId).canAddComments;
  if (!check) return false;
  return (await check()) === true;
}

/** Whether the invoking user may edit this issue. */
export async function canEditIssue(issueId: string): Promise<boolean> {
  const check = authorize().onJiraIssue(issueId).canEdit;
  if (!check) return false;
  return (await check()) === true;
}
