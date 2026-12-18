import { describe, expect, test } from "vite-plus/test";
import { ConnectSettings, DEFAULT_CONNECT_SETTINGS, capabilitiesFor } from "../../src/index.ts";

describe("ConnectSettings", () => {
  test("defaults are valid", () => {
    expect(ConnectSettings.safeParse(DEFAULT_CONNECT_SETTINGS).success).toBe(true);
  });

  test("capabilities follow the switches", () => {
    const settings = {
      ...DEFAULT_CONNECT_SETTINGS,
      features: { call: false, track: true, quote: true, radar: false },
    };
    expect(capabilitiesFor(settings)).toEqual(["track", "quote"]);
  });

  test("rejects a call window that ends before it starts", () => {
    const bad = { ...DEFAULT_CONNECT_SETTINGS, callWindow: { startHour: 17, endHour: 9 } };
    expect(ConnectSettings.safeParse(bad).success).toBe(false);
  });

  test("rejects a non-positive contact cap", () => {
    expect(
      ConnectSettings.safeParse({ ...DEFAULT_CONNECT_SETTINGS, perContactDailyCap: 0 }).success,
    ).toBe(false);
  });

  test("rejects a malformed project key", () => {
    expect(
      ConnectSettings.safeParse({ ...DEFAULT_CONNECT_SETTINGS, procurementProjectKey: "proc-1" })
        .success,
    ).toBe(false);
  });
});
