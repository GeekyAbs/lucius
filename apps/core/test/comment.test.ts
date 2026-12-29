import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

const { store, applyReply, readReply, trackReply, jira } = vi.hoisted(() => ({
  trackReply: vi.fn(),
  jira: { text: "", lines: [] as unknown[], connect: null as string | null },
  store: new Map<string, unknown>(),
  applyReply: vi.fn(),
  readReply: vi.fn(),
}));

vi.mock("@forge/kvs", () => ({
  kvs: {
    get: async (key: string) => store.get(key),
    set: async (key: string, value: unknown, options?: { keyPolicy?: string }) => {
      if (options?.keyPolicy === "FAIL_IF_EXISTS" && store.has(key)) throw new Error("exists");
      store.set(key, value);
    },
    delete: async (key: string) => void store.delete(key),
  },
}));
vi.mock("@forge/llm", () => ({ chat: vi.fn() }));
vi.mock("../src/plan/apply.ts", () => ({ applyReply }));
vi.mock("../src/plan/deps.ts", () => ({ forgePlanDeps: {} }));
vi.mock("../src/connect/deps.ts", () => ({ forgeConnectDeps: {} }));
vi.mock("../src/connect/request.ts", () => ({ trackReply }));
vi.mock("../src/reader/extract.ts", async (original) => ({
  ...(await original<typeof import("../src/reader/extract.ts")>()),
  readReply,
}));
vi.mock("../src/jira/po.ts", () => ({
  loadPo: async () => ({ po: {}, lines: jira.lines }),
  commentText: async () => jira.text,
  connectMarker: async () => jira.connect && { accountId: jira.connect },
}));

const { onComment } = await import("../src/triggers/comment.ts");

const event = {
  issue: { key: "PRC-1" },
  comment: { id: "10001", author: { accountId: "sup", accountType: "customer" } },
};
const checked = { result: { changes: [], unclear: [] }, dropped: [] };

beforeEach(() => {
  store.clear();
  Object.assign(jira, { text: "We ship on the 29th.", lines: [], connect: null });
  trackReply.mockReset().mockResolvedValue(undefined);
  applyReply.mockReset();
  readReply.mockReset().mockResolvedValue({ checked, model: "m" });
});

describe("onComment", () => {
  test("applies a reply once, even when the event comes again", async () => {
    await onComment(event);
    await onComment(event);
    expect(readReply).toHaveBeenCalledTimes(1);
    expect(applyReply).toHaveBeenCalledTimes(1);
    expect(applyReply.mock.calls[0]?.slice(2)).toEqual(["10001", checked, "reply"]);
  });

  test("applies a reply once when both events arrive together", async () => {
    await Promise.all([onComment(event), onComment(event)]);
    expect(applyReply).toHaveBeenCalledTimes(1);
  });

  test("a reply ends the silence and its check-back is remembered", async () => {
    store.set("chase:PRC-1", {
      lastChasedAt: "2026-12-18T10:00:00Z",
      unanswered: 3,
      checkBack: {},
    });
    const back = {
      lineKey: "PRC-2",
      kind: "check_back",
      value: "2026-12-24",
      evidence: "ask me Thursday",
    };
    const changes = [
      { ...back, confidence: 0.9 },
      { ...back, lineKey: "PRC-3", confidence: 0.4 },
    ];
    readReply.mockResolvedValueOnce({ checked: { result: { changes, unclear: [] }, dropped: [] } });
    await onComment(event);
    expect(store.get("chase:PRC-1")).toEqual({
      lastChasedAt: "2026-12-18T10:00:00Z",
      unanswered: 0,
      lastHeardAt: expect.any(String),
      checkBack: { "PRC-2": "2026-12-24" },
    });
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
    expect(store.has("reply-handled:10001")).toBe(false);
  });

  test("a reply the reader could not parse is marked handled and applies nothing", async () => {
    readReply.mockResolvedValueOnce({ checked: null, model: "m" });
    await onComment(event);
    expect(applyReply).not.toHaveBeenCalled();
    expect(store.has("reply-handled:10001")).toBe(true);
  });
});

/** Everything logged while `run` ran. */
const loggedBy = async (run: () => Promise<unknown>) => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    await run();
    return log.mock.calls.flat().join("\n");
  } finally {
    log.mockRestore();
  }
};

test("the log says how a reply was read, not what the supplier wrote", async () => {
  const said = {
    lineKey: "PRC-2",
    kind: "ship_date",
    value: "2026-12-29",
    evidence: "Mei will ship on the 29th",
    confidence: 0.9,
  };
  const wrong = { ...said, evidence: "call Jonas instead" };
  readReply.mockResolvedValue({
    checked: {
      result: { changes: [said], unclear: ["Ana is on leave"] },
      dropped: [{ change: wrong, reason: "evidence_not_in_source" }],
    },
    model: "m",
  });
  const lines = await loggedBy(() => onComment(event));
  expect(lines).toContain("evidence_not_in_source");
  expect(lines).toContain('"changes":["ship_date"]');
  expect(lines).not.toMatch(/Mei|Jonas|Ana|2026-12-29/);
});

