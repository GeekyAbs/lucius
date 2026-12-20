import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  failKeys: new Set<string>(),
}));

vi.mock("@forge/kvs", () => ({
  kvs: {
    get: async (key: string) => state.store.get(key),
    set: async (key: string, value: unknown, options?: { keyPolicy?: string }) => {
      if (options?.keyPolicy === "FAIL_IF_EXISTS" && state.store.has(key)) {
        throw new Error("key already exists");
      }
      if (state.failKeys.has(key)) throw new Error(`kvs is down for ${key}`);
      state.store.set(key, value);
    },
    delete: async (key: string) => {
      state.store.delete(key);
    },
  },
}));

const jira = vi.hoisted(() => ({
  addComment: vi.fn<(issueKey: string, adf: object) => Promise<void>>(async () => undefined),
  loadPo: vi.fn(async () => ({ po: { poNumber: "KR-1" }, lines: [] })),
}));
vi.mock("../src/jira.ts", () => jira);

const reader = vi.hoisted(() => ({
  readCall: vi.fn(async () => ({ result: { changes: [], unclear: [] }, dropped: [] })),
  isQuotaError: () => false,
}));
vi.mock("../src/calls/extract.ts", () => reader);

import { adfToText, parseLuciusBlock } from "@lucius/domain";
import { handleRetellEvent } from "../src/calls/webhook.ts";

const CONTEXT = {
  requestId: "req_01",
  poKey: "PRC-1",
  lineKeys: ["PRC-12"],
  contactPhone: "+13125550142",
};

const analyzed = (callId: string) =>
  JSON.stringify({
    event: "call_analyzed",
    call: {
      call_id: callId,
      transcript: "Agent: hello\nUser: we can ship forty on the thirtieth",
      public_log_url: "https://example.com/call",
      call_analysis: { call_summary: "Supplier confirmed 40." },
    },
  });

beforeEach(() => {
  state.store.clear();
  state.failKeys.clear();
  jira.addComment.mockClear();
  jira.loadPo.mockClear();
  reader.readCall.mockReset();
  reader.readCall.mockResolvedValue({ result: { changes: [], unclear: [] }, dropped: [] });
});

describe("handleRetellEvent", () => {
  test("posts one comment and ignores a redelivery", async () => {
    state.store.set("call:call_1", CONTEXT);
    await handleRetellEvent(analyzed("call_1"));
    await handleRetellEvent(analyzed("call_1"));

    expect(jira.addComment).toHaveBeenCalledTimes(1);
    const adf = jira.addComment.mock.calls[0]?.[1];
    expect(parseLuciusBlock(adfToText(adf))?.requestId).toBe("req_01");
  });

  test("ignores a call this install did not place", async () => {
    await handleRetellEvent(analyzed("call_unknown"));
    expect(jira.addComment).not.toHaveBeenCalled();
  });

  test("a fresh processing marker asks Retell for a redelivery", async () => {
    state.store.set("call:call_1", CONTEXT);
    state.store.set("webhook:call_analyzed:call_1", {
      state: "processing",
      at: new Date().toISOString(),
    });

    await expect(handleRetellEvent(analyzed("call_1"))).rejects.toThrow("retry later");
    expect(jira.addComment).not.toHaveBeenCalled();
  });

  test("a stale processing marker is taken over", async () => {
    state.store.set("call:call_1", CONTEXT);
    state.store.set("webhook:call_analyzed:call_1", {
      state: "processing",
      at: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    });

    await handleRetellEvent(analyzed("call_1"));
    expect(jira.addComment).toHaveBeenCalledTimes(1);
  });

  test("a failed analysis can be retried", async () => {
    state.store.set("call:call_1", CONTEXT);
    reader.readCall.mockRejectedValueOnce(new Error("model down"));
    await expect(handleRetellEvent(analyzed("call_1"))).rejects.toThrow("model down");

    await handleRetellEvent(analyzed("call_1"));
    expect(jira.addComment).toHaveBeenCalledTimes(1);
  });

  test("a retry after the comment was posted does not post it twice", async () => {
    state.store.set("call:call_1", CONTEXT);
    state.failKeys.add("connect-handled:req_01");

    await expect(handleRetellEvent(analyzed("call_1"))).rejects.toThrow("kvs is down");
    expect(jira.addComment).toHaveBeenCalledTimes(1);

    state.failKeys.clear();
    await handleRetellEvent(analyzed("call_1"));
    expect(jira.addComment).toHaveBeenCalledTimes(1);
  });
});
