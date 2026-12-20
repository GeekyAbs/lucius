import { z } from "zod";

/** The carriers shipmenttrackingapi.com speaks. */
export const TrackingCarrier = z.enum(["usps", "ups", "fedex", "dhl"]);
export type TrackingCarrier = z.infer<typeof TrackingCarrier>;

/** What the carrier says a package is doing, normalised to nine words. */
export const TrackingStatus = z.enum([
  "pending",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "failed",
  "returned",
  "cancelled",
  "lost",
  "unknown",
]);
export type TrackingStatus = z.infer<typeof TrackingStatus>;

const NAMES: Record<TrackingCarrier, RegExp> = {
  ups: /\b(ups|united parcel)\b/,
  usps: /\b(usps|postal)\b/,
  fedex: /\b(fedex|fed ex|federal express)\b/,
  dhl: /\bdhl\b/,
};

/** The carrier a supplier named ("FedEx Express"), or null when it is none we can check, or several. */
export function carrierNamed(name: string): TrackingCarrier | null {
  const text = name.toLowerCase();
  const found = TrackingCarrier.options.filter((carrier) => NAMES[carrier].test(text));
  return found.length === 1 ? found[0]! : null;
}

/** Best guess from the number's shape, or null when it is ambiguous. */
export function guessCarrier(number: string): TrackingCarrier | null {
  const n = number.replace(/[\s-]/g, "").toUpperCase();
  if (/^1Z[0-9A-Z]{16}$/.test(n)) return "ups";
  if (/^(94|92|93|95)\d{20}$/.test(n) || /^\d{20,22}$/.test(n)) return "usps";
  if (/^\d{12}$/.test(n) || /^\d{15}$/.test(n)) return "fedex";
  if (/^\d{10}$/.test(n)) return "dhl";
  return null;
}
