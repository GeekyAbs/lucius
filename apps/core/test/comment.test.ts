import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

const { store, applyReply, readReply } = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  applyReply: vi.fn(),
  readReply: vi.fn(),
}));

vi.mock("@forge/kvs", () => ({
  kvs: {
    get: async (key: string) => store.get(key),
    set: async (key: string, value: unknown) => void store.set(key, value),
  },
}));
vi.mock("@forge/llm", () => ({ chat: vi.fn() }));
vi.mock("../src/plan/apply.ts", () => ({ applyReply }));
vi.mock("../src/plan/deps.ts", () => ({ forgePlanDeps: {} }));
vi.mock("../src/reader/extract.ts", async (original) => ({
  ...(await original<typeof import("../src/reader/extract.ts")>()),
  readReply,
}));
vi.mock("../src/jira/po.ts", () => ({
  loadPo: async () => ({ po: {}, lines: [] }),
  commentText: async () => "We ship on the 29th.",
  connectAccountId: async () => null,
}));

const { onComment } = await import("../src/triggers/comment.ts");

const event = {
  issue: { key: "PRC-1" },
  comment: { id: "10001", author: { accountId: "sup", accountType: "customer" } },
};
const checked = { result: { changes: [], unclear: [] }, dropped: [] };

beforeEach(() => {
  store.clear();
  applyReply.mockReset();
  readReply.mockReset().mockResolvedValue({ checked, model: "m" });
});

describe("onComment", () => {
  test("applies a reply once, even when the event comes again", async () => {
    await onComment(event);
    await onComment(event);
    expect(readReply).toHaveBeenCalledTimes(1);
    expect(applyReply).toHaveBeenCalledTimes(1);
    expect(applyReply.mock.calls[0]?.slice(2)).toEqual(["10001", checked]);
  });

  test("an LLM quota error skips the reply without marking it handled", async () => {
    readReply.mockRejectedValueOnce(Object.assign(new Error("quota"), { status: 429 }));
    await onComment(event);
    expect(applyReply).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });

  test("a Jira 429 while applying is not mistaken for the LLM quota", async () => {
    applyReply.mockRejectedValueOnce(Object.assign(new Error("Jira 429"), { status: 429 }));
    await expect(onComment(event)).rejects.toThrow("Jira 429");
    expect(store.size).toBe(0);
  });

  test("a reply the reader could not parse is marked handled and applies nothing", async () => {
    readReply.mockResolvedValueOnce({ checked: null, model: "m" });
    await onComment(event);
    expect(applyReply).not.toHaveBeenCalled();
    expect(store.size).toBe(1);
  });
});
