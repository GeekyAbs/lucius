import { kvs } from "@forge/kvs";
import {
  ConnectRequest,
  ConnectResult,
  connectComment,
  guessCarrier,
  storageKey,
  type TrackingStatus,
} from "@lucius/domain";
import { addComment } from "../jira/comment.ts";
import { cleanNumber, trackShipment, errorText, type TrackResult } from "../providers/tracking.ts";
import { normalizeTracking } from "./normalize.ts";
import { claimRequest, markRequestDone, refuse, releaseRequest } from "../requests.ts";

const MAX_ATTEMPTS = 3;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

const STATUS_WORDS: Record<TrackingStatus, string> = {
  pending: "a label exists but the carrier has not received the package",
  in_transit: "the package is moving through the carrier's network",
  out_for_delivery: "the package is out for delivery",
  delivered: "the package was delivered",
  failed: "the delivery failed",
  returned: "the package is going back to the sender",
  cancelled: "the shipment was cancelled",
  lost: "the carrier reports the package lost",
  unknown: "the carrier gave no recognisable status",
};

function describe(number: string, result: TrackResult): string {
  const tracking = normalizeTracking(result);
  if (tracking.error !== null) {
    return `Tracking ${number}: no status from the carrier (${errorText(tracking.error)}).`;
  }
  const scan = tracking.lastEvent
    ? ` Latest scan: ${tracking.lastEvent}${tracking.location ? ` at ${tracking.location}` : ""}.`
    : "";
  const warning =
    tracking.status === "pending"
      ? " The supplier gave a tracking number, but the carrier does not have the package yet."
      : "";
  return `Tracking ${number}: ${STATUS_WORDS[tracking.status]}.${scan}${warning}`;
}

/** Checks every tracking number on the request and answers once on the PO. */
export async function handleTrack(poKey: string, request: ConnectRequest): Promise<void> {
  const refs = request.tracking ?? [];
  if (refs.length === 0) {
    return refuse(poKey, request, "check tracking: the request carries no tracking numbers");
  }
  if (!(await claimRequest(request.id))) return;

  // A carrier outage must not retry forever: each poll can spend the monthly quota.
  const attemptsKey = storageKey.trackAttempts(request.id);
  const attempts = Number((await kvs.get(attemptsKey)) ?? 0) + 1;
  await kvs.set(attemptsKey, attempts, { ttl: { unit: "DAYS", value: 2 } });

  const lines: string[] = [];
  let failures = 0;
  // One number can cover several lines, and every lookup spends the monthly quota.
  const lookups = new Map<string, ReturnType<typeof trackShipment>>();
  for (const ref of refs) {
    try {
      const carrier = ref.carrier ?? guessCarrier(ref.number);
      if (!carrier) {
        lines.push(`Tracking ${ref.number} for ${ref.lineKey}: I cannot tell the carrier.`);
        continue;
      }
      const id = `${carrier} ${cleanNumber(ref.number)}`;
      const lookup = lookups.get(id) ?? trackShipment(carrier, ref.number);
      lookups.set(id, lookup);
      const result = await lookup;
      lines.push(`${ref.lineKey}: ${describe(ref.number, result)}`);
    } catch (err) {
      // One bad number must not throw away the others.
      failures += 1;
      console.error(
        JSON.stringify({
          po: poKey,
          request: request.id,
          tracking: ref.number,
          error: message(err),
        }),
      );
      lines.push(`${ref.lineKey}: tracking ${ref.number} failed: ${message(err)}`);
    }
  }
  if (failures > 0 && attempts < MAX_ATTEMPTS) {
    // Leave the request for a later poll, but only a few times.
    await releaseRequest(request.id);
    return;
  }
  const result = ConnectResult.parse({
    requestId: request.id,
    source: "track",
    changes: [],
    transcriptUrl: null,
  });
  try {
    await addComment(poKey, connectComment(lines.join("\n"), result));
  } catch (err) {
    // Jira refusing three times is not an outage, and every try spends carrier quota.
    await (attempts < MAX_ATTEMPTS ? releaseRequest(request.id) : markRequestDone(request.id));
    throw err;
  }
  await markRequestDone(request.id);
}
