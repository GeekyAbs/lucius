import type { TrackingStatus } from "@lucius/domain";
import type { TrackError, TrackResult } from "../providers/tracking.ts";

/**
 * One carrier answer in the shape the rest of Connect uses, whatever the
 * tracking provider is. Downstream code (the delivered gate, the Retell
 * variables, the JSM comment) only ever sees this.
 */
export interface NormalizedTracking {
  status: TrackingStatus;
  delivered: boolean;
  lastEvent: string | null;
  location: string | null;
  updatedAt: string | null;
  error: TrackError | null;
}

export function normalizeTracking(result: TrackResult): NormalizedTracking {
  const latest = result.events.at(-1);
  return {
    status: result.status ?? "unknown",
    delivered: result.status === "delivered",
    lastEvent: latest?.description ?? null,
    location: latest?.location ?? null,
    updatedAt: latest?.timestamp ?? null,
    error: result.error ?? null,
  };
}
