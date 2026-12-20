import { type ConnectRequest, guessCarrier } from "@lucius/domain";
import { trackShipment } from "../providers/tracking.ts";
import { normalizeTracking } from "./normalize.ts";

export interface TrackingInfo {
  /** Every requested line has at least one delivered package. */
  delivered: boolean;
  summary: string | null;
  /** Always all five keys: Retell would leave a missing variable as a raw `{{name}}`. */
  variables: Record<string, string>;
}

const emptyVariables = () => ({
  tracking_number: "",
  tracking_status: "",
  last_event: "",
  last_location: "",
  last_updated: "",
});

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Reads the request's tracking numbers so the agent can quote them, and knows
 * when not to call at all. Only this request's lines count.
 */
export async function readTracking(request: ConnectRequest): Promise<TrackingInfo> {
  const refs = (request.tracking ?? []).filter((ref) => request.lineKeys.includes(ref.lineKey));
  const numbers: string[] = [];
  const statuses: string[] = [];
  const events: string[] = [];
  const locations: string[] = [];
  const updated: string[] = [];
  const deliveredLines = new Set<string>();

  for (const ref of refs) {
    const carrier = ref.carrier ?? guessCarrier(ref.number);
    if (!carrier) continue;
    try {
      const tracking = normalizeTracking(await trackShipment(carrier, ref.number));
      numbers.push(ref.number);
      statuses.push(tracking.status);
      if (tracking.lastEvent) events.push(tracking.lastEvent);
      if (tracking.location) locations.push(tracking.location);
      if (tracking.updatedAt) updated.push(tracking.updatedAt);
      if (tracking.delivered) deliveredLines.add(ref.lineKey);
    } catch (err) {
      // Tracking is context, not a gate: a provider failure must not block the call.
      console.error(
        JSON.stringify({ request: request.id, tracking: ref.number, error: message(err) }),
      );
    }
  }

  // A delivered number on line A says nothing about line B: only skip when every
  // requested line has one.
  const delivered = request.lineKeys.every((key) => deliveredLines.has(key));

  return {
    delivered,
    summary: delivered
      ? `Delivered (${locations.at(-1) ?? "location not reported"}, ${updated.at(-1) ?? "time not reported"}). No call needed.`
      : null,
    variables: {
      ...emptyVariables(),
      tracking_number: numbers.join(", "),
      tracking_status: statuses.join(", "),
      last_event: events.at(-1) ?? "",
      last_location: locations.at(-1) ?? "",
      last_updated: updated.at(-1) ?? "",
    },
  };
}
