import { createHmac } from "node:crypto";
import { afterAll, beforeEach, describe, expect, test, vi } from "vite-plus/test";

/**
 * End-to-end of Lucius Connect without core and without the Forge runtime:
 * the real poller, call handler, webhook handler, tracking client and comment
 * builder run; only the outside world is faked (Forge APIs, Retell HTTP,
 * carrier HTTP, the LLM).
 */

const world = vi.hoisted(() => ({
  requests: [] as { key: string; properties?: Record<string, unknown> }[],
  lines: [] as {
    key: string;
    fields: { duedate: string | null; resolution?: { name: string } };
    properties?: Record<string, unknown>;
  }[],
  poProperty: null as unknown,
  comments: [] as { key: string; adf: object }[],
}));

vi.mock("@forge/kvs", () => import("./fake-kvs.ts"));

const queue = vi.hoisted(() => ({ events: [] as { body: never }[] }));
vi.mock("@forge/events", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@forge/events")>()),
  Queue: class {
    push = async (event: { body: never }) => {
      queue.events.push(event);
      return { jobId: "job_1" };
    };
  },
}));

vi.mock("@forge/api", () => {
  const reply = (body: unknown, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
  const requestJira = async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? "GET";
    if (url === "/rest/api/3/search/jql" && method === "POST") {
      const query = JSON.parse(init?.body ?? "{}") as { jql?: string };
      if (query.jql?.startsWith("parent =")) return reply({ issues: world.lines });
      return reply({ issues: world.requests });
    }
    if (url === "/rest/api/3/issue/PRC-1/properties/lucius.po") {
      return world.poProperty
        ? reply({ value: world.poProperty })
        : reply({ errorMessages: ["not found"] }, 404);
    }
    if (url === "/rest/api/3/issue/PRC-1/comment" && method === "POST") {
      const body = JSON.parse(init?.body ?? "{}") as { body: object };
      world.comments.push({ key: "PRC-1", adf: body.body });
      return reply({ id: `comment_${world.comments.length}` }, 201);
    }
    return reply({ errorMessages: [`unexpected ${method} ${url}`] }, 404);
  };
  const route = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce(
      (acc, part, i) => acc + part + (typeof values[i] === "string" ? values[i] : ""),
      "",
    );
  return {
    default: { asApp: () => ({ requestJira }), asUser: () => ({ requestJira }) },
    route,
    webTrigger: { getUrl: async (key: string) => `https://example.atlassian.net/${key}` },
  };
});

const llm = vi.hoisted(() => ({ chat: vi.fn() }));
vi.mock("@forge/llm", () => llm);

import { adfToText, parseLuciusBlock } from "@lucius/domain";
import type { WebTriggerRequest } from "@forge/api";
import { pollRequests } from "../src/triggers/poll.ts";
import { store } from "./fake-kvs.ts";
import { onCallResult } from "../src/calls/result.ts";
import { onCallback } from "../src/webtriggers/callback.ts";

const UPS_NUMBER = "1Z999AA10123456784";
const PHONE = "+13125550142";
const RETELL_KEY = "e2e-retell-secret";

const CARRIER_BODIES: Record<string, unknown> = {
  "1Z999AA10123456784": {
    success: true,
    data: {
      carrier: "ups",
      results: [
        {
          trackingNumber: UPS_NUMBER,
          status: "in_transit",
          events: [
            {
              timestamp: "2026-12-19T10:00:00Z",
              status: "in_transit",
              description: "Departed from Facility",
              location: "Louisville, KY, US",
            },
          ],
        },
      ],
    },
  },
  "1Z999AA10123459999": {
    success: true,
    data: {
      carrier: "ups",
      results: [
        {
          trackingNumber: "1Z999AA10123459999",
          status: "delivered",
          events: [
            {
              timestamp: "2026-12-18T14:30:00Z",
              status: "delivered",
              description: "DELIVERED",
              location: "Chicago, IL, US",
            },
          ],
        },
      ],
    },
  },
  "1Z999AA10123450000": {
    success: true,
    data: {
      carrier: "ups",
      results: [
        {
          trackingNumber: "1Z999AA10123450000",
          error: { code: "not_found", message: "Tracking number not found" },
        },
      ],
    },
  },
};

const retellPayloads: Record<string, unknown>[] = [];
const trackingPayloads: Record<string, unknown>[] = [];

