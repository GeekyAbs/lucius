import api, { type APIResponse, route, webTrigger } from "@forge/api";
import {
  ConnectMarker,
  IsoDate,
  LineSnapshot,
  PROPERTY,
  PoProperty,
  Supplier,
} from "@lucius/domain";

async function json(res: APIResponse, what: string): Promise<unknown> {
  if (!res.ok) throw new Error(`${what}: ${res.status} ${await res.text()}`);
  return res.json();
}

/** Connect's own app user, the account whose comments core trusts. */
export async function appAccountId(): Promise<string> {
  const res = await api.asApp().requestJira(route`/rest/api/3/myself`);
  const me = (await json(res, "myself")) as { accountId?: string };
  if (!me.accountId) throw new Error("myself: no accountId");
  return me.accountId;
}

/** The marker on the Procurement project, or null when Connect is not installed (or the value is bad). */
export async function readMarker(projectKey: string): Promise<ConnectMarker | null> {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/project/${projectKey}/properties/${PROPERTY.connect}`);
  if (res.status === 404) return null;
  const { value } = (await json(res, "connect marker")) as { value: unknown };
  const marker = ConnectMarker.safeParse(value);
  return marker.success ? marker.data : null;
}

/** Writes the marker as the admin: project properties need Administer projects, which only they have. */
export async function writeMarker(projectKey: string, marker: ConnectMarker): Promise<void> {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/project/${projectKey}/properties/${PROPERTY.connect}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(marker),
    });
  if (!res.ok) throw new Error(`write marker: ${res.status} ${await res.text()}`);
}

/** Removes the marker from a project Connect no longer serves. Missing is fine. */
export async function deleteMarker(projectKey: string): Promise<void> {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/project/${projectKey}/properties/${PROPERTY.connect}`, {
      method: "DELETE",
    });
  if (!res.ok && res.status !== 404) {
    throw new Error(`delete marker: ${res.status} ${await res.text()}`);
  }
}

/** Projects the acting admin can see, for the admin page's picker. Pages until Jira says it is the last page. */
export async function listProjects(): Promise<{ key: string; name: string }[]> {
  const MAX_PROJECTS = 500;
  const projects: { key: string; name: string }[] = [];
  let startAt = 0;
  for (;;) {
    const res = await api
      .asUser()
      .requestJira(route`/rest/api/3/project/search?maxResults=50&startAt=${startAt}&orderBy=name`);
    const body = (await json(res, "projects")) as {
      values?: { key: string; name: string }[];
      isLast?: boolean;
    };
    const page = body.values ?? [];
    projects.push(...page.map(({ key, name }) => ({ key, name })));
    if (body.isLast !== false || page.length === 0 || projects.length >= MAX_PROJECTS) break;
    startAt += page.length;
  }
  return projects;
}

/** Whether the acting admin can see this project at all. Used before writing the marker. */
export async function projectExists(projectKey: string): Promise<boolean> {
  const res = await api.asUser().requestJira(route`/rest/api/3/project/${projectKey}`);
  // 404 is a missing project; Jira also answers 403 when the admin cannot see it.
  if (res.status === 404 || res.status === 403) return false;
  if (!res.ok) throw new Error(`project exists: ${res.status} ${await res.text()}`);
  return true;
}

/** The PO behind an issue, or null when it is not a Lucius PO. Same shape core loads. */
export async function loadPo(
  issueKey: string,
): Promise<{ po: PoProperty; lines: LineSnapshot[] } | null> {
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
    fields: { duedate: string | null };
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
        fields: ["duedate"],
        properties: [PROPERTY.line],
        maxResults: 100,
        nextPageToken,
      }),
    });
    const page = (await json(res, "lines")) as { issues: Found[]; nextPageToken?: string };
    issues.push(...page.issues);
    nextPageToken = page.nextPageToken;
  } while (nextPageToken);

  const lines = issues.flatMap((issue) => {
    const due = IsoDate.safeParse(issue.fields.duedate);
    const line = LineSnapshot.safeParse({
      ...(issue.properties?.[PROPERTY.line] as object),
      key: issue.key,
      promised: due.success ? due.data : null,
    });
    return line.success ? [line.data] : [];
  });
  return { po: po.data, lines };
}

/** Posts an ADF comment on an issue as the app, marked internal so JSM does not email the customer. */
export async function addComment(issueKey: string, adf: object): Promise<void> {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      body: adf,
      // On a JSM request a comment is public unless it says otherwise.
      properties: [{ key: "sd.public.comment", value: { internal: true } }],
    }),
  });
  if (!res.ok) throw new Error(`comment: ${res.status} ${await res.text()}`);
}

/** A one-paragraph ADF comment. */
export function textAdf(text: string): object {
  return {
    type: "doc",
    version: 1,
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  };
}

/** The deployed URL of one of this app's web triggers. */
export async function webTriggerUrl(key: string): Promise<string> {
  return webTrigger.getUrl(key);
}

/** Supplier records core mirrors into the Procurement project for Connect. Empty until core writes them. */
export async function readSupplierDirectory(projectKey: string): Promise<Supplier[]> {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/project/${projectKey}/properties/${PROPERTY.suppliers}`);
  if (res.status === 404) return [];
  const { value } = (await json(res, "supplier directory")) as { value: unknown };
  // One malformed supplier must not blind the radar for all the others.
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry, index) => {
    const supplier = Supplier.safeParse(entry);
    if (!supplier.success) {
      // Never log the record itself: it carries supplier contact details.
      console.warn(
        JSON.stringify({
          supplier: index,
          skipped: "does not match the supplier schema",
          fields: supplier.error.issues.map((issue) => issue.path.join(".")).slice(0, 5),
        }),
      );
      return [];
    }
    return [supplier.data];
  });
}

/** Open POs in a project with their parsed `lucius.po` property. */
export async function listPos(projectKey: string): Promise<{ key: string; po: PoProperty }[]> {
  const found: { key: string; po: PoProperty }[] = [];
  let nextPageToken: string | undefined;
  do {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jql: `project = "${projectKey}" AND statusCategory != Done`,
        fields: [],
        properties: [PROPERTY.po],
        maxResults: 100,
        nextPageToken,
      }),
    });
    const page = (await json(res, "pos")) as {
      issues: { key: string; properties?: Record<string, unknown> }[];
      nextPageToken?: string;
    };
    for (const issue of page.issues) {
      const po = PoProperty.safeParse(issue.properties?.[PROPERTY.po]);
      if (po.success) found.push({ key: issue.key, po: po.data });
    }
    nextPageToken = page.nextPageToken;
  } while (nextPageToken);
  return found;
}
