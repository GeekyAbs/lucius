import { kvs } from "@forge/kvs";
import { IsoDate, IssueKey, parseLuciusBlock, storageKey } from "@lucius/domain";
import { applyReply } from "../plan/apply.ts";
import { forgePlanDeps } from "../plan/deps.ts";
import { isQuotaError, readReply } from "../reader/extract.ts";
import { commentText, connectAccountId, loadPo } from "../jira/po.ts";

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
  // A retried event must not read or apply the same reply twice.
  const handled = storageKey.replyHandled(event.comment.id);
  if (authorType === "customer" && (await kvs.get(handled)) !== undefined) return;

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
  let read: Awaited<ReturnType<typeof readReply>>;
  try {
    read = await readReply(text, loaded.lines, today);
  } catch (err) {
    if (!isQuotaError(err)) throw err;
    console.warn(
      JSON.stringify({ issue: key, comment: event.comment.id, error: "llm quota exceeded" }),
    );
    return;
  }
  console.log(JSON.stringify({ issue: key, comment: event.comment.id, ...read }));
  if (read.checked) {
    const target = { poKey: IssueKey.parse(key), ...loaded };
    await applyReply(forgePlanDeps, target, event.comment.id, read.checked);
  }
  await kvs.set(handled, new Date().toISOString());
}
