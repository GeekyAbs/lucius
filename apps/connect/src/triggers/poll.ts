import api, { route } from "@forge/api";
import { ConnectRequest, PROPERTY } from "@lucius/domain";
import { getSettings } from "../settings.ts";
import { handleCall, handleQuote } from "../calls/handle.ts";
import { handleTrack } from "../tracking/handle.ts";

interface IssuePage {
  issues: { key: string; properties?: Record<string, unknown> }[];
  nextPageToken?: string;
}

/** Finds PO requests core flagged for Connect and dispatches the ones it can handle. */
export async function pollRequests(): Promise<void> {
  const settings = await getSettings();
  const project = settings.procurementProjectKey;
  if (!project) return;

  const handlers: Record<
    string,
    ((poKey: string, request: ConnectRequest) => Promise<void>) | undefined
  > = {
    call: settings.features.call ? handleCall : undefined,
    track: settings.features.track ? handleTrack : undefined,
    quote: settings.features.quote ? handleQuote : undefined,
  };

  const MAX_PAGES = 10; // keep a poll inside its budget on a large project
  let pages = 0;
  let nextPageToken: string | undefined;
  do {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        // parent is EMPTY drops the PO's line items, which carry no request.
        jql: `project = "${project}" AND statusCategory != Done AND parent is EMPTY ORDER BY created ASC`,
        fields: [],
        properties: [PROPERTY.request],
        maxResults: 50,
        nextPageToken,
      }),
    });
    if (!res.ok) throw new Error(`poll requests: ${res.status} ${await res.text()}`);

    const page = (await res.json()) as IssuePage;
    for (const issue of page.issues) {
      const parsed = ConnectRequest.safeParse(issue.properties?.[PROPERTY.request]);
      if (!parsed.success) continue;
      const request = parsed.data;

      const handler = handlers[request.kind];
      if (!handler) {
        // Never log the supplier contact or phone: this runs every five minutes.
        console.log(JSON.stringify({ po: issue.key, request: request.id, kind: request.kind }));
        continue;
      }
      await handler(issue.key, request).catch((err: unknown) =>
        console.error(
          JSON.stringify({
            po: issue.key,
            request: request.id,
            error: err instanceof Error ? err.message : String(err),
          }),
        ),
      );
    }
    nextPageToken = page.nextPageToken;
    pages += 1;
  } while (nextPageToken && pages < MAX_PAGES);
  if (nextPageToken) console.log(JSON.stringify({ poll: "page cap reached", project, pages }));
}
