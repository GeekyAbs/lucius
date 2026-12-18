import { z } from "zod";
import { TrackingCarrier, TrackingStatus } from "@lucius/domain";

const API = "https://api.shipmenttrackingapi.com";

const TrackResult = z.object({
  trackingNumber: z.string(),
  status: TrackingStatus.optional(),
  error: z.string().optional(),
  estimatedDelivery: z.string().nullish(),
  events: z
    .array(
      z.object({
        timestamp: z.string(),
        status: TrackingStatus,
        description: z.string(),
        location: z.string().nullish(),
      }),
    )
    .default([]),
});
export type TrackResult = z.infer<typeof TrackResult>;

const TrackResponse = z.object({
  success: z.boolean(),
  data: z.object({ carrier: TrackingCarrier, results: z.array(TrackResult) }).optional(),
});

/** Asks the carrier (through shipmenttrackingapi.com) where one package is. */
export async function trackShipment(
  carrier: TrackingCarrier,
  number: string,
): Promise<TrackResult> {
  const key = process.env.SHIPMENT_TRACKING_API_KEY;
  if (!key) throw new Error("SHIPMENT_TRACKING_API_KEY is not set");

  const res = await fetch(`${API}/v1/track`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ carrier, trackingNumbers: [number] }),
  });
  if (!res.ok) throw new Error(`tracking: ${res.status} ${await res.text()}`);

  const body = TrackResponse.parse(await res.json());
  const result = body.data?.results[0];
  if (!result) throw new Error("tracking: the carrier returned no result");
  return result;
}
