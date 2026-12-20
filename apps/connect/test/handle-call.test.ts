import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";

vi.mock("@forge/kvs", () => import("./fake-kvs.ts"));

vi.mock("@forge/api", () => ({ webTrigger: { getUrl: async () => "https://example.com/hook" } }));

const jira = vi.hoisted(() => ({
  addComment: vi.fn<(poKey: string, adf: object) => Promise<void>>(async () => undefined),
  loadPo: vi.fn(),
  textAdf: (text: string) => ({ text }),
}));
vi.mock("../src/jira/comment.ts", () => jira);
vi.mock("../src/jira/po.ts", () => jira);

const retell = vi.hoisted(() => ({
  createPhoneCall: vi.fn(async () => ({ callId: "call_1" })),
  missingRetellVariables: vi.fn((): string[] => []),
}));
vi.mock("../src/providers/retell.ts", () => retell);

const tracking = vi.hoisted(() => ({ trackShipment: vi.fn() }));
vi.mock("../src/providers/tracking.ts", () => tracking);

const settings = vi.hoisted(() => ({ getSettings: vi.fn() }));
vi.mock("../src/settings.ts", () => settings);

import type { ConnectRequest } from "@lucius/domain";
import { IssueKey } from "@lucius/domain";
import { kvs, store } from "./fake-kvs.ts";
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
  // A Monday, so the weekend rule does not block the call under test.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-21T12:00:00Z"));
  store.clear();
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

afterEach(() => {
  vi.useRealTimers();
});

describe("handleCall", () => {
  test("places the call, puts its context on it and marks it dialled", async () => {
    await handleCall("PRC-1", request());

    expect(retell.createPhoneCall).toHaveBeenCalledTimes(1);
    expect(retell.createPhoneCall).toHaveBeenCalledWith(
      expect.objectContaining({
        variables: expect.objectContaining({ call_purpose: expect.stringContaining("Chase") }),
        metadata: { poKey: "PRC-1", requestId: "req_01", lineKeys: ["PRC-12"], source: "call" },
      }),
    );
    expect(store.get("connect-handled:req_01")).toMatchObject({ state: "dialled" });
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
    expect(store.get("connect-handled:req_01")).toBeUndefined();
  });

  test("does not guess a time zone", async () => {
    await handleCall("PRC-1", request({ supplier: { ...request().supplier!, timezone: null } }));

    expect(retell.createPhoneCall).not.toHaveBeenCalled();
  });

  test("releases the claim when the contact cap is full", async () => {
    store.set("contact-calls:13125550142", [new Date().toISOString()]);
    await handleCall("PRC-1", request());

    expect(retell.createPhoneCall).not.toHaveBeenCalled();
    expect(store.get("connect-handled:req_01")).toBeUndefined();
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
    expect(store.get("contact-calls:13125550142")).toEqual([]);
    expect(store.get("connect-handled:req_01")).toMatchObject({ state: "done" });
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

  test("does not skip when only one of the requested lines is delivered", async () => {
    jira.loadPo.mockResolvedValue({
      po: { poNumber: "KR-1" },
      lines: [
        { key: "PRC-12", lineNo: 1, partNumber: "MC-400" },
        { key: "PRC-13", lineNo: 2, partNumber: "MC-401" },
      ],
    });
    tracking.trackShipment.mockResolvedValue({
      trackingNumber: "1Z999AA10123456784",
      status: "delivered",
      events: [],
    });

    await handleCall(
      "PRC-1",
      request({
        lineKeys: [IssueKey.parse("PRC-12"), IssueKey.parse("PRC-13")],
        tracking: [
          { lineKey: IssueKey.parse("PRC-12"), carrier: "ups", number: "1Z999AA10123456784" },
        ],
      }),
    );

    expect(retell.createPhoneCall).toHaveBeenCalledTimes(1);
  });
});

describe("handleCall failures", () => {
  test.each([500, 429, 409])("a %i from Retell is tried again later", async (status) => {
    retell.createPhoneCall.mockRejectedValueOnce(new Error(`retell create call: ${status} wait`));

    await handleCall("PRC-1", request());

    expect(jira.addComment).not.toHaveBeenCalled();
    expect(store.get("contact-calls:13125550142")).toEqual([]);
    expect(store.get("connect-handled:req_01")).toBeUndefined();
  });

  test("a missing Retell key is said once, not retried forever", async () => {
    retell.missingRetellVariables.mockReturnValue(["RETELL_FROM_NUMBER"]);

    await handleCall("PRC-1", request());
    await handleCall("PRC-1", request());

    expect(jira.addComment).toHaveBeenCalledTimes(1);
    expect(jira.addComment.mock.calls[0]?.[1]).toEqual({
      text: "I could not place the call: RETELL_FROM_NUMBER not set in Connect.",
    });
    expect(retell.createPhoneCall).not.toHaveBeenCalled();
    retell.missingRetellVariables.mockReturnValue([]);
  });

  test("storage that stays down after the dial frees neither the request nor the contact", async () => {
    retell.createPhoneCall.mockImplementationOnce(async () => {
      const down = new Error("kvs is down");
      for (let i = 0; i < 3; i += 1) kvs.set.mockRejectedValueOnce(down);
      return { callId: "call_1" };
    });

    await expect(handleCall("PRC-1", request())).rejects.toThrow("kvs is down");
    await handleCall("PRC-1", request());

    expect(retell.createPhoneCall).toHaveBeenCalledTimes(1);
    expect(store.get("contact-calls:13125550142")).toHaveLength(1);
  });

  test("one failed write after the dial is tried again", async () => {
    retell.createPhoneCall.mockImplementationOnce(async () => {
      kvs.set.mockRejectedValueOnce(new Error("kvs is down"));
      return { callId: "call_1" };
    });
    await handleCall("PRC-1", request());
    expect(store.get("connect-handled:req_01")).toMatchObject({ state: "dialled" });
  });

  test("a permanent provider error is said once and not retried", async () => {
    retell.createPhoneCall.mockRejectedValueOnce(new Error("retell create call: 400 bad number"));

    await handleCall("PRC-1", request());

    expect(jira.addComment).toHaveBeenCalledTimes(1);
    expect(store.get("connect-handled:req_01")).toMatchObject({ state: "done" });
  });
});
