import api, { route } from "@forge/api";
import { ConnectRequest, PROPERTY } from "@lucius/domain";
import { getSettings } from "../settings.ts";

interface IssuePage {
  issues: { key: string; properties?: Record<string, unknown> }[];
  nextPageToken?: string;
}

/**
 * Finds the PO requests core flagged for Connect and logs them. Feature handlers
 * (call, track, quote) land in later slices, so nothing is marked handled yet.
 */
export async function pollRequests(): Promise<void> {
  const { procurementProjectKey } = await getSettings();
  if (!procurementProjectKey) return;

  let nextPageToken: string | undefined;
  do {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jql: `project = "${procurementProjectKey}" AND statusCategory != Done`,
        fields: [],
        properties: [PROPERTY.request],
        maxResults: 50,
        nextPageToken,
      }),
    });
    if (!res.ok) throw new Error(`poll requests: ${res.status} ${await res.text()}`);

    const page = (await res.json()) as IssuePage;
    for (const issue of page.issues) {
      const request = ConnectRequest.safeParse(issue.properties?.[PROPERTY.request]);
      if (request.success) {
        console.log(JSON.stringify({ po: issue.key, request: request.data }));
      }
    }
    nextPageToken = page.nextPageToken;
  } while (nextPageToken);
}
