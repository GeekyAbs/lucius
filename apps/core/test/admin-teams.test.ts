import { describe, expect, test } from "vite-plus/test";
import { teamLabel } from "@lucius/domain";
import { teamsForPo, type TeamsDeps } from "../src/admin/teams.ts";
import type { JiraIssue } from "../src/jira/client.ts";

const issue = (key: string, labels: string[], projectKey = "K2"): JiraIssue => ({
  id: `id-${key}`,
  key,
  fields: { labels, project: { key: projectKey } },
});

function fakeTeamsDeps(overrides: Partial<TeamsDeps> = {}) {
  const calls: { query: string; variables: Record<string, unknown> }[] = [];
  const issues = new Map([
    ["K2-1", issue("K2-1", [teamLabel("Electrical")])],
    ["K2-2", issue("K2-2", [teamLabel("Mechanical")])],
  ]);

  const deps: TeamsDeps = {
    cloudId: "cloud-1",
    loadPo: async (key) => (key === "PRC-1" ? { lines: [{ key: "PRC-2" }] } : null),
    blockedBuildKeys: async (lineKey) => (lineKey === "PRC-2" ? ["K2-1", "K2-2"] : []),
    getIssue: async (key) => {
      const found = issues.get(key);
      if (!found) throw new Error(`no issue ${key}`);
      return found;
    },
    findProject: async (key) => (key === "K2" ? { id: "10042", key } : null),
    requestTeamworkGraph: async (query, variables) => {
      calls.push({ query, variables });
      if (query.includes("atlassianTeamsBySpace")) {
        return variables.after
          ? {
              data: {
                atlassianTeamsBySpace: {
                  edges: [{ node: { id: "team/2", displayName: "Mechanical" } }],
                  pageInfo: { hasNextPage: false, endCursor: null },
                },
              },
            }
          : {
              data: {
                atlassianTeamsBySpace: {
                  edges: [{ node: { id: "team/1", displayName: "Electrical" } }],
                  pageInfo: { hasNextPage: true, endCursor: "c1" },
                },
              },
            };
      }
      return variables.teamAri === "team/1"
        ? {
            data: {
              spacesByAtlassianTeam: {
                edges: [{ node: { __typename: "JiraSpace", id: "project/1", name: "K2" } }],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          }
        : {
            data: {
              spacesByAtlassianTeam: {
                edges: [],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          };
    },
    ...overrides,
  };
  return { deps, calls };
}

describe("teams behind a PO", () => {
  test("follows every graph page and pairs plan teams with their spaces", async () => {
    const { deps, calls } = fakeTeamsDeps();
    const teams = await teamsForPo(deps, "PRC-1");

    expect(teams).toEqual([
      {
        name: "Electrical",
        ari: "team/1",
        spaces: [{ ari: "project/1", name: "K2", kind: "jira" }],
      },
      { name: "Mechanical", ari: "team/2", spaces: [] },
    ]);

    const teamCalls = calls.filter((call) => call.query.includes("atlassianTeamsBySpace"));
    expect(teamCalls).toHaveLength(2);
    expect(teamCalls[0]?.variables).toMatchObject({
      spaceAri: "ari:cloud:jira:cloud-1:project/10042",
      after: null,
    });
    expect(teamCalls[1]?.variables).toMatchObject({ after: "c1" });
  });

  test("returns nothing when the key is not a Lucius PO", async () => {
    const { deps } = fakeTeamsDeps();
    expect(await teamsForPo(deps, "K2-1")).toEqual([]);
  });
});
