import { kvs } from "@forge/kvs";
import {
  ConnectRequest,
  ConnectResult,
  connectComment,
  guessCarrier,
  type TrackingStatus,
} from "@lucius/domain";
import { addComment, textAdf } from "../jira.ts";
import { trackShipment, errorText, type TrackResult } from "../providers/tracking.ts";
import { normalizeTracking } from "./normalize.ts";
import { claimRequest, markRequestDone, releaseRequest } from "../requests.ts";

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
    if (await claimRequest(request.id)) {
      await addComment(
        poKey,
        textAdf(
          `I could not check tracking for ${request.id}: the request carries no tracking numbers.`,
        ),
      );
    }
    return;
  }
  if (!(await claimRequest(request.id))) return;

  // A carrier outage must not retry forever: each poll can spend the monthly quota.
  const attemptsKey = `track-attempts:${request.id}`;
  const attempts = Number((await kvs.get(attemptsKey)) ?? 0) + 1;
  await kvs.set(attemptsKey, attempts, { ttl: { unit: "DAYS", value: 2 } });

  const lines: string[] = [];
  let failures = 0;
  for (const ref of refs) {
    try {
      const carrier = ref.carrier ?? guessCarrier(ref.number);
      if (!carrier) {
        lines.push(`Tracking ${ref.number} for ${ref.lineKey}: I cannot tell the carrier.`);
        continue;
      }
      const result = await trackShipment(carrier, ref.number);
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
  if (failures > 0 && attempts < 3) {
    // Leave the request for a later poll, but only a few times.
    await releaseRequest(request.id);
    return;
  }
  try {
    const result = ConnectResult.parse({
      requestId: request.id,
      source: "track",
      changes: [],
      transcriptUrl: null,
    });
    await addComment(poKey, connectComment(lines.join(" "), result));
    await markRequestDone(request.id);
    await kvs.delete(attemptsKey);
  } catch (err) {
    console.error(JSON.stringify({ po: poKey, request: request.id, error: message(err) }));
    await addComment(
      poKey,
      textAdf(`I could not check tracking for ${request.id}: ${message(err)}`),
    );
  }
}
