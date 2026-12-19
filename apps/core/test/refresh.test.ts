import { describe, expect, test, vi } from "vite-plus/test";
import { IsoDate, type LineSnapshot } from "@lucius/domain";
import { kestrelWorld } from "@lucius/domain/fixtures";
import { refreshLines } from "../src/plan/refresh.ts";
import { fakePlan } from "./fake-plan.ts";
import { line, po } from "./fake-watch.ts";

const today = IsoDate.parse("2026-12-19");
const past = kestrelWorld(today).history.filter((e) => e.supplierId === "sup_jadecrest");
const setup = (lines: LineSnapshot[], closed: Record<string, string> = {}) => {
  const { deps, writes } = fakePlan([], undefined, past);
  const closedOn = new Map(Object.entries(closed).map(([key, on]) => [key, IsoDate.parse(on)]));
  return { run: () => refreshLines(deps, { po, lines, closedOn }), deps, writes };
};

describe("refreshLines", () => {
  test("gives every open line a prediction and returns the updated lines", async () => {
    const { run, writes } = setup([line("PRC-1", "PRC-2", { promised: "2026-12-29" })]);
    expect((await run())[0]).toMatchObject({ key: "PRC-2", predicted: "2027-01-02" });
    expect(writes.lines).toHaveLength(1);
  });

  test("writes nothing when nothing changed", async () => {
    const same = line("PRC-1", "PRC-2", { promised: "2026-12-29", predicted: "2027-01-02" });
    const { run, writes } = setup([same]);
    await run();
    expect(writes.lines).toEqual([]);
    expect(writes.history).toBe(past);
  });

  test("a line closed in Jira is received, and the delivery joins the history", async () => {
    const { run, writes } = setup([line("PRC-1", "PRC-2", { promised: "2026-12-15" })], {
      "PRC-2": "2026-12-18",
    });
    expect((await run())[0]).toMatchObject({ status: "received", qtyConfirmed: null });
    expect(writes.lines).toMatchObject([{ key: "PRC-2", status: "received" }]);
    expect(writes.history.slice(past.length)).toMatchObject([
      { kind: "promise", promised: "2026-12-15" },
      { kind: "actual", received: "2026-12-18" },
    ]);
  });

  test.each(["updateHistory", "getHistory"] as const)(
    "with %s down the lines still come back, and nothing is saved until it works",
    async (broken) => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const open = line("PRC-1", "PRC-3", { promised: "2026-12-29", predicted: "2027-01-02" });
      const { run, deps, writes } = setup([line("PRC-1", "PRC-2"), open], {
        "PRC-2": "2026-12-18",
      });
      deps[broken] = async () => {
        throw new Error("storage down");
      };
      expect(await run()).toEqual([expect.objectContaining({ status: "received" }), open]);
      expect(writes.lines).toEqual([]);
      log.mockRestore();
    },
  );

  test("a received line is left alone", async () => {
    const { run, writes } = setup([line("PRC-1", "PRC-2", { status: "received" })], {
      "PRC-2": "2026-12-18",
    });
    await run();
    expect(writes.lines).toEqual([]);
  });
});
