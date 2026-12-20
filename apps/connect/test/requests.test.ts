import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

vi.mock("@forge/kvs", () => import("./fake-kvs.ts"));

vi.mock("../src/jira/comment.ts", () => ({ addComment: vi.fn(), textAdf: vi.fn() }));

import { failAfterSet, store } from "./fake-kvs.ts";
import { claimRequest } from "../src/requests.ts";

beforeEach(() => {
  store.clear();
  failAfterSet.clear();
});

describe("claimRequest", () => {
  test("only one caller wins a request", async () => {
    expect(await claimRequest("req_01")).toBe(true);
    expect(await claimRequest("req_01")).toBe(false);
  });

  test("a write that committed but errored is still the caller's claim", async () => {
    failAfterSet.add("connect-handled:req_02");
    expect(await claimRequest("req_02")).toBe(true);
  });

  test("takes over a claim left behind by a dead run", async () => {
    store.set("connect-handled:req_03", {
      state: "claimed",
      at: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
      token: "dead-run",
    });
    expect(await claimRequest("req_03")).toBe(true);
    expect(await claimRequest("req_03")).toBe(false);
  });

  test("never claims a finished request again", async () => {
    store.set("connect-handled:req_04", {
      state: "done",
      at: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
    });
    expect(await claimRequest("req_04")).toBe(false);
  });

  test("never claims a request whose call is already out", async () => {
    store.set("connect-handled:req_05", {
      state: "dialled",
      at: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
      callId: "call_1",
    });
    expect(await claimRequest("req_05")).toBe(false);
  });
});
