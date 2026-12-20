import { kvs } from "@forge/kvs";
import {
  ConnectRequest,
  ConnectResult,
  type LineSnapshot,
  connectComment,
  guessCarrier,
  normalizePhone,
  storageKey,
  withinCallWindow,
} from "@lucius/domain";
import { addComment, loadPo, textAdf, webTriggerUrl } from "../jira.ts";
import { createPhoneCall } from "../providers/retell.ts";
import { trackShipment } from "../providers/tracking.ts";
import { normalizeTracking } from "../tracking/normalize.ts";
import { claimRequest, markRequestDone, releaseRequest, reserveContactCall } from "../requests.ts";
import { getSettings } from "../settings.ts";

const CALL_TTL = { ttl: { unit: "DAYS", value: 14 } } as const;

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
  tracking: TrackingInfo["variables"],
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
    reason: request.reason,
    line_details: details,
    ...tracking,
  };
}

interface TrackingInfo {
  /** Every number we could read is delivered. */
  delivered: boolean;
  summary: string | null;
  variables: Record<string, string>;
}

/** Reads the request's tracking numbers so the agent can quote them, and knows when not to call at all. */
async function readTracking(request: ConnectRequest): Promise<TrackingInfo> {
  // Only the lines this request is about: another line's delivery must not suppress this call.
  const refs = (request.tracking ?? []).filter((ref) => request.lineKeys.includes(ref.lineKey));
  const numbers: string[] = [];
  const statuses: string[] = [];
  const events: string[] = [];
  const locations: string[] = [];
  const updated: string[] = [];
  let allDelivered = refs.length > 0;

  for (const ref of refs) {
    const carrier = ref.carrier ?? guessCarrier(ref.number);
    if (!carrier) {
      allDelivered = false;
      continue;
    }
    try {
      const tracking = normalizeTracking(await trackShipment(carrier, ref.number));
      numbers.push(ref.number);
      statuses.push(tracking.status);
      if (tracking.lastEvent) events.push(tracking.lastEvent);
      if (tracking.location) locations.push(tracking.location);
      if (tracking.updatedAt) updated.push(tracking.updatedAt);
      if (!tracking.delivered) allDelivered = false;
    } catch (err) {
      // Tracking is context, not a gate: a provider failure must not block the call.
      allDelivered = false;
      console.error(
        JSON.stringify({ request: request.id, tracking: ref.number, error: message(err) }),
      );
    }
  }

  if (numbers.length === 0) return { delivered: false, summary: null, variables: {} };
  return {
    delivered: allDelivered,
    summary: `Delivered (${locations.at(-1) ?? "location not reported"}, ${updated.at(-1) ?? "time not reported"}). No call needed.`,
    variables: {
      tracking_number: numbers.join(", "),
      tracking_status: statuses.join(", "),
      last_event: events.at(-1) ?? "",
      last_location: locations.at(-1) ?? "",
      last_updated: updated.at(-1) ?? "",
    },
  };
}

/** Places the call for one request, or explains on the PO why it did not. */
export async function handleCall(
  poKey: string,
  request: ConnectRequest,
  source: "call" | "quote" = "call",
): Promise<void> {
  const settings = await getSettings();
  const phone = normalizePhone(request.supplier?.phone ?? settings.testPhone ?? "");
  const now = new Date();

  if (!phone) {
    if (await claimRequest(request.id)) {
      await addComment(
        poKey,
        textAdf(
          `I could not place the call for ${request.id}: no supplier phone number is known. Set a test phone on the Connect admin page or include one in the request.`,
        ),
      );
    }
    return;
  }

  // Never silently assume UTC: that could dial the supplier in the middle of their night.
  const timezone = ianaZone(request.supplier?.timezone);
  if (!timezone) {
    if (await claimRequest(request.id)) {
      await addComment(
        poKey,
        textAdf(
          `I could not place the call for ${request.id}: the supplier time zone is missing or invalid, so I cannot tell whether it is a safe hour to call.`,
        ),
      );
    }
    return;
  }
  if (!withinCallWindow(now, timezone, settings.callWindow)) {
    console.log(
      JSON.stringify({ po: poKey, request: request.id, skipped: "outside call hours", timezone }),
    );
    return;
  }

  const loaded = await loadPo(poKey);
  if (!loaded) {
    if (await claimRequest(request.id)) {
      await addComment(
        poKey,
        textAdf(
          `I could not place the call for ${request.id}: the PO data is missing on this request.`,
        ),
      );
    }
    return;
  }
  const lines = loaded.lines.filter((line) => request.lineKeys.includes(line.key));
  if (lines.length === 0) {
    if (await claimRequest(request.id)) {
      await addComment(
        poKey,
        textAdf(
          `I could not place the call for ${request.id}: none of the requested lines exist on this PO.`,
        ),
      );
    }
    return;
  }

  if (!(await claimRequest(request.id))) return;

  const tracking = await readTracking(request);
  if (tracking.delivered) {
    // A terminal answer for core as well as the buyer, so the request is not retried.
    const result = ConnectResult.parse({
      requestId: request.id,
      source: "call",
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

  const slot = await reserveContactCall(phone, now, settings.perContactDailyCap);
  if (slot !== "ok") {
    await releaseRequest(request.id);
    console.log(JSON.stringify({ po: poKey, request: request.id, skipped: slot }));
    return;
  }

  try {
    const { callId } = await createPhoneCall({
      toNumber: phone,
      webhookUrl: await webTriggerUrl("provider-callback"),
      requestId: request.id,
      metadata: { poKey, requestId: request.id, source },
      variables: {
        ...callVariables(request, loaded.po.poNumber, lines, tracking.variables),
        call_purpose:
          source === "quote"
            ? "Ask for a quote, availability and lead time for these parts"
            : "Chase the promised shipping date",
      },
    });
    try {
      await kvs.set(
        storageKey.call(callId),
        { requestId: request.id, poKey, lineKeys: request.lineKeys, contactPhone: phone, source },
        CALL_TTL,
      );
    } catch (err) {
      // The call is already out; say so instead of pretending it failed.
      console.error(
        JSON.stringify({ po: poKey, request: request.id, callId, error: message(err) }),
      );
    }
    console.log(JSON.stringify({ po: poKey, request: request.id, callId }));
  } catch (err) {
    console.error(JSON.stringify({ po: poKey, request: request.id, error: message(err) }));
    // The idempotency key makes a retry safe even if Retell created the call before the error.
    await releaseRequest(request.id);
    await addComment(
      poKey,
      textAdf(`I could not place the call for ${request.id}: ${message(err)}`),
    );
  }
}

/** Asks the first alternate supplier with a usable number for a quote, reusing the call pipeline. */
export async function handleQuote(poKey: string, request: ConnectRequest): Promise<void> {
  const alternate = request.alternates?.find((alt) => normalizePhone(alt.phone));
  if (!alternate) {
    if (await claimRequest(request.id)) {
      await addComment(
        poKey,
        textAdf(`I could not ask for a quote on ${request.id}: no alternate supplier is known.`),
      );
    }
    return;
  }
  await handleCall(poKey, { ...request, supplier: alternate }, "quote");
}
