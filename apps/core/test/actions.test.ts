import { describe, expect, test, vi } from "vite-plus/test";
import { createExpediterActions } from "../src/agent/actions.ts";
import type { ExpediterDeps } from "../src/agent/deps.ts";
import type { JiraIssue, JiraIssueFields, JiraIssueLink, SearchResult } from "../src/agent/jira.ts";
import {
  EVIDENCE_PROPERTY,
  PREDICTED_DATE_PROPERTY,
  REVIEW_STATUS_PROPERTY,
  SUPPLIER_HISTORY_PROPERTY,
  SUPPLIER_LOCATION_PROPERTY,
} from "../src/agent/links.ts";
import { parseLuciusBlock } from "../src/agent/protocol.ts";

const NOW = "2026-12-18T09:00:00.000Z";

const issue = (key: string, fields: Partial<JiraIssueFields> = {}): JiraIssue => ({
  id: key,
  key,
  fields: { summary: key, ...fields },
});

const blocks = (key: string): JiraIssueLink => ({
  id: `link-${key}`,
  type: { name: "Blocks" },
  outwardIssue: { key },
});

interface Comment {
  key: string;
  body: string;
  isPublic: boolean;
}

function makeWorld(issues: JiraIssue[], properties: Record<string, unknown> = {}) {
  const byKey = new Map(issues.map((entry) => [entry.key, entry]));
  const props = new Map(Object.entries(properties));
  const comments: Comment[] = [];
  const searches: string[] = [];
  let commentId = 0;

  const searchIssues = async (jql: string): Promise<SearchResult> => {
    searches.push(jql);

    const batch = /^key in \((.*)\)$/.exec(jql);
    if (batch?.[1]) {
      const keys = batch[1].split(",").map((key) => key.trim());
      return {
        issues: keys
          .map((key) => byKey.get(key))
          .filter((entry): entry is JiraIssue => entry !== undefined),
        isLast: true,
      };
    }

    if (jql.includes('labels = "lucius-po-line"')) {
      const project = /project = "([^"]+)"/.exec(jql)?.[1];
      return {
        issues: [...byKey.values()].filter(
          (entry) =>
            entry.fields.labels?.includes("lucius-po-line") &&
            (!project || entry.fields.project?.key === project),
        ),
        isLast: true,
      };
    }

    return { issues: [], isLast: true };
  };

  const requireIssue = (key: string): JiraIssue => {
    const found = byKey.get(key);
    if (!found) throw new Error(`Jira 404 on ${key}`);
    return found;
  };

  const deps: ExpediterDeps = {
    searchIssues,
    getIssue: async (key) => requireIssue(key),
    addComment: async (key, body, isPublic = false) => {
      requireIssue(key);
      comments.push({ key, body, isPublic });
      commentId += 1;
      return { id: `comment-${commentId}` };
    },
    getIssueProperty: async (key, propertyKey) => {
      requireIssue(key);
      return props.get(`${key}::${propertyKey}`);
    },
    setIssueProperty: async (key, propertyKey, value) => {
      requireIssue(key);
      props.set(`${key}::${propertyKey}`, value);
    },
    now: () => new Date(NOW),
  };

  return { deps, comments, props, searches, byKey };
}

