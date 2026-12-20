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
  readSupplierDirectory: vi.fn(),
  listPos: vi.fn(),
  addComment: vi.fn<(issueKey: string, adf: object) => Promise<void>>(async () => undefined),
}));
vi.mock("../src/jira.ts", () => jira);

const exa = vi.hoisted(() => ({ searchExa: vi.fn() }));
vi.mock("../src/providers/exa.ts", () => exa);

import { adfToText } from "@lucius/domain";
import { runRadar } from "../src/radar/run.ts";

const SUPPLIER = {
  id: "sup_acme",
  name: "Acme Components",
  country: "CN",
  timezone: "Asia/Shanghai",
  language: "zh-CN",
  contacts: [{ name: "Sam", email: "sam@acme-components.example", phone: null, role: "sales" }],
  toneNotes: "",
  autonomy: "assist",
  planOn: "promised",
  typicalReplyHours: 24,
};

const risky = {
  title: "Port congestion worsens before the holiday rush",
  url: "https://example.com/congestion",
  text: "Carriers warn of port congestion and shipping delays.",
  highlights: [],
};

beforeEach(() => {
  state.store.clear();
  jira.addComment.mockClear();
  jira.readSupplierDirectory.mockReset();
  jira.listPos.mockReset();
  exa.searchExa.mockReset();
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

describe("runRadar", () => {
  test("a risky result becomes one comment per affected PO", async () => {
    exa.searchExa.mockResolvedValue([risky]);

    await runRadar();

    expect(exa.searchExa).toHaveBeenCalledTimes(1);
    expect(jira.addComment).toHaveBeenCalledTimes(1);
    expect(adfToText(jira.addComment.mock.calls[0]?.[1])).toContain(
      "Risk radar near Acme Components (CN)",
    );
  });

  test("the same supplier is not searched twice in a day", async () => {
    const today = new Date().toISOString().slice(0, 10);
    state.store.set(`radar:sup_acme:${today}`, { state: "done", urls: [] });

    await runRadar();

    expect(exa.searchExa).not.toHaveBeenCalled();
  });

  test("a failed search is released so the next run retries", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    exa.searchExa.mockRejectedValueOnce(new Error("exa is down"));

    await runRadar();
    expect(jira.addComment).not.toHaveBeenCalled();

    exa.searchExa.mockResolvedValueOnce([risky]);
    await runRadar();
    expect(exa.searchExa).toHaveBeenCalledTimes(2);
    expect(jira.addComment).toHaveBeenCalledTimes(1);
  });
});