const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  const target = url;
  if (target.startsWith("https://api.shipmenttrackingapi.com")) {
    const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as {
      trackingNumbers: string[];
    };
    trackingPayloads.push(body);
    const number = body.trackingNumbers[0] ?? "";
    return new Response(JSON.stringify(CARRIER_BODIES[number] ?? CARRIER_BODIES[UPS_NUMBER]), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (target === "https://api.retellai.com/v2/create-phone-call") {
    const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<
      string,
      unknown
    >;
    retellPayloads.push(body);
    return new Response(JSON.stringify({ call_id: `call_e2e_${retellPayloads.length}` }), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
  }
  throw new Error(`unexpected fetch: ${target}`);
});

const SETTINGS = {
  procurementProjectKey: "PROC",
  features: { call: true, track: true, quote: false, radar: false },
  callWindow: { startHour: 0, endHour: 24 },
  perContactDailyCap: 3,
  testPhone: null,
};

const LINE = {
  poKey: "PRC-1",
  lineNo: 1,
  partNumber: "MC-400",
  description: "Motor controller",
  qtyOrdered: 100,
  qtyConfirmed: null,
  uom: "ea",
  unitPrice: { amountMinor: 4200, currency: "USD" },
  predicted: null,
  status: "pending",
};

const request = (over: Record<string, unknown> = {}) => ({
  id: "req_e2e1",
  kind: "call",
  lineKeys: ["PRC-12"],
  reason: "no reply after 3 chases",
  createdAt: "2026-12-19T09:00:00Z",
  supplier: { name: "Acme", timezone: "UTC", contactName: "Sam", phone: PHONE },
  tracking: [{ lineKey: "PRC-12", carrier: "ups", number: UPS_NUMBER }],
  ...over,
});

/** Forge handing the queued events to the consumer. */
const drainQueue = async () => {
  for (const event of queue.events.splice(0)) await onCallResult(event as never);
};

/** A signed Retell webhook, exactly as the deployed web trigger would receive it. */
const signedWebhook = (body: string) => {
  const timestamp = Date.now();
  const digest = createHmac("sha256", RETELL_KEY)
    .update(body + timestamp)
    .digest("hex");
  return {
    method: "POST",
    headers: { "x-retell-signature": [`v=${timestamp},d=${digest}`] },
    body,
  } as unknown as WebTriggerRequest;
};

const analyzed = (callId: string, metadata: unknown) =>
  JSON.stringify({
    event: "call_analyzed",
    call: {
      call_id: callId,
      metadata,
      transcript_object: [
        { role: "agent", content: "Hello, I am calling about PO KR-1 and line 1." },
        { role: "user", content: "we can ship forty units on the thirtieth" },
      ],
      public_log_url: "https://example.com/call",
      call_analysis: { call_summary: "Supplier confirmed 40 units." },
    },
  });

beforeEach(() => {
  // A Monday, so the weekend rule does not block the call under test.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-21T12:00:00Z"));
  store.clear();
  world.requests = [];
  world.lines = [];
  world.poProperty = null;
  world.comments = [];
  retellPayloads.length = 0;
  trackingPayloads.length = 0;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);

  process.env.RETELL_API_KEY = RETELL_KEY;
  process.env.RETELL_AGENT_ID = "agent_e2e";
  process.env.RETELL_FROM_NUMBER = "+13125550100";
  process.env.SHIPMENT_TRACKING_API_KEY = "tracking-e2e-key";

  store.set("connect:settings", SETTINGS);
  world.requests = [{ key: "PRC-1", properties: { "lucius.request": request() } }];
  world.poProperty = {
    poNumber: "KR-1",
    supplierId: "sup_acme",
    currency: "USD",
    orderedOn: "2026-11-01",
  };
  world.lines = [
    {
      key: "PRC-12",
      fields: { duedate: "2026-12-24" },
      properties: { "lucius.line": LINE },
    },
  ];

  // The supplier says: forty units on January 30th.
  llm.chat.mockReset();
  llm.chat.mockImplementation(async () => ({
    choices: [
      {
        message: {
          tool_calls: [
            {
              function: {
                arguments: JSON.stringify({
                  changes: [
                    {
                      kind: "ship_date",
                      lineRef: null,
                      value: "2027-01-30",
                      evidence: "we can ship forty units on the thirtieth",
                      confidence: 0.95,
                    },
                  ],
                  unclear: [],
                }),
              },
            },
          ],
        },
      },
    ],
  }));
});

afterAll(() => {
  vi.useRealTimers();
});

