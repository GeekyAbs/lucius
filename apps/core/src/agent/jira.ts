import api, { assumeTrustedRoute } from "@forge/api";
import { commentPayload } from "./protocol.ts";

/**
 * The slice of the Jira Cloud REST API the Expediter needs.
 *
 * Every call runs as the app (`api.asApp()`). Rovo action functions and MCP
 * tools are not UI Kit modules, so `api.asUser()` is not available there.
 * Supplier comments are therefore authored by the app; review-card writes
 * record the caller's account from the module context when Jira provides one.
 * Authorization is the caller being authenticated to the site the app is
 * installed on, plus the app's declared scopes.
 */

export interface JiraIssueLink {
  id: string;
  type?: { name?: string; inward?: string; outward?: string };
  inwardIssue?: { key: string };
  outwardIssue?: { key: string };
}

export interface JiraIssueFields {
  summary?: string;
  duedate?: string | null;
  status?: { name?: string; statusCategory?: { key?: string } };
  issuetype?: { name?: string; subtask?: boolean };
  project?: { key?: string; name?: string };
  reporter?: { accountId?: string; displayName?: string; accountType?: string };
  assignee?: { accountId?: string; displayName?: string } | null;
  issuelinks?: JiraIssueLink[];
  labels?: string[];
  parent?: { key: string; fields?: JiraIssueFields };
  subtasks?: { key: string; fields?: JiraIssueFields }[];
  [customField: `customfield_${string}`]: unknown;
}

export interface JiraIssue {
  id: string;
  key: string;
  fields: JiraIssueFields;
}

export interface CommentResult {
  id: string;
}

/** Fields every read asks for, so links and child work items arrive in one call. */
export const ISSUE_FIELDS = [
  "summary",
  "duedate",
  "status",
  "issuetype",
  "project",
  "reporter",
  "assignee",
  "issuelinks",
  "labels",
  "parent",
  "subtasks",
] as const;

export class JiraRequestError extends Error {
  readonly status: number;
  readonly path: string;

  constructor(status: number, path: string, detail: string) {
    super(`Jira ${status} on ${path}: ${detail}`);
    this.name = "JiraRequestError";
    this.status = status;
    this.path = path;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
}

interface ForgeRequestInit {
  method: string;
  headers: Record<string, string>;
  body?: string;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const init: ForgeRequestInit = {
    method: options.method ?? "GET",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
  };
  if (options.body !== undefined) init.body = JSON.stringify(options.body);

  // Every dynamic segment above goes through encodeURIComponent, so the path is safe.
  const response = await api.asApp().requestJira(assumeTrustedRoute(path), init);

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new JiraRequestError(response.status, path, detail.slice(0, 300));
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export interface SearchResult {
  issues: JiraIssue[];
  isLast: boolean;
  nextPageToken?: string;
  /** True when the caller's cap was reached before Jira ran out of results. */
  truncated: boolean;
}

/**
 * JQL results up to `maxResults`, following continuation tokens.
 *
 * The search endpoint pages with `nextPageToken`; dropping it silently loses
 * every result after the first page, so this loops until the cap or the last
 * page and reports whether it stopped early.
 */
export async function searchIssues(
  jql: string,
  fields: readonly string[] = ISSUE_FIELDS,
  maxResults = 50,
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
        fields: [...fields],
        maxResults: Math.min(100, maxResults - issues.length),
        ...(nextPageToken ? { nextPageToken } : {}),
      },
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

export async function getIssue(
  key: string,
  fields: readonly string[] = ISSUE_FIELDS,
): Promise<JiraIssue> {
  const query = fields.map((field) => encodeURIComponent(field)).join(",");
  return request<JiraIssue>(`/rest/api/3/issue/${encodeURIComponent(key)}?fields=${query}`);
}

/** A comment on an issue. JSM shows internal ones only to the service team. */
export async function addComment(
  key: string,
  body: string,
  isPublic = false,
): Promise<CommentResult> {
  const result = await request<CommentResult>(
    `/rest/api/3/issue/${encodeURIComponent(key)}/comment`,
    { method: "POST", body: commentPayload(body, isPublic) },
  );

  return { id: result.id };
}

export async function getIssueProperty(key: string, propertyKey: string): Promise<unknown> {
  return request<{ value?: unknown }>(
    `/rest/api/3/issue/${encodeURIComponent(key)}/properties/${encodeURIComponent(propertyKey)}`,
  ).then((result) => result.value);
}

export async function setIssueProperty(
  key: string,
  propertyKey: string,
  value: unknown,
): Promise<void> {
  await request<void>(
    `/rest/api/3/issue/${encodeURIComponent(key)}/properties/${encodeURIComponent(propertyKey)}`,
    { method: "PUT", body: value },
  );
}

export async function deleteIssueProperty(key: string, propertyKey: string): Promise<void> {
  await request<void>(
    `/rest/api/3/issue/${encodeURIComponent(key)}/properties/${encodeURIComponent(propertyKey)}`,
    { method: "DELETE" },
  );
}
