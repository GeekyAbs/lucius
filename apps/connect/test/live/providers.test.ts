import "./env.ts";
import { describe, expect, test } from "vite-plus/test";
import { guessCarrier, type TrackingCarrier } from "@lucius/domain";
import { searchExa } from "../../src/providers/exa.ts";
import { createPhoneCall } from "../../src/providers/retell.ts";
import { trackShipment } from "../../src/providers/tracking.ts";

// Opt in with CONNECT_LIVE=1 after filling .env. Never in CI: these spend money.
const describeLive = process.env.CONNECT_LIVE === "1" ? describe : describe.skip;

describeLive("live providers", () => {
  test("Exa answers a search", async () => {
    const results = await searchExa("port congestion China electronics suppliers");
    expect(results.length).toBeGreaterThan(0);
    expect(results[0]?.url).toMatch(/^https?:\/\//);
  }, 30_000);

  test.skipIf(!process.env.SHIPMENT_TRACKING_API_KEY)(
    "shipment tracking answers",
    async () => {
      // A made-up number still proves auth, the request shape and the response parsing.
      const number = process.env.SHIPMENT_TRACKING_NUMBER ?? "1Z999AA10123456784";
      const carrier =
        (process.env.SHIPMENT_TRACKING_CARRIER as TrackingCarrier | undefined) ??
        guessCarrier(number) ??
        "ups";

      try {
        const result = await trackShipment(carrier as TrackingCarrier, number);
        expect(result.trackingNumber.replace(/[\s-]/g, "")).toBe(number.replace(/[\s-]/g, ""));
        expect(result.status ?? result.error).toBeDefined();
      } catch (err) {
        // The provider may reject a fake number, but never for auth reasons.
        expect(String(err)).not.toMatch(/\b401\b|\b403\b/);
      }
    },
    70_000,
  );

  // The Retell agent's prompt should use {{call_purpose}} so the call is short and says hi.
  test.skipIf(!process.env.RETELL_TEST_TO_NUMBER || !process.env.RETELL_FROM_NUMBER)(
    "Retell places a short call",
    async () => {
      const { callId } = await createPhoneCall({
        toNumber: process.env.RETELL_TEST_TO_NUMBER ?? "",
        webhookUrl: "https://example.com/lucius-test-webhook",
        requestId: `test_${Date.now()}`,
        metadata: { test: "true" },
        variables: {
          po_number: "TEST",
          supplier_name: "Test supplier",
          contact_name: "Test contact",
          reason: "Testing the Lucius call setup",
          line_details: "no PO lines",
          call_purpose: "Say hi, say this is a short test call, and hang up.",
        },
      });
      expect(callId).toBeTruthy();
    },
  );
});
