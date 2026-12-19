import { kvs } from "@forge/kvs";
import {
  ConnectRequest,
  type LineSnapshot,
  capAllows,
  normalizePhone,
  storageKey,
  withinCallWindow,
} from "@lucius/domain";
import { addComment, loadPo, textAdf, webTriggerUrl } from "../jira.ts";
import { createPhoneCall } from "../providers/retell.ts";
import { claimRequest } from "../requests.ts";
import { getSettings } from "../settings.ts";

const CALL_TTL = { ttl: { unit: "DAYS", value: 14 } } as const;
const DAY_MS = 24 * 60 * 60 * 1000;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** An IANA zone we can format in, or UTC when the request's zone is missing or bad. */
function safeZone(zone: string | null | undefined): string {
  const wanted = zone ?? "UTC";
  try {
    new Intl.DateTimeFormat("en", { timeZone: wanted });
    return wanted;
  } catch {
    return "UTC";
  }
}

async function contactCallTimes(phone: string): Promise<string[]> {
  const stored = await kvs.get(storageKey.contactCalls(phone));
  return Array.isArray(stored) ? stored.filter((at): at is string => typeof at === "string") : [];
}

async function recordContactCall(phone: string, at: Date): Promise<void> {
  const cutoff = at.getTime() - DAY_MS;
  const recent = (await contactCallTimes(phone)).filter((iso) => Date.parse(iso) > cutoff);
  await kvs.set(storageKey.contactCalls(phone), [...recent, at.toISOString()]);
}

function callVariables(
  request: ConnectRequest,
  poNumber: string,
  lines: LineSnapshot[],
): Record<string, string> {
  const wanted = lines.filter((line) => request.lineKeys.includes(line.key));
  const details = (wanted.length > 0 ? wanted : lines)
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

  const timezone = safeZone(request.supplier?.timezone);
  if (!withinCallWindow(now, timezone, settings.callWindow)) {
    console.log(
      JSON.stringify({ po: poKey, request: request.id, skipped: "outside call hours", timezone }),
    );
    return;
  }
  if (!capAllows(await contactCallTimes(phone), now, settings.perContactDailyCap)) {
    console.log(JSON.stringify({ po: poKey, request: request.id, skipped: "contact cap" }));
    return;
  }
  if (!(await claimRequest(request.id))) return;

  try {
    const loaded = await loadPo(poKey);
    if (!loaded) throw new Error("the PO data is missing on this request");
    const { callId } = await createPhoneCall({
      toNumber: phone,
      webhookUrl: await webTriggerUrl("provider-callback"),
      requestId: request.id,
      metadata: { poKey, requestId: request.id, source },
      variables: {
        ...callVariables(request, loaded.po.poNumber, loaded.lines),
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
      await recordContactCall(phone, now);
    } catch (err) {
      // The call is already out; say so instead of pretending it failed.
      console.error(
        JSON.stringify({ po: poKey, request: request.id, callId, error: message(err) }),
      );
    }
    console.log(JSON.stringify({ po: poKey, request: request.id, callId }));
  } catch (err) {
    console.error(JSON.stringify({ po: poKey, request: request.id, error: message(err) }));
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
