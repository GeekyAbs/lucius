import api, { assumeTrustedRoute } from "@forge/api";
import { textToAdf } from "./protocol.ts";

/** The slice of the Jira Cloud REST API the Expediter needs. */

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
  asUser?: boolean;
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

  const requester = options.asUser ? api.asUser() : api.asApp();
  // Every dynamic segment above goes through encodeURIComponent, so the path is safe.
  const response = await requester.requestJira(assumeTrustedRoute(path), init);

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
}

/** One page of JQL results using the current search endpoint. */
export async function searchIssues(
  jql: string,
  fields: readonly string[] = ISSUE_FIELDS,
  maxResults = 50,
): Promise<SearchResult> {
  const page = await request<{ issues?: JiraIssue[]; isLast?: boolean }>("/rest/api/3/search/jql", {
    method: "POST",
    body: { jql, fields: [...fields], maxResults },
  });

  return { issues: page.issues ?? [], isLast: page.isLast ?? true };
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
    {
      method: "POST",
      asUser: isPublic,
      body: {
        body: textToAdf(body),
        ...(isPublic
          ? { properties: [{ key: "sd.public.comment", value: { internal: false } }] }
          : {}),
      },
    },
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
