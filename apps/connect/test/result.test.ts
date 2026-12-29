import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

vi.mock("@forge/kvs", () => import("./fake-kvs.ts"));

const queue = vi.hoisted(() => ({ push: vi.fn(async (_event: unknown) => ({ jobId: "job_1" })) }));
vi.mock("@forge/events", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@forge/events")>()),
  Queue: class {
    push = queue.push;
  },
}));

const jira = vi.hoisted(() => ({
  addComment: vi.fn<(issueKey: string, adf: object) => Promise<void>>(async () => undefined),
  textAdf: vi.fn(),
  loadPo: vi.fn(async () => ({
    po: { poNumber: "KR-1" },
    lines: [{ key: "PRC-12" }, { key: "PRC-13" }],
  })),
}));
vi.mock("../src/jira/comment.ts", () => jira);
vi.mock("../src/jira/po.ts", () => jira);

vi.mock("@forge/llm", () => ({ chat: vi.fn() }));
const reader = vi.hoisted(() => ({ readCall: vi.fn() }));
vi.mock("../src/calls/extract.ts", () => reader);

import { adfToText, parseLuciusBlock } from "@lucius/domain";
import { kvs, store } from "./fake-kvs.ts";
import { onCallResult, queueCallResult } from "../src/calls/result.ts";

const metadata = { poKey: "PRC-1", requestId: "req_01", lineKeys: ["PRC-12"], source: "call" };
const finished = (over: object = {}) => ({
  call_id: "call_1",
  metadata,
  transcript_object: [
    { role: "agent", content: "So that's 40 units on Dec 30?", words: [{ word: "So", start: 0 }] },
    { role: "user", content: "Maybe next week." },
    { role: "agent", content: "Which day?" },
    { role: "user", content: "Can't say." },
  ],
  call_analysis: { call_summary: "Supplier was vague." },
  ...over,
});
const deliver = (call: object = finished(), retryCount?: number) =>
  onCallResult({
    body: call,
    ...(retryCount === undefined ? {} : { retryContext: { retryCount } }),
  } as never);
const said = () => adfToText(jira.addComment.mock.calls.at(-1)?.[1]);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  store.clear();
  queue.push.mockClear();
  jira.addComment.mockClear();
  reader.readCall.mockReset();
  reader.readCall.mockResolvedValue({ result: { changes: [], unclear: [] }, dropped: [] });
});

describe("queueCallResult", () => {
  test("queues only what the reader needs, one event per call at a time", async () => {
    await queueCallResult(JSON.stringify({ event: "call_analyzed", call: finished() }));

    const event = queue.push.mock.calls[0]?.[0] as { body: object; concurrency: object };
    expect(event.concurrency).toEqual({ key: "call_1", limit: 1 });
    expect(JSON.stringify(event.body)).not.toContain("words");
    expect(event.body).toMatchObject({ call_id: "call_1", metadata });
  });

  test("a body that is not JSON fails without quoting it", async () => {
    await expect(queueCallResult("Mei said no")).rejects.toThrow(/^the event is not JSON$/);
  });

  test("ignores other events and calls without a request, like the admin's test call", async () => {
    await queueCallResult(JSON.stringify({ event: "call_ended", call: finished() }));
    await queueCallResult(
      JSON.stringify({ event: "call_analyzed", call: finished({ metadata: { test: "true" } }) }),
    );
    expect(queue.push).not.toHaveBeenCalled();
  });
});

describe("onCallResult", () => {
  test("only the supplier's turns count as evidence, and only the requested lines are read", async () => {
    await deliver();
    expect(reader.readCall).toHaveBeenCalledWith(
      expect.objectContaining({
        supplierSaid: "Maybe next week.\n---\nCan't say.",
        lines: [{ key: "PRC-12" }],
      }),
    );
  });

  test("puts the transcript on the order, since Retell does not keep it", async () => {
    await deliver();
    expect(said()).toContain("Assistant: Which day?\nSupplier: Can't say.");
    expect(parseLuciusBlock(said())?.transcriptUrl).toBeNull();
  });

  test("tells the buyer what stayed unclear and what was left out", async () => {
    reader.readCall.mockResolvedValue({
      result: { changes: [], unclear: [{ question: "Which day next week?", evidence: null }] },
      dropped: [
        { change: { kind: "ship_date" }, reason: "evidence_not_in_source" },
        { change: { kind: "ship_date" }, reason: "date_in_past" },
      ],
    });
    await deliver();

    expect(said()).toContain("Still unclear: Which day next week?");
    expect(said()).toContain("did not match the supplier's words or the PO: ship date.");
  });

  test("answers once, even when the event is delivered again", async () => {
    await deliver();
    await deliver();

    expect(jira.addComment).toHaveBeenCalledTimes(1);
    expect(parseLuciusBlock(said())).toMatchObject({ requestId: "req_01", source: "call" });
  });

  test("a storage error after the comment does not ask for a retry", async () => {
    const down = new Error("kvs is down");
    for (let i = 0; i < 3; i += 1) kvs.set.mockRejectedValueOnce(down);
    expect(await deliver()).toBeUndefined();
    expect(jira.addComment).toHaveBeenCalledTimes(1);
  });

  test("a failing model is retried, then the buyer is told", async () => {
    reader.readCall.mockRejectedValue(Object.assign(new Error("quota"), { status: 429 }));

    expect(await deliver()).toMatchObject({ retryOptions: { retryAfter: 900 } });
    expect(jira.addComment).not.toHaveBeenCalled();

    expect(await deliver(finished(), 6)).toBeUndefined();
    expect(said()).toContain("The reading service did not answer");
  });

  test("a call nobody answered is reported without the model", async () => {
    await deliver(finished({ transcript_object: [], disconnection_reason: "dial_no_answer" }));
    expect(reader.readCall).not.toHaveBeenCalled();
    expect(said()).toContain("The supplier said nothing (dial_no_answer).");
  });
});
