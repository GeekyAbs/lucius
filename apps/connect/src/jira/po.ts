import api, { route } from "@forge/api";
import { IsoDate, LineSnapshot, PROPERTY, PoProperty, Supplier, isCancelled } from "@lucius/domain";
import { json } from "./client.ts";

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
    fields: { duedate: string | null; resolution?: { name?: string } | null };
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
        fields: ["duedate", "resolution"],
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
    if (isCancelled(issue.fields.resolution?.name)) return [];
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

/** Open POs in a project with their parsed `lucius.po` property. */
export async function listPos(projectKey: string): Promise<{ key: string; po: PoProperty }[]> {
  const found: { key: string; po: PoProperty }[] = [];
  let nextPageToken: string | undefined;
  do {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jql: `project = "${projectKey}" AND statusCategory != Done AND parent is EMPTY`,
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
