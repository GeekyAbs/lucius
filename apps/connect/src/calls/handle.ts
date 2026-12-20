import { webTrigger } from "@forge/api";
import {
  ConnectRequest,
  ConnectResult,
  IssueKey,
  type LineSnapshot,
  connectComment,
  normalizePhone,
  withinCallWindow,
} from "@lucius/domain";
import { addComment } from "../jira/comment.ts";
import { loadPo } from "../jira/po.ts";
import { createPhoneCall, missingRetellVariables } from "../providers/retell.ts";
import {
  claimRequest,
  closeWith,
  markDialled,
  markRequestDone,
  refuse,
  releaseRequest,
} from "../requests.ts";
import { getSettings } from "../settings.ts";
import { readTracking } from "../tracking/read.ts";
import { releaseContactCall, reserveContactCall } from "./contact.ts";
import type { CallMetadata } from "./result.ts";

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** An IANA zone we can format in, or null when it is missing or not a zone. */
function ianaZone(zone: string | null | undefined): string | null {
  if (!zone) return null;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return zone;
  } catch {
    return null;
  }
}

function callVariables(
  request: ConnectRequest,
  poNumber: string,
  lines: LineSnapshot[],
  tracking: Record<string, string>,
): Record<string, string> {
  const details = lines
    .map(
      (line) =>
        `line ${line.lineNo}: ${line.partNumber} "${line.description}", ${line.qtyOrdered} ${line.uom}, promised ${line.promised ?? "no date"}`,
    )
    .join("; ");
  return {
    po_number: poNumber,
    supplier_name: request.supplier?.name ?? "the supplier",
    contact_name: request.supplier?.contactName ?? "there",
    buyer_name: request.buyer?.name ?? "the procurement team",
    reason: request.reason,
    line_details: details,
    ...tracking,
  };
}

/** Timeout, rate limit, and the two-minute hold Retell puts on a new number. */
const RETRYABLE = [408, 409, 429];

/** A provider answer that a retry cannot fix. */
function permanent(err: unknown): boolean {
  const status = Number(/retell create call: (\d{3})/.exec(message(err))?.[1]);
  return status >= 400 && status < 500 && !RETRYABLE.includes(status);
}

/** Places the call for one request, or explains on the PO why it did not. */
export async function handleCall(
  poKey: string,
  request: ConnectRequest,
  source: "call" | "quote" = "call",
): Promise<void> {
  const missing = missingRetellVariables();
  if (missing.length > 0) {
    return refuse(poKey, request, `place the call: ${missing.join(", ")} not set in Connect`);
  }

  const settings = await getSettings();
  const phone = normalizePhone(request.supplier?.phone ?? "");
  const now = new Date();

  if (!phone) return refuse(poKey, request, "place the call: no supplier phone number is known");

  // Never silently assume UTC: that could dial the supplier in the middle of their night.
  const timezone = ianaZone(request.supplier?.timezone);
  if (!timezone) {
    return refuse(
      poKey,
      request,
      "place the call: the supplier time zone is missing or invalid, so I cannot tell whether it is a safe hour to call",
    );
  }
  if (!withinCallWindow(now, timezone, settings.callWindow)) {
    // Not an error: leave the request for a later poll inside the window.
    console.log(
      JSON.stringify({ po: poKey, request: request.id, skipped: "outside call hours", timezone }),
    );
    return;
  }

  const loaded = await loadPo(poKey);
  if (!loaded)
    return refuse(poKey, request, "place the call: the PO data is missing on this request");
  const lines = loaded.lines.filter((line) => request.lineKeys.includes(line.key));
  if (lines.length === 0) {
    return refuse(poKey, request, "place the call: none of the requested lines exist on this PO");
  }

  if (!(await claimRequest(request.id))) return;

  // The cap check comes before any paid carrier lookup.
  const slot = await reserveContactCall(phone, now, settings.perContactDailyCap);
  if (slot !== "ok") {
    await releaseRequest(request.id);
    console.log(JSON.stringify({ po: poKey, request: request.id, skipped: slot }));
    return;
  }

  const tracking = await readTracking(request);
  if (tracking.delivered) {
    await releaseContactCall(phone, now);
    // A terminal answer for core as well as the buyer, so the request is not retried.
    const result = ConnectResult.parse({
      requestId: request.id,
      source,
      changes: [],
      transcriptUrl: null,
    });
    try {
      await addComment(
        poKey,
        connectComment(tracking.summary ?? "Delivered. No call needed.", result),
      );
      await markRequestDone(request.id);
    } catch (err) {
      await releaseRequest(request.id);
      throw err;
    }
    return;
  }

  const metadata: CallMetadata = {
    poKey: IssueKey.parse(poKey),
    requestId: request.id,
    lineKeys: lines.map((line) => line.key),
    source,
  };
  let callId: string;
  try {
    ({ callId } = await createPhoneCall({
      toNumber: phone,
      webhookUrl: await webTrigger.getUrl("provider-callback"),
      requestId: request.id,
      metadata,
      variables: {
        ...callVariables(request, loaded.po.poNumber, lines, tracking.variables),
        call_purpose:
          source === "quote"
            ? "Ask for a quote, availability and lead time for these parts"
            : "Chase the promised shipping date",
      },
    }));
  } catch (err) {
    // The dial failed, so the contact did not use its slot.
    await releaseContactCall(phone, now);
    console.error(JSON.stringify({ po: poKey, request: request.id, error: message(err) }));
    if (permanent(err)) {
      await closeWith(poKey, request, `place the call: ${message(err)}`);
    } else {
      // An outage: release quietly, the next poll tries again.
      await releaseRequest(request.id);
    }
    return;
  }
  // Outside the try: the phone is ringing, so a failed write must not free the request or the slot.
  // If it never lands, the stale claim is dialled again with the same idempotency key.
  await markDialled(request.id, callId);
  console.log(JSON.stringify({ po: poKey, request: request.id, callId }));
}

/** Asks the first alternate supplier with a usable number for a quote, reusing the call pipeline. */
export async function handleQuote(poKey: string, request: ConnectRequest): Promise<void> {
  const alternate = request.alternates?.find((alt) => normalizePhone(alt.phone));
  if (!alternate) {
    return refuse(poKey, request, "ask for a quote: no alternate supplier is known");
  }
  await handleCall(poKey, { ...request, supplier: alternate }, "quote");
}
