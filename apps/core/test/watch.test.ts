import { describe, expect, test, vi } from "vite-plus/test";
import { ChaseState, ReviewCard, Supplier } from "@lucius/domain";
import { watch } from "../src/chase/watch.ts";
import { adfText } from "./fake-plan.ts";
import { fakeSurvey, line } from "./fake-watch.ts";

const supplier = (autonomy: string) =>
  Supplier.parse({
    id: "sup_jadecrest",
    name: "Jadecrest",
    country: "CN",
    timezone: "Asia/Shanghai",
    language: "en",
    contacts: [{ name: "Mei", email: "mei@example.com", phone: null, role: "Sales" }],
    toneNotes: "",
    autonomy,
    planOn: "promised",
    typicalReplyHours: 20,
  });
const lead = supplier("lead");

describe("watch", () => {
  test("chases a lead supplier's due lines, undated ones too, and leaves the others out", async () => {
    const { deps, world } = fakeSurvey(
      {
        "PRC-1": [
          line("PRC-1", "PRC-2", { promised: null }),
          line("PRC-1", "PRC-3", {
            status: "confirmed",
            promised: "2026-12-29",
            partNumber: "HB-7",
          }),
        ],
      },
      { supplier: lead },
    );
    expect(await watch(deps)).toEqual({ sent: ["PRC-1"], gaveUp: [], failed: [] });
    const text = adfText(world.comments[0]!.body);
    expect(text).toContain("Hello Mei,");
    expect(text).toContain("MC-400");
    expect(text).not.toContain("HB-7");
  });

  test("never writes to an assist or unknown supplier on its own", async () => {
    const pos = { "PRC-1": [line("PRC-1", "PRC-2")] };
    for (const options of [{ supplier: supplier("assist") }, {}]) {
      const { deps, world } = fakeSurvey(pos, options);
      expect((await watch(deps)).sent).toEqual([]);
      expect(world.comments).toEqual([]);
    }
  });

  test("holds back a line whose review card is still open", async () => {
    const card = ReviewCard.parse({
      id: "PRC-1:1:1",
      poKey: "PRC-1",
      commentId: "1",
      change: {
        lineKey: "PRC-2",
        kind: "price",
        value: { amountMinor: 1, currency: "USD" },
        evidence: "x",
        confidence: 0.9,
      },
      reasons: ["price changes need a buyer"],
      status: "open",
      createdAt: "2026-12-18T08:00:00Z",
    });
    const pos = { "PRC-1": [line("PRC-1", "PRC-2")] };
    const { deps } = fakeSurvey(pos, { supplier: lead, cards: [card] });
    expect((await watch(deps)).sent).toEqual([]);
  });

  test("tells the buyer once when three chases went unanswered", async () => {
    const { deps, world } = fakeSurvey({ "PRC-1": [line("PRC-1", "PRC-2")] }, { supplier: lead });
    world.states.set(
      "PRC-1",
      ChaseState.parse({ lastChasedAt: "2026-12-17T10:00:00Z", unanswered: 3, checkBack: {} }),
    );
    expect((await watch(deps)).gaveUp).toEqual(["PRC-1"]);
    expect((await watch(deps)).gaveUp).toEqual([]);
    expect(world.comments).toHaveLength(1);
    expect(world.comments[0]!.isPublic).toBe(false);
    expect(adfText(world.comments[0]!.body)).toContain(
      "@buyer Jadecrest has not answered 3 chases",
    );
  });

  describe("a supplier who stopped answering, with Connect installed", () => {
    const withPhone = {
      ...lead,
      contacts: [{ ...lead.contacts[0]!, phone: "+86-21-5555-0142" }],
    };
    const silent = (capabilities: string[]) => {
      const fake = fakeSurvey(
        { "PRC-1": [line("PRC-1", "PRC-2")] },
        { supplier: withPhone, capabilities },
      );
      fake.world.states.set(
        "PRC-1",
        ChaseState.parse({ lastChasedAt: "2026-12-17T10:00:00Z", unanswered: 3, checkBack: {} }),
      );
      return fake;
    };

    test("gets one call, and the buyer is told", async () => {
      const { deps, world, requests } = silent(["call"]);
      await watch(deps);
      await watch(deps);
      expect(requests).toHaveLength(1);
      expect(requests[0]!.request).toMatchObject({ kind: "call", lineKeys: ["PRC-2"] });
      expect(adfText(world.comments[0]!.body)).toContain("asked Lucius Connect to call them");
    });

    test("is not asked for a second call when the note to the buyer has to be retried", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const { deps, world, requests } = silent(["call"]);
      world.commentError = new Error("Jira 500");
      await watch(deps);
      world.commentError = null;
      await watch(deps);
      expect(new Set(requests.map(({ request }) => request.id)).size).toBe(1);
      log.mockRestore();
    });

    test("a request Jira refused is tried again on the next run, before the buyer is told", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const { deps, world, requests } = silent(["call"]);
      const { connect } = deps;
      deps.connect = {
        ...connect,
        save: async () => {
          throw new Error("Jira 500");
        },
      };
      expect((await watch(deps)).failed).toEqual(["PRC-1"]);
      expect(world.comments).toEqual([]);
      deps.connect = connect;
      expect((await watch(deps)).gaveUp).toEqual(["PRC-1"]);
      expect(requests).toHaveLength(1);
      expect(adfText(world.comments[0]!.body)).toContain("asked Lucius Connect to call them");
      log.mockRestore();
    });
  });

  test("one failing PO does not stop the rest", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps } = fakeSurvey(
      { "PRC-1": [line("PRC-1", "PRC-2")], "PRC-5": [line("PRC-5", "PRC-6")] },
      { supplier: lead },
    );
    const broken: typeof deps = {
      ...deps,
      loadPo: async (key) => {
        if (key === "PRC-1") throw new Error("Jira 500");
        return deps.loadPo(key);
      },
    };
    expect(await watch(broken)).toEqual({ sent: ["PRC-5"], gaveUp: [], failed: ["PRC-1"] });
    log.mockRestore();
  });
});
