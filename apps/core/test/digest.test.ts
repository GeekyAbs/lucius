import { describe, expect, test, vi } from "vite-plus/test";
import { BuildAsk, ChaseState, IsoDate, ReviewCard } from "@lucius/domain";
import { kestrelWorld } from "@lucius/domain/fixtures";
import { digest, whatNeedsMe, type DigestDeps, type Email } from "../src/chase/digest.ts";
import { fakeSurvey, line } from "./fake-watch.ts";

const card = ReviewCard.parse({
  id: "PRC-1:1:1",
  poKey: "PRC-1",
  commentId: "1",
  change: {
    lineKey: "PRC-91",
    kind: "substitution",
    value: { partNumber: "MC-410", description: "" },
    evidence: "we can send <b>MC-410</b> instead",
    confidence: 0.9,
  },
  reasons: ["substitutions need a buyer"],
  status: "open",
  createdAt: "2026-12-18T08:00:00Z",
});

function setup(...args: Parameters<typeof fakeSurvey>) {
  const { deps: survey, world } = fakeSurvey(...args);
  const sent: { issueKey: string; accountId: string; email: Email }[] = [];
  const deps: DigestDeps = {
    ...survey,
    notify: async (issueKey, accountId, email) => void sent.push({ issueKey, accountId, email }),
  };
  return { deps, world, sent };
}

describe("digest", () => {
  test("sends each buyer one email covering all their POs", async () => {
    const { deps, sent } = setup(
      {
        "PRC-1": [line("PRC-1", "PRC-91")],
        "PRC-2": [line("PRC-2", "PRC-92")],
        "PRC-3": [line("PRC-3", "PRC-93")],
      },
      { owners: { "PRC-3": "other" } },
    );
    expect(await digest(deps)).toEqual({ emailed: ["buyer", "other"], failed: [] });
    expect(sent.map(({ issueKey, accountId }) => [issueKey, accountId])).toEqual([
      ["PRC-1", "buyer"],
      ["PRC-3", "other"],
    ]);
    expect(sent[0]!.email.text).toContain("PRC-2");
    expect(sent[0]!.email.text).not.toContain("PRC-3");
  });

  test("says what was chased and which cards are open, with supplier text escaped", async () => {
    const { deps, world, sent } = setup(
      { "PRC-1": [line("PRC-1", "PRC-91")], "PRC-2": [line("PRC-2", "PRC-92")] },
      { cards: [card] },
    );
    world.states.set(
      "PRC-2",
      ChaseState.parse({ lastChasedAt: "2026-12-19T04:00:00Z", unanswered: 2, checkBack: {} }),
    );
    await digest(deps);
    const { text, html } = sent[0]!.email;
    expect(text).toContain("Chased in the last day\n- PRC-2 (PO-1042): chase 2, no reply yet");
    expect(text).toContain("Review cards waiting for you\n- PRC-1 (PO-1042): substitution");
    expect(html).toContain("&lt;b&gt;MC-410&lt;/b&gt;");
    expect(html).not.toContain("<b>MC-410");
  });

  test("lists due lines the buyer has to chase", async () => {
    const { deps, sent } = setup({ "PRC-1": [line("PRC-1", "PRC-91")] });
    await digest(deps);
    expect(sent[0]!.email.text).toContain(
      "Waiting for you to chase\n- PRC-1 (PO-1042): line 1 MC-400, promised 2026-12-10, past due",
    );
  });

  test("names suppliers who stopped answering", async () => {
    const { deps, world, sent } = setup(
      { "PRC-1": [line("PRC-1", "PRC-91")] },
      {
        supplier: kestrelWorld(IsoDate.parse("2026-12-19")).suppliers.find(
          ({ autonomy }) => autonomy === "lead",
        )!,
      },
    );
    world.states.set(
      "PRC-1",
      ChaseState.parse({ lastChasedAt: "2026-12-10T04:00:00Z", unanswered: 3, checkBack: {} }),
    );
    await digest(deps);
    expect(sent[0]!.email.text).toContain(
      "Suppliers gone quiet\n- PRC-1 (PO-1042, Jadecrest Motion Co.): 3 chases",
    );
  });

  test("a PO that cannot be read does not cost the others their email", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps, sent } = setup({
      "PRC-1": [line("PRC-1", "PRC-91")],
      "PRC-2": [line("PRC-2", "PRC-92")],
    });
    const broken: DigestDeps = {
      ...deps,
      loadPo: async (key) => {
        if (key === "PRC-1") throw new Error("Jira 500");
        return deps.loadPo(key);
      },
    };
    expect(await digest(broken)).toEqual({ emailed: ["buyer"], failed: ["PRC-1"] });
    expect(sent[0]!.email.text).toContain("PRC-2");
    log.mockRestore();
  });

  test("a claim that fails for one buyer does not stop the next", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps } = setup(
      { "PRC-1": [line("PRC-1", "PRC-91")], "PRC-2": [line("PRC-2", "PRC-92")] },
      { owners: { "PRC-2": "other" } },
    );
    vi.spyOn(deps.chase, "claim").mockRejectedValueOnce(new Error("storage down"));
    expect(await digest(deps)).toEqual({ emailed: ["other"], failed: ["buyer"] });
    log.mockRestore();
  });

  test("lists only the lines whose playbook waits for a buyer", async () => {
    const supplier = kestrelWorld(IsoDate.parse("2026-12-19")).suppliers.find(
      ({ autonomy }) => autonomy === "lead",
    )!;
    const { deps, sent } = setup(
      {
        "PRC-1": [
          line("PRC-1", "PRC-91", { status: "confirmed", promised: "2026-12-22" }),
          line("PRC-1", "PRC-92", { status: "confirmed", promised: "2026-12-10" }),
        ],
      },
      { supplier: { ...supplier, playbooks: { check_date: "assist" } } },
    );
    await digest(deps);
    expect(sent[0]!.email.text).toContain("Waiting for you to chase");
    expect(sent[0]!.email.text).toContain("promised 2026-12-22, due soon");
    expect(sent[0]!.email.text).not.toContain("2026-12-10");
  });

  test("says what each drafted request asks, and drops it once the part arrived", async () => {
    const ask = (poKey: string, lineKey: string, playbook: string, askFor: string) =>
      BuildAsk.parse({
        poKey,
        lineKey,
        playbook,
        askFor,
        because: { key: "K2-3", from: "2026-12-31", to: "2026-12-27" },
        status: "open",
        createdAt: "2026-12-19T09:00:00Z",
      });
    const { deps, world, sent } = setup({
      "PRC-1": [
        line("PRC-1", "PRC-91", { status: "confirmed", promised: "2026-12-29" }),
        line("PRC-1", "PRC-92", { status: "confirmed", promised: "2026-12-29" }),
        line("PRC-1", "PRC-93", { status: "received" }),
        line("PRC-1", "PRC-94", { status: "confirmed", promised: "2026-12-29" }),
      ],
    });
    world.asks.set("PRC-91", ask("PRC-1", "PRC-91", "expedite", "2026-12-27"));
    world.asks.set("PRC-92", ask("PRC-1", "PRC-92", "push_out", "2027-01-05"));
    world.asks.set("PRC-93", ask("PRC-1", "PRC-93", "expedite", "2026-12-28"));
    const sentAsk = ask("PRC-1", "PRC-94", "expedite", "2026-12-28");
    world.asks.set("PRC-94", { ...sentAsk, status: "sent" });
    await digest(deps);
    const { text } = sent[0]!.email;
    expect(text).toContain("The build moved: send these requests?");
    expect(text).toContain("PRC-91, ship by 2026-12-27 instead, because K2-3 moved to 2026-12-27");
    expect(text).toContain("PRC-92, may ship as late as 2027-01-05, because K2-3 moved");
    expect(text).not.toContain("PRC-93");
    expect(text).not.toContain("PRC-94");
  });

  test("sends nothing when there is nothing to say", async () => {
    const quiet = line("PRC-1", "PRC-91", { status: "confirmed", promised: "2026-12-29" });
    const { deps, sent } = setup({ "PRC-1": [quiet] });
    await digest(deps);
    expect(sent).toEqual([]);
  });

  test("a second run on the same day sends nothing, a failed email can be retried", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps, sent } = setup({ "PRC-1": [line("PRC-1", "PRC-91")] });
    const broken: DigestDeps = {
      ...deps,
      notify: async () => {
        throw new Error("Jira 403");
      },
    };
    expect(await digest(broken)).toEqual({ emailed: [], failed: ["buyer"] });
    await digest(deps);
    await digest(deps);
    expect(sent).toHaveLength(1);
    log.mockRestore();
  });
});

