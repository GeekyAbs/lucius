import {
  IsoDate,
  IssueKey,
  afterReply,
  decide,
  parseLuciusBlock,
  storageKey,
} from "@lucius/domain";
import { claim, finish, getState, release, saveState } from "../chase/store.ts";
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

  // The same event can arrive twice, even at once; only the first may read and apply it.
  const handled = storageKey.replyHandled(event.comment.id);
  if (!(await claim(handled))) return;
  try {
    const today = IsoDate.parse(new Date().toISOString().slice(0, 10));
    const read = await readReply(text, loaded.lines, today).catch((error: unknown) => {
      if (isQuotaError(error)) return null;
      throw error;
    });
    if (!read) {
      console.warn(
        JSON.stringify({ issue: key, comment: event.comment.id, error: "llm quota exceeded" }),
      );
      await release(handled);
      return;
    }
    console.log(JSON.stringify({ issue: key, comment: event.comment.id, ...read }));
    const trusted = read.checked ? decide(read.checked.result.changes).apply : [];
    await saveState(key, afterReply(await getState(key), trusted, new Date()));
    if (read.checked) {
      const target = { poKey: IssueKey.parse(key), ...loaded };
      await applyReply(forgePlanDeps, target, event.comment.id, read.checked);
    }
    await finish(handled, 90);
  } catch (error) {
    await release(handled);
    throw error;
  }
}