describe("Connect end to end", () => {
  test("call: poll → Retell → signed webhook → JSM comment", async () => {
    await pollRequests();

    // 1. The poller read the request and placed exactly one call.
    expect(retellPayloads).toHaveLength(1);
    expect(retellPayloads[0]).toMatchObject({
      from_number: "+13125550100",
      to_number: PHONE,
      override_agent_id: "agent_e2e",
      idempotency_key: "req_e2e1",
      metadata: {
        poKey: "PRC-1",
        requestId: "req_e2e1",
        lineKeys: ["PRC-12"],
        source: "call",
      },
      agent_override: { agent: { webhook_url: "https://example.atlassian.net/provider-callback" } },
    });
    const variables = (
      retellPayloads[0] as { retell_llm_dynamic_variables: Record<string, string> }
    ).retell_llm_dynamic_variables;
    expect(variables).toMatchObject({
      po_number: "KR-1",
      supplier_name: "Acme",
      contact_name: "Sam",
      call_purpose: "Chase the promised shipping date",
      tracking_number: UPS_NUMBER,
      tracking_status: "in_transit",
      last_event: "Departed from Facility",
      last_location: "Louisville, KY, US",
    });

    // 2. The request is marked as dialled, so no later poll repeats it.
    expect(store.get("connect-handled:req_e2e1")).toMatchObject({ state: "dialled" });
    expect(world.comments).toHaveLength(0);

    // 3. Retell posts call_analyzed back; the signature is real HMAC-SHA256.
    const body = analyzed("call_e2e_1", retellPayloads[0]?.metadata);
    const response = await onCallback(signedWebhook(body));
    expect(response.statusCode).toBe(200);
    expect(world.comments).toHaveLength(0);
    await drainQueue();

    // 4. One JSM comment, with the machine block core will read.
    expect(world.comments).toHaveLength(1);
    const text = adfToText(world.comments[0]!.adf);
    expect(text).toContain("Supplier confirmed 40 units.");
    expect(parseLuciusBlock(text)).toMatchObject({
      requestId: "req_e2e1",
      source: "call",
      changes: [{ kind: "ship_date", lineKey: "PRC-12", value: "2027-01-30" }],
    });
    expect(store.get("connect-handled:req_e2e1")).toMatchObject({ state: "done" });

    // 5. A redelivery of the same event is ignored.
    const again = await onCallback(signedWebhook(body));
    expect(again.statusCode).toBe(200);
    await drainQueue();
    expect(world.comments).toHaveLength(1);

    // 6. A forged signature is rejected before any work.
    const forged = await onCallback({
      method: "POST",
      headers: { "x-retell-signature": [`v=${Date.now()},d=${"0".repeat(64)}`] },
      body,
    } as unknown as WebTriggerRequest);
    expect(forged.statusCode).toBe(401);
    expect(queue.events).toHaveLength(0);
    expect(world.comments).toHaveLength(1);
  });

  test("a line cancelled in Jira is not chased", async () => {
    world.lines = [
      {
        key: "PRC-12",
        fields: { duedate: "2026-12-24", resolution: { name: "Won't Do" } },
        properties: { "lucius.line": LINE },
      },
    ];
    await pollRequests();

    expect(retellPayloads).toHaveLength(0);
    expect(adfToText(world.comments[0]?.adf)).toContain("none of the requested lines exist");
  });

  test("delivered: no call, a delivery comment instead", async () => {
    world.requests = [
      {
        key: "PRC-1",
        properties: {
          "lucius.request": request({
            id: "req_e2e2",
            tracking: [{ lineKey: "PRC-12", carrier: "ups", number: "1Z999AA10123459999" }],
          }),
        },
      },
    ];

    await pollRequests();

    expect(retellPayloads).toHaveLength(0);
    expect(world.comments).toHaveLength(1);
    const text = adfToText(world.comments[0]!.adf);
    expect(text).toContain("Delivered (Chicago, IL, US, 2026-12-18T14:30:00Z). No call needed.");
    expect(store.get("contact-calls:13125550142")).toEqual([]);
  });

  test("track: an unknowable number is reported on the PO, not crashed", async () => {
    world.requests = [
      {
        key: "PRC-1",
        properties: {
          "lucius.request": request({
            id: "req_e2e3",
            kind: "track",
            tracking: [{ lineKey: "PRC-12", carrier: "ups", number: "1Z999AA10123450000" }],
          }),
        },
      },
    ];

    await pollRequests();

    expect(retellPayloads).toHaveLength(0);
    expect(world.comments).toHaveLength(1);
    const text = adfToText(world.comments[0]!.adf);
    expect(text).toContain("PRC-12: Tracking 1Z999AA10123450000: no status from the carrier");
    expect(text).toContain("Tracking number not found");
    expect(parseLuciusBlock(text)).toMatchObject({ requestId: "req_e2e3", source: "track" });
  });
});