describe("whatNeedsMe", () => {
  const all = async (keys: string[]) => new Set(keys);

  test("gives one buyer the same sections as the email, for their own orders", async () => {
    const { deps, sent } = setup(
      { "PRC-1": [line("PRC-1", "PRC-91")], "PRC-3": [line("PRC-3", "PRC-93")] },
      { cards: [card], owners: { "PRC-3": "other" } },
    );
    const { orders, sections } = await whatNeedsMe(deps, "buyer", all);
    expect(orders).toBe(1);
    expect(sections.map(({ title }) => title)).toContain("Review cards waiting for you");
    expect(JSON.stringify(sections)).not.toContain("PRC-3");
    expect(sent).toEqual([]);
  });

  test("an order that cannot be read does not hide the others", async () => {
    const { deps } = setup({
      "PRC-1": [line("PRC-1", "PRC-91")],
      "PRC-2": [line("PRC-2", "PRC-92")],
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      ...deps,
      loadPo: async (key: string) => {
        if (key === "PRC-1") throw new Error("Jira 500");
        return deps.loadPo(key);
      },
    };
    const { orders, sections } = await whatNeedsMe(broken, "buyer", all);
    expect(orders).toBe(1);
    expect(JSON.stringify(sections)).toContain("PRC-2");
    log.mockRestore();
  });

  test("a buyer with no orders gets no sections", async () => {
    const { deps } = setup({ "PRC-1": [line("PRC-1", "PRC-91")] });
    expect(await whatNeedsMe(deps, "nobody", all)).toEqual({ orders: 0, sections: [] });
  });
});
