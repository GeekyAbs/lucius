import { describe, expect, test } from "vite-plus/test";
import { normalizeTracking } from "../src/tracking/normalize.ts";

describe("normalizeTracking", () => {
  test("keeps the latest scan and marks a delivery", () => {
    const normalized = normalizeTracking({
      trackingNumber: "1Z999AA10123456784",
      status: "delivered",
      events: [
        {
          timestamp: "2026-12-18T09:00:00Z",
          status: "in_transit",
          description: "Departed",
          location: "Louisville, KY, US",
        },
        {
          timestamp: "2026-12-18T14:30:00Z",
          status: "delivered",
          description: "DELIVERED",
          location: "Chicago, IL, US",
        },
      ],
    });

    expect(normalized).toEqual({
      status: "delivered",
      delivered: true,
      lastEvent: "DELIVERED",
      location: "Chicago, IL, US",
      updatedAt: "2026-12-18T14:30:00Z",
      error: null,
    });
  });

  test("a carrier error is carried through with an unknown status", () => {
    const normalized = normalizeTracking({
      trackingNumber: "1Z999AA10123450000",
      error: { code: "not_found", message: "Tracking number not found" },
      events: [],
    });

    expect(normalized).toMatchObject({
      status: "unknown",
      delivered: false,
      lastEvent: null,
      error: { code: "not_found", message: "Tracking number not found" },
    });
  });

  test("no events means no scan details", () => {
    const normalized = normalizeTracking({
      trackingNumber: "1Z999AA10123456784",
      status: "pending",
      events: [],
    });

    expect(normalized).toMatchObject({
      status: "pending",
      delivered: false,
      lastEvent: null,
      location: null,
      updatedAt: null,
      error: null,
    });
  });
});
