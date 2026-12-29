import {
  IsoDate,
  IssueKey,
  afterReply,
  changeProblem,
  decide,
  linesOf,
  type Change,
  parseLuciusBlock,
  storageKey,
  type Channel,
  type CheckedReply,
  type ReaderResult,
} from "@lucius/domain";
import { claim, finish, getState, release, saveState } from "../chase/store.ts";
import { forgeConnectDeps } from "../connect/deps.ts";
import { trackReply } from "../connect/request.ts";
import { addComment } from "../jira/client.ts";
import { commentText, connectMarker, loadPo, type LoadedPo } from "../jira/po.ts";
import { logFailure } from "../log.ts";
import { applyReply } from "../plan/apply.ts";
import { forgePlanDeps } from "../plan/deps.ts";
import { isQuotaError, readReply } from "../reader/extract.ts";

interface CommentEvent {
  issue: { key: string };
  comment: { id: string; author?: { accountId?: string; accountType?: string } };
  selfGenerated?: boolean;
}

/** What a log line may say about changes: their kinds, never the supplier's words or values. */
const kinds = ({ changes }: { changes: readonly Change[] }) => ({
  changes: changes.map(({ kind }) => kind),
});

const todayUtc = () => IsoDate.parse(new Date().toISOString().slice(0, 10));

/** Runs `work` once per comment: the same event can arrive twice, even at once. It may ask to be let back in. */
async function once(commentId: string, work: () => Promise<"done" | "later">): Promise<void> {
  const handled = storageKey.replyHandled(commentId);
  if (!(await claim(handled))) return;
  try {
    if ((await work()) === "later") return await release(handled);
    await finish(handled, 90);
  } catch (error) {
    await release(handled);
    throw error;
  }
}

/** What the supplier told us, by email or on the phone: end the silence, move the plan, check tracking. */
async function supplierSaid(
  poKey: IssueKey,
  loaded: LoadedPo,
  commentId: string,
  checked: CheckedReply | null,
  channel: Channel,
): Promise<void> {
  const trusted = checked ? decide(checked.result.changes).apply : [];
  await saveState(poKey, afterReply(await getState(poKey), trusted, new Date()));
  if (!checked) return;
  await applyReply(forgePlanDeps, { poKey, ...loaded }, commentId, checked, channel);
  // The plan has moved by now, and a retry would move it again, so a failed request is only logged.
  await trackReply(forgeConnectDeps, {
    poKey,
    po: loaded.po,
    commentId,
    changes: trusted,
  }).catch((error: unknown) => logFailure("comment.track_failed", poKey, error));
}

/** Connect's answer. Only a call with the PO's own supplier changes anything; a quote is another supplier's offer. */
async function onConnectResult(
  poKey: IssueKey,
  loaded: LoadedPo,
  commentId: string,
  text: string,
): Promise<void> {
  const block = parseLuciusBlock(text);
  if (block?.source !== "call") return;
  const today = todayUtc();
  // Connect checked these against the order as it was then; it may have changed since.
  const changes = block.changes.flatMap((change): Change[] => {
    const [lineKey, ...orLines] = linesOf(change).filter((key) => {
      const line = loaded.lines.find((entry) => entry.key === key);
      if (!line || (change.orLines && line.status === "received")) return false;
      return !changeProblem(change, line, today);
    });
    if (!lineKey) return [];
    return [change.orLines ? { ...change, lineKey, orLines } : change];
  });
  if (changes.length < block.changes.length) {
    const left = block.changes.length - changes.length;
    console.warn(JSON.stringify({ event: "connect.changes_left_out", key: poKey, left }));
  }
  // Nobody answered, or nothing usable was said: the supplier still owes a reply.
  if (changes.length === 0) return;
  await once(commentId, async () => {
    const checked = { result: { changes, unclear: [] }, dropped: [] };
    await supplierSaid(poKey, loaded, commentId, checked, "call");
    return "done";
  });
}

/**
 * Plays the supplier from the admin page. The text takes the path of a real reply, and is kept on
 * the PO as an internal note, so nobody is emailed.
 */
export async function simulateReply(poKey: IssueKey, text: string): Promise<ReaderResult> {
  const loaded = await loadPo(poKey);
  if (!loaded) throw new Error(`${poKey} is not a Lucius purchase order.`);
  // Read first, so a failed read leaves nothing on the order.
  const { checked } = await readReply(text, loaded.lines, todayUtc()).catch((error: unknown) => {
    if (isQuotaError(error)) throw new Error("Forge LLM is over its hourly limit. Try later.");
    throw error;
  });
  const { id } = await addComment(poKey, `Simulated supplier reply:\n\n${text}`);
  await supplierSaid(poKey, loaded, id, checked, "reply");
  return checked?.result ?? { changes: [], unclear: [] };
}

/** Supplier replies go through the LLM reader; Connect's results carry a machine block and skip it. */
export async function onComment(event: CommentEvent): Promise<void> {
  const authorType = event.comment.author?.accountType;
  if (event.selfGenerated || (authorType !== "customer" && authorType !== "app")) return;

  const { id } = event.comment;
  const loaded = await loadPo(event.issue.key);
  if (!loaded) return;
  const key = IssueKey.parse(event.issue.key);
  const text = await commentText(key, id);

  if (authorType === "app") {
    const marker = await connectMarker(key.split("-")[0] ?? "");
    if (!marker || event.comment.author?.accountId !== marker.accountId) return;
    const block = parseLuciusBlock(text);
    console.log(
      JSON.stringify({
        issue: key,
        connect: block && { request: block.requestId, source: block.source, ...kinds(block) },
      }),
    );
    return onConnectResult(key, loaded, id, text);
  }

  await once(id, async () => {
    const read = await readReply(text, loaded.lines, todayUtc()).catch((error: unknown) => {
      if (isQuotaError(error)) return null;
      throw error;
    });
    if (!read) {
      console.warn(JSON.stringify({ issue: key, comment: id, error: "llm quota exceeded" }));
      return "later";
    }
    const { model, checked } = read;
    console.log(
      JSON.stringify({
        issue: key,
        comment: id,
        model,
        read: checked && {
          ...kinds(checked.result),
          unclear: checked.result.unclear.length,
          dropped: checked.dropped.map(({ reason }) => reason),
        },
      }),
    );
    await supplierSaid(key, loaded, id, read.checked, "reply");
    return "done";
  });
}
