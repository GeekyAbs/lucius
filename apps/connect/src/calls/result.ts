import { type AsyncEvent, InvocationError, InvocationErrorCode, Queue } from "@forge/events";
import { z } from "zod";
import { ConnectResult, IsoDate, IssueKey, connectComment } from "@lucius/domain";
import { addComment } from "../jira/comment.ts";
import { loadPo } from "../jira/po.ts";
import { isQuotaError, safeJson } from "../llm.ts";
import { isDone, markRequestDone } from "../requests.ts";
import { readCall } from "./extract.ts";

/** About an hour and a half of waiting for the reading model before the buyer is told. */
const MAX_RETRIES = 6;
const RETRY_AFTER_SECONDS = 900;

/** What the dialler puts on the call; Retell hands it back, signed, with the result. */
export const CallMetadata = z.object({
  poKey: IssueKey,
  requestId: z.string().min(1),
  lineKeys: z.array(IssueKey).min(1),
  source: z.enum(["call", "quote"]),
});
export type CallMetadata = z.infer<typeof CallMetadata>;

/** The parts of a finished call we read. Anything else (word timings, costs) would not fit a queue event. */
const FinishedCall = z.object({
  call_id: z.string().min(1),
  metadata: CallMetadata,
  transcript_object: z.array(z.object({ role: z.string(), content: z.string() })).nullish(),
  disconnection_reason: z.string().nullish(),
  call_analysis: z.object({ call_summary: z.string().nullish() }).nullish(),
});
type FinishedCall = z.infer<typeof FinishedCall>;

const queue = new Queue<FinishedCall>({ key: "call-results" });

/** Queues a verified `call_analyzed` event. Test calls and other events carry nothing to answer. */
export async function queueCallResult(rawBody: string): Promise<void> {
  const payload = safeJson(rawBody) as { event?: string; call?: unknown } | undefined;
  if (!payload) throw new Error("the event is not JSON");
  if (payload.event !== "call_analyzed") return;
  const call = FinishedCall.safeParse(payload.call);
  if (!call.success) {
    console.warn(JSON.stringify({ webhook: "retell", skipped: call.error.issues.slice(0, 3) }));
    return;
  }
  // One event per call at a time, so a redelivery waits and then sees the request is done.
  await queue.push({ body: call.data, concurrency: { key: call.data.call_id, limit: 1 } });
}

/** Reads one finished call and answers on the PO, once per request. A throw makes Forge retry. */
export async function onCallResult(
  event: AsyncEvent<FinishedCall>,
): Promise<InvocationError | undefined> {
  const call = event.body;
  const { poKey, requestId, lineKeys, source } = call.metadata;
  if (await isDone(requestId)) return undefined;

  const loaded = await loadPo(poKey);
  if (!loaded) {
    console.warn(JSON.stringify({ call: call.call_id, po: poKey, skipped: "no PO" }));
    return undefined;
  }

  const turns = call.transcript_object ?? [];
  const transcript = turns
    .filter(({ role }) => role === "user" || role === "agent")
    .map(({ role, content }) => `${role === "user" ? "Supplier" : "Assistant"}: ${content}`)
    .join("\n");
  const supplierSaid = turns.filter((turn) => turn.role === "user").map((turn) => turn.content);
  const said = [call.call_analysis?.call_summary?.trim() || "The supplier call finished."];
  let changes: ConnectResult["changes"] = [];

  if (supplierSaid.length === 0) {
    said.push(`The supplier said nothing (${call.disconnection_reason ?? "unknown reason"}).`);
  } else {
    try {
      const checked = await readCall({
        transcript,
        // The divider keeps a quote from running across two separate turns.
        supplierSaid: supplierSaid.join("\n---\n"),
        // Only the lines the request was about: a call for one line must not move others.
        lines: loaded.lines.filter((line) => lineKeys.includes(line.key)),
        today: IsoDate.parse(new Date().toISOString().slice(0, 10)),
      });
      if (!checked) {
        said.push("I could not read the transcript, so no changes are listed.");
      } else {
        changes = checked.result.changes;
        const { unclear } = checked.result;
        if (unclear.length > 0) {
          said.push(`Still unclear: ${unclear.map((entry) => entry.question).join(" ")}`);
        }
        if (checked.dropped.length > 0) {
          const kinds = new Set(
            checked.dropped.map(({ change }) => change.kind.replaceAll("_", " ")),
          );
          said.push(
            `Left out, because it did not match the supplier's words or the PO: ${[...kinds].join(", ")}. Check the transcript.`,
          );
        }
      }
    } catch (err) {
      console.error(JSON.stringify({ call: call.call_id, po: poKey, error: String(err) }));
      if ((event.retryContext?.retryCount ?? 0) < MAX_RETRIES) {
        return new InvocationError({
          retryAfter: RETRY_AFTER_SECONDS,
          retryReason: isQuotaError(err)
            ? InvocationErrorCode.FUNCTION_UPSTREAM_RATE_LIMITED
            : InvocationErrorCode.FUNCTION_RETRY_REQUEST,
        });
      }
      said.push("The reading service did not answer, so no changes are listed.");
    }
  }

  const result = ConnectResult.parse({
    requestId,
    source,
    changes,
    transcriptUrl: null,
  });
  // Retell keeps no transcript, so the order carries it.
  const summary = transcript ? `${said.join(" ")}\nTranscript\n${transcript}` : said.join(" ");
  await addComment(poKey, connectComment(summary, result));
  // The comment is out: a throw here would make the queue post it again.
  await markRequestDone(requestId).catch((err: unknown) =>
    console.error(JSON.stringify({ call: call.call_id, request: requestId, error: String(err) })),
  );
  return undefined;
}