describe("listAtRiskBuilds", () => {
  const line = issue("PRC-12", {
    summary: "motor controllers",
    labels: ["lucius-po-line"],
    duedate: "2026-12-10",
    parent: { key: "PRC-1" },
    reporter: { displayName: "Motor Co" },
    issuelinks: [blocks("K2-7")],
  });
  const build = issue("K2-7", { summary: "Motor bring-up", duedate: "2026-12-15" });

  test("walks a late line to the build it blocks", async () => {
    const world = makeWorld([line, build], {
      [`PRC-12::${PREDICTED_DATE_PROPERTY}`]: "2026-12-20",
    });
    const actions = createExpediterActions(world.deps);

    const result = await actions.listAtRiskBuilds({});

    expect(result).toEqual({
      ok: true,
      data: [
        {
          key: "K2-7",
          summary: "Motor bring-up",
          dueDate: "2026-12-15",
          daysLate: 5,
          blockedBy: [
            {
              poKey: "PRC-1",
              lineKey: "PRC-12",
              part: "motor controllers",
              supplier: { name: "Motor Co" },
              promisedDate: "2026-12-10",
              predictedDate: "2026-12-20",
            },
          ],
        },
      ],
    });
  });

  test("a build waits for its latest blocking line", async () => {
    const second = issue("PRC-13", {
      labels: ["lucius-po-line"],
      duedate: "2026-12-11",
      parent: { key: "PRC-1" },
      issuelinks: [blocks("K2-7")],
    });
    const world = makeWorld([line, second, build], {
      [`PRC-12::${PREDICTED_DATE_PROPERTY}`]: "2026-12-19",
      [`PRC-13::${PREDICTED_DATE_PROPERTY}`]: "2026-12-22",
    });
    const actions = createExpediterActions(world.deps);

    const result = await actions.listAtRiskBuilds({});

    expect(result.ok && result.data[0]?.daysLate).toBe(7);
    expect(result.ok && result.data[0]?.blockedBy).toHaveLength(2);
  });

  test("falls back to the promise when the predicted date is not a date", async () => {
    const world = makeWorld([line, build], { [`PRC-12::${PREDICTED_DATE_PROPERTY}`]: 42 });
    const actions = createExpediterActions(world.deps);

    const result = await actions.listAtRiskBuilds({});

    expect(result.ok && result.data[0]?.daysLate).toBe(0);
    expect(result.ok && result.data[0]?.blockedBy[0]?.predictedDate).toBe("2026-12-10");
  });

  test("skips lines with no promised date and builds that no longer exist", async () => {
    const undated = issue("PRC-14", { labels: ["lucius-po-line"], parent: { key: "PRC-1" } });
    const orphan = issue("PRC-15", {
      labels: ["lucius-po-line"],
      duedate: "2026-12-01",
      issuelinks: [blocks("K2-404")],
    });
    const world = makeWorld([undated, orphan, build]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.listAtRiskBuilds({});

    expect(result).toEqual({ ok: true, data: [] });
  });

  test("most days late first", async () => {
    const otherLine = issue("PRC-16", {
      labels: ["lucius-po-line"],
      duedate: "2026-12-01",
      issuelinks: [blocks("K2-8")],
    });
    const otherBuild = issue("K2-8", { duedate: "2026-12-02" });
    const world = makeWorld([line, build, otherLine, otherBuild], {
      [`PRC-12::${PREDICTED_DATE_PROPERTY}`]: "2026-12-16",
      [`PRC-16::${PREDICTED_DATE_PROPERTY}`]: "2026-12-18",
    });
    const actions = createExpediterActions(world.deps);

    const result = await actions.listAtRiskBuilds({});

    expect(result.ok && result.data.map((entry) => entry.key)).toEqual(["K2-8", "K2-7"]);
  });

  test("scopes the search to a project, normalising the key", async () => {
    const world = makeWorld([]);
    const actions = createExpediterActions(world.deps);

    await actions.listAtRiskBuilds({ projectKey: "prc" });

    expect(world.searches[0]).toContain('project = "PRC"');
  });

  test("rejects a project key that is not one", async () => {
    const world = makeWorld([]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.listAtRiskBuilds({ projectKey: 'PRC" OR 1=1' });

    expect(result.ok).toBe(false);
    expect(world.searches).toEqual([]);
  });
});

describe("explainSlip", () => {
  const po = issue("PRC-1", { subtasks: [{ key: "PRC-12" }] });
  const line = issue("PRC-12", {
    duedate: "2026-12-10",
    parent: { key: "PRC-1" },
    issuelinks: [blocks("K2-7")],
  });
  const build = issue("K2-7", {
    issuetype: { name: "Build task" },
    issuelinks: [
      { id: "link-PRC-12", type: { name: "Blocks" }, inwardIssue: { key: "PRC-12" } },
      blocks("K2-M1"),
    ],
  });
  const milestone = issue("K2-M1", { issuetype: { name: "Milestone" } });

  test("walks the chain from PO to milestone with the quote", async () => {
    const world = makeWorld([po, line, build, milestone], {
      [`PRC-12::${PREDICTED_DATE_PROPERTY}`]: "2026-12-18",
      [`PRC-12::${EVIDENCE_PROPERTY}`]: "held at customs until the 18th",
    });
    const actions = createExpediterActions(world.deps);

    const result = await actions.explainSlip({ issueKey: "PRC-1" });

    expect(result).toEqual({
      ok: true,
      data: {
        lines: [
          {
            poKey: "PRC-1",
            lineKey: "PRC-12",
            promisedDate: "2026-12-10",
            predictedDate: "2026-12-18",
            daysLost: 8,
            chain: [
              { key: "PRC-12", kind: "line", daysLost: 8 },
              { key: "K2-7", kind: "build-task", daysLost: 8 },
              { key: "K2-M1", kind: "milestone", daysLost: 8 },
            ],
            evidence: "held at customs until the 18th",
          },
        ],
      },
    });
  });

  test("uses the issue in context when no key is passed", async () => {
    const world = makeWorld([po, line, build, milestone]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.explainSlip({ context: { jira: { issueKey: "PRC-1" } } });

    expect(result.ok && result.data.lines[0]?.lineKey).toBe("PRC-12");
  });

  test("starts from a build task by looking at what blocks it", async () => {
    const world = makeWorld([po, line, build, milestone]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.explainSlip({ issueKey: "K2-7" });

    expect(result.ok && result.data.lines.map((entry) => entry.lineKey)).toEqual(["PRC-12"]);
  });

  test("a cycle does not repeat hops", async () => {
    const loopingBuild = issue("K2-7", { issuelinks: [blocks("PRC-12")] });
    const world = makeWorld([po, line, loopingBuild]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.explainSlip({ issueKey: "PRC-1" });

    expect(result.ok && result.data.lines[0]?.chain.map((hop) => hop.key)).toEqual([
      "PRC-12",
      "K2-7",
    ]);
  });

  test("skips lines with no dates", async () => {
    const undated = issue("PRC-13", { parent: { key: "PRC-1" } });
    const world = makeWorld([issue("PRC-1", { subtasks: [{ key: "PRC-13" }] }), undated]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.explainSlip({ issueKey: "PRC-1" });

    expect(result).toEqual({ ok: true, data: { lines: [] } });
  });

  test("rejects a key that is not one", async () => {
    const world = makeWorld([]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.explainSlip({ issueKey: "../../etc/passwd" });

    expect(result.ok).toBe(false);
  });
});

describe("chasePo", () => {
  const po = issue("PRC-1", {
    subtasks: [{ key: "PRC-12" }, { key: "PRC-13" }],
    reporter: { displayName: "Motor Co" },
  });

  test("posts one public comment naming every open line", async () => {
    const world = makeWorld([po]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.chasePo({ poKey: "PRC-1", reason: "no reply" });

    expect(result).toEqual({
      ok: true,
      data: { poKey: "PRC-1", lineKeys: ["PRC-12", "PRC-13"], commentId: "comment-1" },
    });
    expect(world.comments).toHaveLength(1);
    expect(world.comments[0]?.isPublic).toBe(true);
    expect(parseLuciusBlock(world.comments[0]?.body ?? "")).toMatchObject({
      marker: "lucius:chase",
      poKey: "PRC-1",
      lineKeys: ["PRC-12", "PRC-13"],
      reason: "no reply",
      requestedAt: NOW,
    });
  });

  test("can chase only the lines asked for", async () => {
    const world = makeWorld([po]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.chasePo({ poKey: "PRC-1", lineKeys: ["prc-13"] });

    expect(result.ok && result.data.lineKeys).toEqual(["PRC-13"]);
  });

  test("accepts a comma-separated line list from the agent", async () => {
    const world = makeWorld([po]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.chasePo({ poKey: "PRC-1", lineKeys: "PRC-12, prc-13" });

    expect(result.ok && result.data.lineKeys).toEqual(["PRC-12", "PRC-13"]);
  });

  test("refuses lines that are not on the PO", async () => {
    const world = makeWorld([po]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.chasePo({ poKey: "PRC-1", lineKeys: ["PRC-99"] });

    expect(result.ok).toBe(false);
    expect(world.comments).toEqual([]);
  });

  test("refuses to comment on a line as if it were a PO", async () => {
    const world = makeWorld([po, issue("PRC-12", { issuetype: { subtask: true } })]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.chasePo({ poKey: "PRC-12" });

    expect(result.ok).toBe(false);
    expect(world.comments).toEqual([]);
  });

  test("caps the reason the supplier sees", async () => {
    const world = makeWorld([po]);
    const actions = createExpediterActions(world.deps);

    await actions.chasePo({ poKey: "PRC-1", reason: "x".repeat(500) });

    const block = parseLuciusBlock(world.comments[0]?.body ?? "");
    expect(String(block?.["reason"])).toHaveLength(200);
  });

  test("rejects an injected key", async () => {
    const world = makeWorld([po]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.chasePo({ poKey: "PRC-1 OR 1=1" });

    expect(result.ok).toBe(false);
    expect(world.comments).toEqual([]);
  });
});

describe("confirmReviewCard", () => {
  const line = issue("PRC-12");

  test("records an internal decision comment and a status property", async () => {
    const world = makeWorld([line]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.confirmReviewCard({
      lineKey: "PRC-12",
      decision: "correct",
      note: "ship date is 30 Dec",
    });

    expect(result).toEqual({
      ok: true,
      data: { lineKey: "PRC-12", decision: "correct", commentId: "comment-1" },
    });
    expect(world.comments[0]?.isPublic).toBe(false);
    expect(parseLuciusBlock(world.comments[0]?.body ?? "")).toMatchObject({
      marker: "lucius:review",
      decision: "correct",
      note: "ship date is 30 Dec",
    });
    expect(world.props.get(`PRC-12::${REVIEW_STATUS_PROPERTY}`)).toEqual({
      lineKey: "PRC-12",
      decision: "correct",
      note: "ship date is 30 Dec",
      decidedAt: NOW,
    });
  });

  test("rejects a decision that is not one of the three", async () => {
    const world = makeWorld([line]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.confirmReviewCard({ lineKey: "PRC-12", decision: "approve" });

    expect(result.ok).toBe(false);
    expect(world.comments).toEqual([]);
  });

  test("requires a decision", async () => {
    const world = makeWorld([line]);
    const actions = createExpediterActions(world.deps);

    expect((await actions.confirmReviewCard({ lineKey: "PRC-12" })).ok).toBe(false);
  });

  test("requires a line key", async () => {
    const world = makeWorld([line]);
    const actions = createExpediterActions(world.deps);

    expect((await actions.confirmReviewCard({ decision: "confirm" })).ok).toBe(false);
  });
});

describe("supplierProfile", () => {
  const po = issue("PRC-1", {
    reporter: { displayName: "Sensor GmbH" },
    subtasks: [
      { key: "PRC-12", fields: { summary: "lidar", status: { statusCategory: { key: "new" } } } },
      { key: "PRC-13", fields: { summary: "IMU", status: { statusCategory: { key: "done" } } } },
    ],
  });

  test("summarises the supplier behind a PO", async () => {
    const world = makeWorld([po], {
      [`PRC-1::${SUPPLIER_HISTORY_PROPERTY}`]: { onTime: 4, late: 2, averageDaysLate: 3.5 },
      [`PRC-1::${SUPPLIER_LOCATION_PROPERTY}`]: "Germany",
    });
    const actions = createExpediterActions(world.deps);

    const result = await actions.supplierProfile({ poKey: "PRC-1" });

    expect(result).toEqual({
      ok: true,
      data: {
        name: "Sensor GmbH",
        location: "Germany",
        parts: ["lidar", "IMU"],
        history: { onTime: 4, late: 2, averageDaysLate: 3.5 },
        openLines: 1,
      },
    });
  });

  test("defaults a missing or malformed history", async () => {
    const world = makeWorld([po], { [`PRC-1::${SUPPLIER_HISTORY_PROPERTY}`]: "not a record" });
    const actions = createExpediterActions(world.deps);

    const result = await actions.supplierProfile({ poKey: "PRC-1" });

    expect(result.ok && result.data.history).toEqual({ onTime: 0, late: 0, averageDaysLate: 0 });
    expect(result.ok && "location" in result.data).toBe(false);
  });
});

describe("failure handling", () => {
  test("a Jira failure becomes a readable error, not a thrown one", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const world = makeWorld([]);
    const actions = createExpediterActions(world.deps);

    const result = await actions.chasePo({ poKey: "PRC-404" });

    expect(result).toEqual({
      ok: false,
      error: "Lucius could not complete that request. Check the key and try again.",
    });
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});
