import api, { route } from "@forge/api";

interface CommentEvent {
  issue: { id: string; key: string };
  comment: {
    id: string;
    jsdPublic?: boolean;
    author?: { accountId: string; accountType?: string };
  };
  selfGenerated?: boolean;
}

// Spike: proves a supplier's email reply arrives as a comment event, and that a bundled @forge/api call works.
export async function onComment(event: CommentEvent): Promise<void> {
  if (event.selfGenerated) return;
  const { issue, comment } = event;
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issue.key}/comment/${comment.id}?expand=renderedBody`);
  const body = res.ok ? ((await res.json()) as { renderedBody?: string }).renderedBody : undefined;
  console.log(
    JSON.stringify({
      issue: issue.key,
      comment: comment.id,
      jsdPublic: comment.jsdPublic,
      authorType: comment.author?.accountType,
      status: res.status,
      body: body?.slice(0, 500),
    }),
  );
}
