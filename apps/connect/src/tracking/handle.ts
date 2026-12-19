import {
  ConnectRequest,
  ConnectResult,
  connectComment,
  guessCarrier,
  type TrackingStatus,
} from "@lucius/domain";
import { addComment, textAdf } from "../jira.ts";
import { trackShipment, errorText, type TrackResult } from "../providers/tracking.ts";
import { claimRequest, markRequestDone } from "../requests.ts";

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
  if (result.error !== undefined) {
    return `Tracking ${number}: the carrier could not find it (${errorText(result.error)}).`;
  }
  const status = result.status ?? "unknown";
  const latest = result.events.at(-1);
  const scan = latest
    ? ` Latest scan: ${latest.description}${latest.location ? ` at ${latest.location}` : ""}.`
    : "";
  const warning =
    status === "pending"
      ? " The supplier gave a tracking number, but the carrier does not have the package yet."
      : "";
  return `Tracking ${number}: ${STATUS_WORDS[status]}.${scan}${warning}`;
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

  const lines: string[] = [];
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
      lines.push(`${ref.lineKey}: tracking ${ref.number} failed: ${message(err)}`);
    }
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
  } catch (err) {
    console.error(JSON.stringify({ po: poKey, request: request.id, error: message(err) }));
    await addComment(
      poKey,
      textAdf(`I could not check tracking for ${request.id}: ${message(err)}`),
    );
  }
}
