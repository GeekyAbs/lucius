import api, { route } from "@forge/api";
import { ConnectMarker, PROPERTY } from "@lucius/domain";
import { json } from "./client.ts";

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
