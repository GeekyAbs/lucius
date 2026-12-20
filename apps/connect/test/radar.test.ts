import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";

vi.mock("@forge/kvs", () => import("./fake-kvs.ts"));

const jira = vi.hoisted(() => ({
  readSupplierDirectory: vi.fn(),
  listPos: vi.fn(),
  addComment: vi.fn<(issueKey: string, adf: object) => Promise<void>>(async () => undefined),
}));
vi.mock("../src/jira/comment.ts", () => jira);
vi.mock("../src/jira/po.ts", () => jira);

const exa = vi.hoisted(() => ({ searchExa: vi.fn() }));
vi.mock("../src/providers/exa.ts", () => exa);

const llm = vi.hoisted(() => ({ chat: vi.fn() }));
vi.mock("@forge/llm", () => llm);

import { adfToText } from "@lucius/domain";
import { store } from "./fake-kvs.ts";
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

/** The model reporting one event with this quote from article 1. */
const alertQuoting = (quote: string) => ({
  choices: [
    {
      message: {
        tool_calls: [
          {
            function: {
              arguments: {
                alerts: [{ article: 1, event: "port congestion", place: "Yantian", quote }],
              },
            },
          },
        ],
      },
    },
  ],
});

const PO_2 = {
  key: "PRC-2",
  po: { poNumber: "KR-2", supplierId: "sup_acme", currency: "USD", orderedOn: "2026-11-01" },
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-21T12:00:00Z"));
  llm.chat.mockReset();
  llm.chat.mockResolvedValue(alertQuoting("port congestion and shipping delays"));
  store.clear();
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
  store.set("connect:settings", {
    procurementProjectKey: "PROC",
    features: { call: true, track: true, quote: false, radar: true },
    callWindow: { startHour: 0, endHour: 24 },
    perContactDailyCap: 3,
    testPhone: null,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("runRadar", () => {
  test("a risky result becomes one comment per affected PO", async () => {
    exa.searchExa.mockResolvedValue([risky]);

    await runRadar();

    expect(exa.searchExa).toHaveBeenCalledTimes(1);
    expect(jira.addComment).toHaveBeenCalledTimes(1);
    expect(adfToText(jira.addComment.mock.calls[0]?.[1])).toContain(
      'port congestion in Yantian: "port congestion and shipping delays" (https://example.com/congestion)',
    );
  });

  test("a quote that is not in the article raises nothing", async () => {
    exa.searchExa.mockResolvedValue([risky]);
    llm.chat.mockResolvedValue(alertQuoting("every port in China is closed"));

    await runRadar();

    expect(jira.addComment).not.toHaveBeenCalled();
  });

  test("the same article the next day is not read or sent again", async () => {
    exa.searchExa.mockResolvedValue([risky]);
    await runRadar();
    vi.setSystemTime(new Date("2026-12-22T12:00:00Z"));
    await runRadar();

    expect(exa.searchExa).toHaveBeenCalledTimes(2);
    expect(llm.chat).toHaveBeenCalledTimes(1);
    expect(jira.addComment).toHaveBeenCalledTimes(1);
  });

  test("a comment that fails halfway is retried without repeating the first", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    jira.listPos.mockResolvedValue([{ ...PO_2, key: "PRC-1" }, PO_2]);
    exa.searchExa.mockResolvedValue([risky]);
    jira.addComment
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("comment: 503"));

    await runRadar();
    await runRadar();

    expect(jira.addComment.mock.calls.map(([key]) => key)).toEqual(["PRC-1", "PRC-2", "PRC-2"]);
  });

  test("the same supplier is not searched twice in a day", async () => {
    const today = new Date().toISOString().slice(0, 10);
    store.set(`radar:sup_acme:${today}`, { state: "done", urls: [] });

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
