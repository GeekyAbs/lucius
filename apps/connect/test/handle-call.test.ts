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
  addComment: vi.fn(async () => undefined),
  loadPo: vi.fn(),
  textAdf: (text: string) => ({ text }),
  webTriggerUrl: vi.fn(async () => "https://example.com/hook"),
}));
vi.mock("../src/jira.ts", () => jira);

const retell = vi.hoisted(() => ({ createPhoneCall: vi.fn(async () => ({ callId: "call_1" })) }));
vi.mock("../src/providers/retell.ts", () => retell);

const tracking = vi.hoisted(() => ({ trackShipment: vi.fn() }));
vi.mock("../src/providers/tracking.ts", () => tracking);

const settings = vi.hoisted(() => ({ getSettings: vi.fn() }));
vi.mock("../src/settings.ts", () => settings);

import type { ConnectRequest } from "@lucius/domain";
import { IssueKey } from "@lucius/domain";
import { handleCall } from "../src/calls/handle.ts";

const PHONE = "+13125550142";
const baseSettings = {
  procurementProjectKey: "PROC",
  features: { call: true, track: true, quote: false, radar: false },
  callWindow: { startHour: 0, endHour: 24 },
  perContactDailyCap: 1,
  testPhone: null,
};

const request = (over: Partial<ConnectRequest> = {}): ConnectRequest =>
  ({
    id: "req_01",
    kind: "call",
    lineKeys: ["PRC-12"],
    reason: "no reply after 3 chases",
    createdAt: "2026-12-18T09:00:00Z",
    supplier: { name: "Acme", timezone: "UTC", contactName: "Sam", phone: PHONE },
    ...over,
  }) as ConnectRequest;

beforeEach(() => {
  state.store.clear();
  jira.addComment.mockClear();
  jira.loadPo.mockReset();
  jira.loadPo.mockResolvedValue({
    po: { poNumber: "KR-1" },
    lines: [{ key: "PRC-12", lineNo: 1, partNumber: "MC-400" }],
  });
  retell.createPhoneCall.mockClear();
  retell.createPhoneCall.mockResolvedValue({ callId: "call_1" });
  tracking.trackShipment.mockReset();
  tracking.trackShipment.mockResolvedValue({
    trackingNumber: "1Z999AA10123456784",
    status: "in_transit",
    events: [],
  });
  settings.getSettings.mockReset();
  settings.getSettings.mockResolvedValue(baseSettings);
});

describe("handleCall", () => {
  test("places the call and records its context", async () => {
    await handleCall("PRC-1", request());

    expect(retell.createPhoneCall).toHaveBeenCalledTimes(1);
    expect(retell.createPhoneCall).toHaveBeenCalledWith(
      expect.objectContaining({
        variables: expect.objectContaining({ call_purpose: expect.stringContaining("Chase") }),
      }),
    );
    expect(state.store.get("call:call_1")).toMatchObject({ requestId: "req_01" });
    expect(jira.addComment).not.toHaveBeenCalled();
  });

  test("a quote call asks for a quote instead", async () => {
    await handleCall("PRC-1", request({ kind: "quote" }), "quote");

    expect(retell.createPhoneCall).toHaveBeenCalledWith(
      expect.objectContaining({
        variables: expect.objectContaining({
          call_purpose: expect.stringContaining("Ask for a quote"),
        }),
      }),
    );
  });

  test("comments instead of calling without a phone number", async () => {
    await handleCall("PRC-1", request({ supplier: undefined }));

    expect(retell.createPhoneCall).not.toHaveBeenCalled();
    expect(jira.addComment).toHaveBeenCalledTimes(1);
  });

  test("does not call outside the supplier's hours, and leaves the request for later", async () => {
    const hour = new Date().getUTCHours();
    settings.getSettings.mockResolvedValue({
      ...baseSettings,
      callWindow: { startHour: (hour + 2) % 24, endHour: (hour + 3) % 24 },
    });
    await handleCall("PRC-1", request());

    expect(retell.createPhoneCall).not.toHaveBeenCalled();
    expect(state.store.get("connect-handled:req_01")).toBeUndefined();
  });

  test("does not guess a time zone", async () => {
    await handleCall("PRC-1", request({ supplier: { ...request().supplier!, timezone: null } }));

    expect(retell.createPhoneCall).not.toHaveBeenCalled();
  });

  test("releases the claim when the contact cap is full", async () => {
    state.store.set(`contact-calls:${PHONE}`, [new Date().toISOString()]);
    await handleCall("PRC-1", request());

    expect(retell.createPhoneCall).not.toHaveBeenCalled();
    expect(state.store.get("connect-handled:req_01")).toBeUndefined();
  });
});

describe("handleCall with tracking", () => {
  const withTracking = () =>
    request({
      tracking: [
        { lineKey: IssueKey.parse("PRC-12"), carrier: "ups", number: "1Z999AA10123456784" },
      ],
    });

  test("a delivered package gets a comment instead of a call", async () => {
    tracking.trackShipment.mockResolvedValue({
      trackingNumber: "1Z999AA10123456784",
      status: "delivered",
      events: [
        {
          timestamp: "2026-12-18T10:00:00Z",
          status: "delivered",
          description: "DELIVERED",
          location: "Chicago, IL, US",
        },
      ],
    });

    await handleCall("PRC-1", withTracking());

    expect(retell.createPhoneCall).not.toHaveBeenCalled();
    expect(jira.addComment).toHaveBeenCalledTimes(1);
    expect(state.store.get(`contact-calls:${PHONE}`)).toBeUndefined();
  });

  test("a delayed package still calls, with the carrier status in the variables", async () => {
    await handleCall("PRC-1", withTracking());

    expect(retell.createPhoneCall).toHaveBeenCalledWith(
      expect.objectContaining({
        variables: expect.objectContaining({ tracking_status: "in_transit" }),
      }),
    );
  });

  test("a tracking failure does not block the call", async () => {
    tracking.trackShipment.mockRejectedValue(new Error("carrier down"));
    await handleCall("PRC-1", withTracking());

    expect(retell.createPhoneCall).toHaveBeenCalledTimes(1);
  });
});
