import { describe, expect, test } from "vite-plus/test";
import type { JiraIssue } from "../src/jira/client.ts";
import {
  affectedKind,
  blockedIssueKeys,
  blockingIssueKeys,
  issuesByKeysJql,
  openLinesJql,
} from "../src/jira/links.ts";

const issue = (key: string, fields: Partial<JiraIssue["fields"]> = {}): JiraIssue => ({
  id: `id-${key}`,
  key,
  fields: { summary: key, ...fields },
});

describe("JQL building", () => {
  test("open lines are dated and not received, optionally scoped to a project", () => {
    const open = 'luciusLineStatus != "received" AND duedate is not EMPTY ORDER BY duedate ASC';
    expect(openLinesJql()).toBe(open);
    expect(openLinesJql("PRC")).toBe(`project = "PRC" AND ${open}`);
  });

  test("batch query lists keys", () => {
    expect(issuesByKeysJql(["PRC-1", "K2-7"])).toBe("key in (PRC-1, K2-7)");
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

describe("affectedKind", () => {
  test.each([
    ["Build task", "task"],
    ["Test slot", "test"],
    ["Milestone", "milestone"],
    ["Release", "release"],
    ["Version", "release"],
  ] as const)("%s maps to %s", (name, kind) => {
    expect(affectedKind(issue("K2-1", { issuetype: { name } }))).toBe(kind);
  });

  test("an unknown type is a task", () => {
    expect(affectedKind(issue("K2-1"))).toBe("task");
  });

  test("a plan kind label wins over the project's issue type name", () => {
    expect(
      affectedKind(
        issue("K2-2", {
          issuetype: { name: "Task" },
          labels: ["lucius-plan", "lucius-kind-milestone"],
        }),
      ),
    ).toBe("milestone");
    expect(
      affectedKind(
        issue("K2-3", {
          issuetype: { name: "Task" },
          labels: ["lucius-kind-test"],
        }),
      ),
    ).toBe("test");
  });
});
