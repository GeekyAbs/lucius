import api, { route } from "@forge/api";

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
