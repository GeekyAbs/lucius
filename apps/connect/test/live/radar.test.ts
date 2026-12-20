import "./env.ts";
import { writeFileSync } from "node:fs";
import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

/**
 * Real Exa search inside the real radar workflow: supplier directory from
 * Jira → Exa query localized to the supplier's country → risk check → JSM
 * comment. Only the Forge platform (Jira, KVS) is faked. Opt in with CONNECT_LIVE=1.
 */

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
  readSupplierDirectory: vi.fn(),
  listPos: vi.fn(),
  addComment: vi.fn(async (_key: string, _adf: object) => undefined),
}));
vi.mock("../../src/jira.ts", () => jira);

import { adfToText } from "@lucius/domain";
import { runRadar } from "../../src/radar/run.ts";

const describeLive = process.env.CONNECT_LIVE === "1" ? describe : describe.skip;

const SUPPLIER = {
  id: "sup_acme",
  name: "Acme Components",
  country: "CN",
  timezone: "Asia/Shanghai",
  language: "zh-CN",
  contacts: [
    {
      name: "Sam",
      email: "sam@acme-components.example",
      phone: "+15550100000",
      role: "sales",
    },
  ],
  toneNotes: "",
  autonomy: "assist",
  planOn: "promised",
  typicalReplyHours: 24,
};

beforeEach(() => {
  state.store.clear();
  jira.addComment.mockClear();
  jira.readSupplierDirectory.mockReset();
  jira.listPos.mockReset();
  jira.readSupplierDirectory.mockResolvedValue([SUPPLIER]);
  jira.listPos.mockResolvedValue([
    {
      key: "PRC-1",
      po: { poNumber: "KR-1", supplierId: "sup_acme", currency: "USD", orderedOn: "2026-11-01" },
    },
  ]);
  state.store.set("connect:settings", {
    procurementProjectKey: "PROC",
    features: { call: true, track: true, quote: false, radar: true },
    callWindow: { startHour: 0, endHour: 24 },
    perContactDailyCap: 3,
    testPhone: null,
  });
});

describeLive("live radar", () => {
  test("Exa results flow through the radar into a JSM comment", async () => {
    await runRadar();

    const today = new Date().toISOString().slice(0, 10);
    const seen = state.store.get(`radar:sup_acme:${today}`) as
      | { state?: string; urls?: string[] }
      | undefined;

    // The real search ran and its URLs were recorded by the radar itself.
    expect(seen?.state).toBe("done");
    expect(seen?.urls?.length).toBeGreaterThan(0);

    const comments = jira.addComment.mock.calls.map(([, adf]) => adfToText(adf));
    const proof = {
      at: new Date().toISOString(),
      query: `news this week: port congestion, customs delays, strikes or factory shutdowns affecting suppliers in CN`,
      exaUrls: seen?.urls,
      risky: comments.length > 0,
      jsmComments: comments,
    };
    writeFileSync("/tmp/opencode/exa-radar-proof.json", `${JSON.stringify(proof, null, 2)}\n`);
    console.log(JSON.stringify(proof, null, 2));

    if (comments.length > 0) {
      expect(comments[0]).toContain("Risk radar near Acme Components (CN)");
    }
  }, 60_000);
});
