import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { createPhoneCall } from "../src/providers/retell.ts";

const saved = { ...process.env };
const input = {
  toNumber: "+13125550142",
  webhookUrl: "https://example.com/hook",
  requestId: "req_01",
  metadata: { poKey: "PRC-1" },
  opening: "Hi, this is Lucius, an AI assistant calling for Asha Rao.",
  variables: { call_kind: "late order" },
};

beforeEach(() => {
  process.env.RETELL_API_KEY = "key";
  process.env.RETELL_AGENT_ID = "agent_1";
  process.env.RETELL_FROM_NUMBER = "+13125550100";
});

afterEach(() => {
  process.env = { ...saved };
  vi.unstubAllGlobals();
});

describe("createPhoneCall", () => {
  test("sends the documented payload", async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(JSON.stringify({ call_id: "call_1" }), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    expect(await createPhoneCall(input)).toEqual({ callId: "call_1" });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.retellai.com/v2/create-phone-call");
    expect(init?.headers).toMatchObject({ Authorization: "Bearer key" });
    expect(JSON.parse(typeof init?.body === "string" ? init.body : "{}")).toMatchObject({
      from_number: "+13125550100",
      to_number: "+13125550142",
      override_agent_id: "agent_1",
      idempotency_key: "req_01",
      metadata: { poKey: "PRC-1" },
      // A variable nobody set must be sent empty, or the agent reads out "{{tracking_status}}".
      retell_llm_dynamic_variables: { call_kind: "late order", tracking_status: "" },
      agent_override: {
        agent: {
          webhook_url: "https://example.com/hook",
          webhook_events: ["call_analyzed"],
          max_call_duration_ms: 300_000,
          // Nobody agreed to be recorded, so Retell keeps neither the audio nor the transcript.
          data_storage_setting: "basic_attributes_only",
        },
        retell_llm: { begin_message: input.opening },
      },
    });
  });

  test("surfaces a provider error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("bad number", { status: 400 })),
    );
    await expect(createPhoneCall(input)).rejects.toThrow("400");
  });

  test("retries once after a timeout, since the call may already exist", async () => {
    const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(timeout)
      .mockResolvedValueOnce(new Response(JSON.stringify({ call_id: "call_2" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await createPhoneCall(input)).toEqual({ callId: "call_2" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("fails clearly when the from number is not configured", async () => {
    delete process.env.RETELL_FROM_NUMBER;
    await expect(createPhoneCall(input)).rejects.toThrow("RETELL_FROM_NUMBER is not set");
  });
});
