import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({ store: new Map<string, unknown>() }));

vi.mock("@forge/kvs", () => ({
  kvs: {
    get: async (key: string) => state.store.get(key),
    set: async (key: string, value: unknown, options?: { keyPolicy?: string }) => {
      if (options?.keyPolicy === "FAIL_IF_EXISTS" && state.store.has(key)) {
        throw new Error("key already exists");
      }
      state.store.set(key, value);
    },
    delete: async (key: string) => {
      state.store.delete(key);
    },
  },
}));

const jira = vi.hoisted(() => ({
  addComment: vi.fn<(issueKey: string, adf: object) => Promise<void>>(async () => undefined),
  textAdf: (text: string) => ({ type: "doc", text }),
}));
vi.mock("../src/jira.ts", () => jira);

const tracking = vi.hoisted(() => ({ trackShipment: vi.fn() }));
vi.mock("../src/providers/tracking.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/providers/tracking.ts")>()),
  trackShipment: tracking.trackShipment,
}));

import { adfToText, parseLuciusBlock } from "@lucius/domain";
import { handleTrack } from "../src/tracking/handle.ts";

const request = {
  id: "req_track",
  kind: "track",
  lineKeys: ["PRC-12", "PRC-13"],
  reason: "check the shipment",
  createdAt: "2026-12-19T09:00:00Z",
  tracking: [
    { lineKey: "PRC-12", carrier: "ups", number: "1Z999AA10123456784" },
    { lineKey: "PRC-13", carrier: "ups", number: "1Z999AA10123450000" },
  ],
} as never;

beforeEach(() => {
  state.store.clear();
  jira.addComment.mockClear();
  tracking.trackShipment.mockReset();
});

describe("handleTrack", () => {
  test("one failing number does not throw away the other", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.store.set("track-attempts:req_track", 2);
    tracking.trackShipment
      .mockRejectedValueOnce(new Error("carrier is down"))
      .mockResolvedValueOnce({
        trackingNumber: "1Z999AA10123450000",
        status: "in_transit",
        events: [
          {
            timestamp: "2026-12-19T10:00:00Z",
            status: "in_transit",
            description: "Departed from Facility",
            location: "Louisville, KY, US",
          },
        ],
      });

    await handleTrack("PRC-1", request);

    expect(jira.addComment).toHaveBeenCalledTimes(1);
    const text = adfToText(jira.addComment.mock.calls[0]?.[1]);
    expect(text).toContain("PRC-12: tracking 1Z999AA10123456784 failed: carrier is down");
    expect(text).toContain("PRC-13: Tracking 1Z999AA10123450000");
    expect(parseLuciusBlock(text)?.source).toBe("track");
    expect(state.store.get("connect-handled:req_track")).toMatchObject({ state: "done" });
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  test("when every number fails the request is left for a retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    tracking.trackShipment.mockRejectedValue(new Error("carrier is down"));

    await handleTrack("PRC-1", request);

    expect(jira.addComment).not.toHaveBeenCalled();
    expect(state.store.get("connect-handled:req_track")).toBeUndefined();
  });

  test("after three attempts it explains and stops", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.store.set("track-attempts:req_track", 2);
    tracking.trackShipment.mockRejectedValue(new Error("carrier is down"));

    await handleTrack("PRC-1", request);

    expect(jira.addComment).toHaveBeenCalledTimes(1);
    expect(adfToText(jira.addComment.mock.calls[0]?.[1])).toContain("carrier is down");
    expect(state.store.get("connect-handled:req_track")).toMatchObject({ state: "done" });
  });
});