describe("onComment, a reply with a tracking number", () => {
  const tracking = {
    lineKey: "PRC-2",
    kind: "tracking_number",
    value: { carrier: "UPS", number: "1Z999AA10123456784" },
    evidence: "1Z999AA10123456784",
    confidence: 0.9,
  };

  test("hands the trusted changes to Connect", async () => {
    const changes = [tracking, { ...tracking, confidence: 0.4 }];
    readReply.mockResolvedValueOnce({ checked: { result: { changes, unclear: [] }, dropped: [] } });
    await onComment(event);
    expect(trackReply.mock.calls[0]?.[1]).toMatchObject({
      poKey: "PRC-1",
      commentId: "10001",
      changes: [tracking],
    });
  });

  test("a failed request does not undo the reply", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    trackReply.mockRejectedValueOnce(new Error("Jira 500"));
    await onComment(event);
    expect(store.get("reply-handled:10001")).toEqual({ done: true });
    log.mockRestore();
  });
});

describe("onComment, a result from Connect", () => {
  const fromApp = {
    issue: { key: "PRC-1" },
    comment: { id: "20001", author: { accountId: "connect-app", accountType: "app" } },
  };
  const shipDate = {
    lineKey: "PRC-2",
    kind: "ship_date",
    value: "2099-01-05",
    evidence: "the fifth of January",
    confidence: 0.9,
  };
  const result = (source: string, changes: unknown[]) => {
    const block = { requestId: "req_1", source, changes, transcriptUrl: null };
    jira.text = `Called them.\n\`\`\`lucius\n${JSON.stringify(block)}\n\`\`\``;
  };
  const silence = { lastChasedAt: "2026-12-18T10:00:00Z", unanswered: 3, checkBack: {} };

  beforeEach(() => {
    jira.connect = "connect-app";
    jira.lines = [{ key: "PRC-2", qtyOrdered: 60, unitPrice: { currency: "USD" } }];
    store.set("chase:PRC-1", silence);
  });

  test("a call is applied once, like a reply, and ends the silence", async () => {
    result("call", [shipDate]);
    await onComment(fromApp);
    await onComment(fromApp);
    expect(applyReply).toHaveBeenCalledTimes(1);
    expect(applyReply.mock.calls[0]?.slice(2)).toEqual([
      "20001",
      { result: { changes: [shipDate], unclear: [] }, dropped: [] },
      "call",
    ]);
    expect(store.get("chase:PRC-1")).toMatchObject({ unanswered: 0 });
    expect(readReply).not.toHaveBeenCalled();
  });

  test("the log leaves out what was said on the call", async () => {
    result("call", [shipDate]);
    const lines = await loggedBy(() => onComment(fromApp));
    expect(lines).toContain("req_1");
    expect(lines).not.toMatch(/fifth of January|2099-01-05/);
  });

  test("changes that do not fit the order are left out", async () => {
    const past = { ...shipDate, value: "2020-01-05" };
    const otherLine = { ...shipDate, lineKey: "PRC-9" };
    const tooMany = { ...shipDate, kind: "quantity", value: 61 };
    result("call", [past, otherLine, tooMany]);
    await onComment(fromApp);
    expect(applyReply).not.toHaveBeenCalled();
  });

  test("a date said without naming a line keeps only the lines still open on the order", async () => {
    const open = { qtyOrdered: 60, unitPrice: { currency: "USD" }, status: "pending" };
    jira.lines = [
      { ...open, key: "PRC-2", status: "received" },
      { ...open, key: "PRC-3" },
      { ...open, key: "PRC-4" },
    ];
    result("call", [{ ...shipDate, orLines: ["PRC-3", "PRC-4", "PRC-9"] }]);
    await onComment(fromApp);
    expect(applyReply.mock.calls[0]?.[3]).toMatchObject({
      result: { changes: [{ ...shipDate, lineKey: "PRC-3", orLines: ["PRC-4"] }] },
    });
  });

  test("a call nobody answered leaves the silence as it was", async () => {
    result("call", []);
    await onComment(fromApp);
    expect(applyReply).not.toHaveBeenCalled();
    expect(store.get("chase:PRC-1")).toEqual(silence);
  });

  test("a quote is an offer from someone else and is never applied", async () => {
    for (const source of ["quote", "track", "radar"]) {
      result(source, [shipDate]);
      await onComment(fromApp);
    }
    expect(applyReply).not.toHaveBeenCalled();
  });

  test("a block from any other app is ignored", async () => {
    result("call", [shipDate]);
    jira.connect = "someone-else";
    await onComment(fromApp);
    expect(applyReply).not.toHaveBeenCalled();
  });

  test("a failed apply is given back, so the retry can do it", async () => {
    result("call", [shipDate]);
    applyReply.mockRejectedValueOnce(new Error("Jira 500"));
    await expect(onComment(fromApp)).rejects.toThrow("Jira 500");
    await onComment(fromApp);
    expect(applyReply).toHaveBeenCalledTimes(2);
  });
});
