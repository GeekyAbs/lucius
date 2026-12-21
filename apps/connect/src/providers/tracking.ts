import { z } from "zod";
import { TrackingCarrier, TrackingStatus } from "@lucius/domain";

const API = "https://api.shipmenttrackingapi.com";
// USPS can take 24-28s, and the provider asks for 60s.
const TIMEOUT_MS = 60_000;

/** The provider returns either a string or `{ code, message }` per number. */
const TrackError = z.union([
  z.string(),
  z.object({ code: z.string().optional(), message: z.string().optional() }),
]);
export type TrackError = z.infer<typeof TrackError>;

export const errorText = (error: TrackError): string =>
  typeof error === "string" ? error : (error.message ?? error.code ?? "unknown error");

const TrackResult = z.object({
  trackingNumber: z.string(),
  status: TrackingStatus.catch("unknown").optional(),
  error: TrackError.optional(),
  estimatedDelivery: z.string().nullish(),
  events: z
    .array(
      z.object({
        timestamp: z.string(),
        status: TrackingStatus.catch("unknown"),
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

/** Suppliers write one number in many ways: spaces, dashes, lower case. */
export const cleanNumber = (number: string) => number.replace(/[\s-]/g, "").toUpperCase();

/** Asks the carrier (through shipmenttrackingapi.com) where one package is. */
export async function trackShipment(
  carrier: TrackingCarrier,
  number: string,
): Promise<TrackResult> {
  const key = process.env.SHIPMENT_TRACKING_API_KEY;
  if (!key) throw new Error("SHIPMENT_TRACKING_API_KEY is not set");
  // The provider wants the bare number: no spaces or dashes.
  const trackingNumber = cleanNumber(number);

  const res = await fetch(`${API}/v1/track`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ carrier, trackingNumbers: [trackingNumber] }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`tracking: ${res.status} ${await res.text()}`);

  const body = TrackResponse.parse(await res.json());
  if (!body.success) throw new Error("tracking: the provider reported a failure");
  const result = body.data?.results[0];
  if (!result) throw new Error("tracking: the carrier returned no result");
  return result;
}
