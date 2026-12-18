import { IsoDate, parseLuciusBlock } from "@lucius/domain";
import { isQuotaError, readReply } from "../reader/extract.ts";
import { commentText, connectAccountId, loadPo } from "../reader/jira.ts";

interface CommentEvent {
  issue: { key: string };
  comment: { id: string; author?: { accountId?: string; accountType?: string } };
  selfGenerated?: boolean;
}

/** Supplier replies go through the LLM reader; Connect's results carry a machine block and skip it. */
export async function onComment(event: CommentEvent): Promise<void> {
  const authorType = event.comment.author?.accountType;
  if (event.selfGenerated || (authorType !== "customer" && authorType !== "app")) return;

  const { key } = event.issue;
  const loaded = await loadPo(key);
  if (!loaded) return;
  const text = await commentText(key, event.comment.id);

  if (authorType === "app") {
    const projectKey = key.split("-")[0] ?? "";
    if (event.comment.author?.accountId !== (await connectAccountId(projectKey))) return;
    const block = parseLuciusBlock(text);
    if (block) console.log(JSON.stringify({ issue: key, connect: block }));
    return;
  }

  const today = IsoDate.parse(new Date().toISOString().slice(0, 10));
  try {
    const { checked, model } = await readReply(text, loaded.lines, today);
    console.log(JSON.stringify({ issue: key, comment: event.comment.id, model, checked }));
  } catch (err) {
    if (!isQuotaError(err)) throw err;
    console.warn(
      JSON.stringify({ issue: key, comment: event.comment.id, error: "llm quota exceeded" }),
    );
  }
}
