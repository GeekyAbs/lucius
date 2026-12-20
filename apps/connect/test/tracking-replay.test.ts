import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { trackShipment } from "../src/providers/tracking.ts";
import delivered from "./fixtures/tracking/delivered.json";
import notFound from "./fixtures/tracking/not-found.json";

const saved = process.env.SHIPMENT_TRACKING_API_KEY;

beforeEach(() => {
  process.env.SHIPMENT_TRACKING_API_KEY = "test-key";
});

afterEach(() => {
  if (saved === undefined) delete process.env.SHIPMENT_TRACKING_API_KEY;
  else process.env.SHIPMENT_TRACKING_API_KEY = saved;
  vi.unstubAllGlobals();
});

const respondWith = (body: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response(JSON.stringify(body), { status: 200 }),
    ),
  );

describe("trackShipment replay", () => {
  test("a delivered package keeps its events", async () => {
    respondWith(delivered);
    const result = await trackShipment("ups", "1Z999AA10123456784");

    expect(result.status).toBe("delivered");
    expect(result.events.map((event) => event.status)).toEqual([
      "pending",
      "in_transit",
      "delivered",
    ]);
    expect(result.events.at(-1)?.description).toBe("DELIVERED");
  });

  test("a not-found number comes back as an error, not a crash", async () => {
    respondWith(notFound);
    const result = await trackShipment("ups", "1Z999AA10123456784");

    expect(result.status).toBeUndefined();
    expect(result.error).toEqual({ code: "not_found", message: "Tracking number not found" });
  });
});
