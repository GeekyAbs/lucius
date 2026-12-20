import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  failAfterSet: new Set<string>(),
}));

vi.mock("@forge/kvs", () => ({
  kvs: {
    get: async (key: string) => state.store.get(key),
    set: async (key: string, value: unknown, options?: { keyPolicy?: string }) => {
      if (options?.keyPolicy === "FAIL_IF_EXISTS" && state.store.has(key)) {
        throw new Error("key already exists");
      }
      state.store.set(key, value);
      if (state.failAfterSet.delete(key)) throw new Error("network died after commit");
    },
    delete: async (key: string) => {
      state.store.delete(key);
    },
  },
}));

import { claimRequest } from "../src/requests.ts";

beforeEach(() => {
  state.store.clear();
  state.failAfterSet.clear();
});

describe("claimRequest", () => {
  test("only one caller wins a request", async () => {
    expect(await claimRequest("req_01")).toBe(true);
    expect(await claimRequest("req_01")).toBe(false);
  });

  test("a write that committed but errored is still the caller's claim", async () => {
    state.failAfterSet.add("connect-handled:req_02");
    expect(await claimRequest("req_02")).toBe(true);
  });

  test("takes over a claim left behind by a dead run", async () => {
    state.store.set("connect-handled:req_03", {
      state: "claimed",
      at: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
      token: "dead-run",
    });
    expect(await claimRequest("req_03")).toBe(true);
    expect(await claimRequest("req_03")).toBe(false);
  });

  test("never claims a finished request again", async () => {
    state.store.set("connect-handled:req_04", {
      state: "done",
      at: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
    });
    expect(await claimRequest("req_04")).toBe(false);
  });

  test("never claims a request whose call is already out", async () => {
    state.store.set("connect-handled:req_05", {
      state: "dialled",
      at: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
      callId: "call_1",
    });
    expect(await claimRequest("req_05")).toBe(false);
  });
});
