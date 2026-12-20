import { kvs } from "@forge/kvs";
import { z } from "zod";
import { ConnectResult, IsoDate, connectComment, storageKey } from "@lucius/domain";
import { addComment, loadPo } from "../jira.ts";
import { markRequestDone } from "../requests.ts";
import { isQuotaError, readCall } from "./extract.ts";

const TTL = { ttl: { unit: "DAYS", value: 30 } } as const;
const PROCESSING_MS = 2 * 60 * 1000;

const Payload = z.object({
  event: z.string(),
  call: z
    .object({
      call_id: z.string().min(1),
      transcript: z.string().nullish(),
      transcript_object: z
        .array(z.object({ role: z.string(), content: z.string() }).passthrough())
        .nullish(),
      public_log_url: z.string().nullish(),
      disconnection_reason: z.string().nullish(),
      call_analysis: z.object({ call_summary: z.string().nullish() }).passthrough().nullish(),
    })
    .passthrough(),
});

interface CallContext {
  requestId: string;
  poKey: string;
  lineKeys: string[];
  contactPhone: string;
  source?: "call" | "quote";
}

interface Seen {
  state?: string;
  at?: string;
  lease?: string;
}

/** Set once the JSM comment is posted, so a retry after a later failure does not duplicate it. */
const commentedKey = (callId: string) => `${storageKey.webhook("call_analyzed", callId)}:commented`;

/** Processes one verified Retell webhook. Safe to call twice for the same event. */
export async function handleRetellEvent(rawBody: string): Promise<void> {
  const { event, call } = Payload.parse(JSON.parse(rawBody));
  const dedupe = storageKey.webhook(event, call.call_id);
  if (!(await claimEvent(dedupe))) return;

  try {
    if (event === "call_analyzed") await analyze(call);
    await kvs.set(dedupe, { state: "done", at: new Date().toISOString() }, TTL);
  } catch (err) {
    // Keep a failed marker: a retry may redo it, but it is never silently lost.
    await kvs.set(
      dedupe,
      { state: "failed", at: new Date().toISOString(), error: String(err).slice(0, 500) },
      TTL,
    );
    throw err;
  }
}

/**
 * Claims one event. A fresh `processing` marker means another invocation is on it;
 * a stale one (a crashed run) or a `failed` one is taken over under a new lease.
 */
async function claimEvent(dedupe: string): Promise<boolean> {
  const now = Date.now();
  const lease = crypto.randomUUID();
  const marker = { state: "processing", at: new Date(now).toISOString(), lease };
  try {
    await kvs.set(dedupe, marker, { ...TTL, keyPolicy: "FAIL_IF_EXISTS" });
    return true;
  } catch {
    const seen = (await kvs.get(dedupe)) as Seen | undefined;
    // The write may have committed even though the call errored: then it is ours.
    if (seen?.lease === lease) return true;
    if (seen?.state === "done") return false;
    if (seen?.state === "processing" && now - Date.parse(seen.at ?? "") < PROCESSING_MS) {
      // Another invocation holds it. Ask Retell to redeliver rather than drop the event:
      // if that run crashed, this retry is the only thing that will pick it up later.
      throw new Error("event is already being processed; retry later");
    }
    await kvs.set(dedupe, marker, TTL);
    // Last writer wins, so only the writer whose lease survived may proceed.
    const confirmed = (await kvs.get(dedupe)) as Seen | undefined;
    return confirmed?.lease === lease;
  }
}

async function analyze(call: z.infer<typeof Payload>["call"]): Promise<void> {
  const context = (await kvs.get(storageKey.call(call.call_id))) as CallContext | undefined;
  if (!context) {
    console.warn(JSON.stringify({ call: call.call_id, skipped: "not a call from this install" }));
    return;
  }

  const loaded = await loadPo(context.poKey);
  if (!loaded) {
    console.warn(JSON.stringify({ call: call.call_id, po: context.poKey, skipped: "no PO" }));
    return;
  }
  // Only the lines the request was about: a call for one line must not move others.
  const lines = loaded.lines.filter((line) => context.lineKeys.includes(line.key));

  const transcript = call.transcript ?? "";
  // Evidence must quote the supplier, not our own agent's questions.
  const supplierOnly = call.transcript_object
    ?.filter((turn) => turn.role === "user")
    .map((turn) => `User: ${turn.content}`)
    .join("\n");
  const transcriptUrl =
    call.public_log_url?.startsWith("https://") === true ? call.public_log_url : null;
  const summary = call.call_analysis?.call_summary?.trim() || "The supplier call finished.";

  let comment = summary;
  let changes: ConnectResult["changes"] = [];
  if (transcript) {
    const today = IsoDate.parse(new Date().toISOString().slice(0, 10));
    try {
      const checked = await readCall(transcript, lines, today, undefined, supplierOnly);
      if (checked) {
        changes = checked.result.changes;
        // A vague answer ("maybe next week") is a question for the buyer, not silence.
        const unclear = checked.result.unclear.map((entry) => entry.question);
        if (unclear.length > 0) comment += ` Open questions: ${unclear.join("; ")}.`;
      } else {
        comment += " I could not read the transcript, so no changes are listed.";
      }
    } catch (err) {
      if (!isQuotaError(err)) throw err;
      console.warn(JSON.stringify({ call: call.call_id, error: "llm quota exceeded" }));
      comment += " The reading service was busy, so no changes are listed.";
    }
  } else {
    comment += ` No transcript was available (${call.disconnection_reason ?? "unknown reason"}).`;
  }

  const result = ConnectResult.parse({
    requestId: context.requestId,
    source: context.source === "quote" ? "quote" : "call",
    changes,
    transcriptUrl,
  });
  const posted = commentedKey(call.call_id);
  if ((await kvs.get(posted)) === undefined) {
    await addComment(context.poKey, connectComment(comment, result));
    await kvs.set(posted, { at: new Date().toISOString() }, TTL);
  }
  await markRequestDone(context.requestId, { callId: call.call_id });
}
