import { describe, expect, test } from "vite-plus/test";
import type { JiraIssue } from "../src/agent/jira.ts";
import {
  atRiskLinesJql,
  blockedIssueKeys,
  blockingIssueKeys,
  daysBetween,
  escapeJql,
  isoDate,
  issuesByKeysJql,
  lineKeysOf,
  quoteJql,
} from "../src/agent/links.ts";

const issue = (key: string, fields: Partial<JiraIssue["fields"]> = {}): JiraIssue => ({
  id: key,
  key,
  fields: { summary: key, ...fields },
});

describe("JQL building", () => {
  test("escapes quotes and backslashes", () => {
    expect(escapeJql('say "hi"')).toBe('say \\"hi\\"');
    expect(escapeJql("back\\slash")).toBe("back\\\\slash");
    expect(quoteJql('a "b"')).toBe('"a \\"b\\""');
  });

  test("at-risk query is bounded to open, late, tagged lines", () => {
    const jql = atRiskLinesJql();
    expect(jql).toContain('labels = "lucius-po-line"');
    expect(jql).toContain("statusCategory != Done");
    expect(jql).toContain("duedate <= now()");
    expect(jql).toContain("ORDER BY duedate ASC");
    expect(jql).not.toContain("project =");
  });

  test("at-risk query can be scoped to a project", () => {
    expect(atRiskLinesJql("PRC")).toContain('project = "PRC"');
  });

  test("a project key cannot break out of the JQL literal", () => {
    const jql = atRiskLinesJql('PRC" OR project = "K2');
    expect(jql).toContain('project = "PRC\\" OR project = \\"K2"');
  });

  test("batch query lists keys", () => {
    expect(issuesByKeysJql(["PRC-1", "PRC-2"])).toBe("key in (PRC-1, PRC-2)");
  });
});

describe("issue links", () => {
  const linked = issue("PRC-12", {
    issuelinks: [
      { id: "1", type: { name: "Blocks" }, outwardIssue: { key: "K2-7" } },
      { id: "2", type: { name: "Blocks" }, outwardIssue: { key: "K2-8" } },
      { id: "3", type: { name: "Blocks" }, outwardIssue: { key: "K2-7" } },
      { id: "4", type: { name: "Relates" }, outwardIssue: { key: "K2-9" } },
      { id: "5", type: { name: "Blocks" }, inwardIssue: { key: "PRC-2" } },
    ],
  });

  test("blocked issues are deduped outward blocks links only", () => {
    expect(blockedIssueKeys(linked)).toEqual(["K2-7", "K2-8"]);
  });

  test("blocking issues are the inward side", () => {
    expect(blockingIssueKeys(linked)).toEqual(["PRC-2"]);
  });

  test("an issue with no links blocks nothing", () => {
    expect(blockedIssueKeys(issue("PRC-1"))).toEqual([]);
    expect(blockingIssueKeys(issue("PRC-1"))).toEqual([]);
  });
});

describe("dates", () => {
  test("counts whole days forward", () => {
    expect(daysBetween("2026-12-18", "2026-12-20")).toBe(2);
    expect(daysBetween("2026-12-18T10:00:00Z", "2026-12-18T12:00:00Z")).toBe(1);
  });

  test("never goes negative", () => {
    expect(daysBetween("2026-12-20", "2026-12-18")).toBe(0);
  });

  test("same day is zero", () => {
    expect(daysBetween("2026-12-18", "2026-12-18")).toBe(0);
  });

  test("invalid input is zero, not NaN", () => {
    expect(daysBetween("not-a-date", "2026-12-18")).toBe(0);
  });

  test("isoDate keeps the date part", () => {
    expect(isoDate(new Date("2026-12-18T23:59:59Z"))).toBe("2026-12-18");
  });
});

describe("lineKeysOf", () => {
  test("child work items when the PO has them", () => {
    expect(
      lineKeysOf(issue("PRC-1", { subtasks: [{ key: "PRC-12" }, { key: "PRC-13" }] })),
    ).toEqual(["PRC-12", "PRC-13"]);
  });

  test("parent when called on a line", () => {
    expect(lineKeysOf(issue("PRC-12", { parent: { key: "PRC-1" } }))).toEqual(["PRC-12"]);
  });

  test("only open child work items", () => {
    expect(
      lineKeysOf(
        issue("PRC-1", {
          subtasks: [
            { key: "PRC-12", fields: { status: { statusCategory: { key: "new" } } } },
            { key: "PRC-13", fields: { status: { statusCategory: { key: "done" } } } },
          ],
        }),
      ),
    ).toEqual(["PRC-12"]);
  });

  test("falls back to itself when every child is done", () => {
    expect(
      lineKeysOf(
        issue("PRC-1", {
          subtasks: [{ key: "PRC-12", fields: { status: { statusCategory: { key: "done" } } } }],
        }),
      ),
    ).toEqual(["PRC-1"]);
  });

  test("itself when there is nothing above or below", () => {
    expect(lineKeysOf(issue("PRC-1"))).toEqual(["PRC-1"]);
  });

  test("drops keys that are not Jira keys", () => {
    expect(lineKeysOf(issue("PRC-1", { subtasks: [{ key: "nope" }, { key: "PRC-12" }] }))).toEqual([
      "PRC-12",
    ]);
  });
});
