import api, { type APIResponse, route } from "@forge/api";
import {
  ConnectMarker,
  IsoDate,
  LineSnapshot,
  PROPERTY,
  PoProperty,
  adfToText,
  isCancelled,
} from "@lucius/domain";

async function json(res: APIResponse, what: string): Promise<unknown> {
  if (!res.ok) throw new Error(`${what}: ${res.status} ${await res.text()}`);
  return res.json();
}

export async function commentText(issueKey: string, commentId: string): Promise<string> {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}/comment/${commentId}`);
  const { body } = (await json(res, "comment")) as { body: unknown };
  return adfToText(body);
}

/** A child work item as a PO line, or null when it is not one, or was taken off the order. */
export function toLine(issue: {
  key: string;
  fields: { duedate?: string | null; resolution?: { name?: string } | null };
  properties?: Record<string, unknown>;
}): LineSnapshot | null {
  if (isCancelled(issue.fields.resolution?.name)) return null;
  const line = LineSnapshot.safeParse({
    ...(issue.properties?.[PROPERTY.line] as object),
    key: issue.key,
    promised: IsoDate.safeParse(issue.fields.duedate).data ?? null,
  });
  return line.data ?? null;
}

export interface LoadedPo {
  po: PoProperty;
  lines: LineSnapshot[];
  /** Lines closed in Jira, with the day that happened: the part has arrived. */
  closedOn: Map<string, IsoDate>;
}

/** The PO behind a request, or null when the issue is not a Lucius PO. Properties are user-editable, so they are parsed. */
export async function loadPo(issueKey: string): Promise<LoadedPo | null> {
  const propRes = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY.po}`);
  if (propRes.status === 404) return null;
  const po = PoProperty.safeParse(
    ((await json(propRes, "po property")) as { value: unknown }).value,
  );
  if (!po.success) return null;

  type Found = {
    key: string;
    fields: {
      duedate: string | null;
      resolution?: { name?: string } | null;
      status?: { statusCategory?: { key?: string } };
      statuscategorychangedate?: string | null;
    };
    properties?: Record<string, unknown>;
  };
  const issues: Found[] = [];
  let nextPageToken: string | undefined;
  do {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jql: `parent = "${issueKey}"`,
        fields: ["duedate", "resolution", "status", "statuscategorychangedate"],
        properties: [PROPERTY.line],
        maxResults: 100,
        nextPageToken,
      }),
    });
    const page = (await json(res, "lines")) as { issues: Found[]; nextPageToken?: string };
    issues.push(...page.issues);
    nextPageToken = page.nextPageToken;
  } while (nextPageToken);

  const onOrder = issues.filter(({ fields }) => !isCancelled(fields.resolution?.name));
  const lines = onOrder.flatMap((issue) => toLine(issue) ?? []);
  const closedOn = new Map(
    onOrder.flatMap(({ key, fields }): [string, IsoDate][] => {
      // Jira answers in the site's time zone; every other date here is UTC.
      const at = new Date(fields.statuscategorychangedate ?? "");
      if (fields.status?.statusCategory?.key !== "done" || Number.isNaN(at.getTime())) return [];
      return [[key, IsoDate.parse(at.toISOString().slice(0, 10))]];
    }),
  );
  return { po: po.data, lines, closedOn };
}

/** The `lucius.connect` project marker, or null when Connect is not installed or the marker does not parse. */
export async function connectMarker(projectKey: string): Promise<ConnectMarker | null> {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/project/${projectKey}/properties/${PROPERTY.connect}`);
  if (res.status === 404) return null;
  const marker = ConnectMarker.safeParse(
    ((await json(res, "connect marker")) as { value: unknown }).value,
  );
  return marker.success ? marker.data : null;
}
