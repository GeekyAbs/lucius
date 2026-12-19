import { describe, expect, test } from "vite-plus/test";
import { teamLabel } from "@lucius/domain";
import { MAX_GRAPH_REQUESTS, teamsForPo, type TeamsDeps } from "../src/admin/teams.ts";
import type { JiraIssue } from "../src/jira/client.ts";

const issue = (key: string, labels: string[], projectKey: string): JiraIssue => ({
  id: `id-${key}`,
  key,
  fields: { labels, project: { key: projectKey } },
});

function fakeTeamsDeps(overrides: Partial<TeamsDeps> = {}) {
  const calls: { query: string; variables: Record<string, unknown> }[] = [];
  const issues = new Map([
    ["K2-1", issue("K2-1", [teamLabel("Electrical")], "K2")],
    ["K2-2", issue("K2-2", [teamLabel("Mechanical")], "K2")],
    ["CON-1", issue("CON-1", [teamLabel("Supply")], "CON")],
  ]);

  const deps: TeamsDeps = {
    cloudId: "cloud-1",
    loadPo: async (key) => (key === "PRC-1" ? { lines: [{ key: "PRC-2" }] } : null),
    blockedBuildKeys: async (lineKey) => (lineKey === "PRC-2" ? ["K2-1", "K2-2", "CON-1"] : []),
    getIssue: async (key) => {
      const found = issues.get(key);
      if (!found) throw new Error(`no issue ${key}`);
      return found;
    },
    findProject: async (key) =>
      key === "K2" ? { id: "10042", key } : key === "CON" ? { id: "20000", key } : null,
    requestTeamworkGraph: async (query, variables) => {
      calls.push({ query, variables });
      if (query.includes("atlassianTeamsBySpace")) {
        if (variables.spaceAri === "ari:cloud:jira:cloud-1:project/20000") {
          return {
            data: {
              atlassianTeamsBySpace: {
                edges: [{ node: { id: "team/3", displayName: "Supply" } }],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          };
        }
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
      const spaces: Record<string, { node: Record<string, unknown> }[]> = {
        "team/1": [{ node: { __typename: "JiraSpace", id: "project/10042", name: "K2" } }],
        "team/2": [{ node: { __typename: "ConfluenceSpace", id: "space/2", name: "Kestrel" } }],
        "team/3": [],
      };
      return {
        data: {
          spacesByAtlassianTeam: {
            edges: spaces[String(variables.teamAri)] ?? [],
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
  test("queries every affected project, follows pages and enriches each team", async () => {
    const { deps, calls } = fakeTeamsDeps();
    const teams = await teamsForPo(deps, "PRC-1");

    expect(teams).toEqual([
      {
        name: "Electrical",
        ari: "team/1",
        spaces: [{ ari: "project/10042", name: "K2", kind: "jira" }],
      },
      {
        name: "Mechanical",
        ari: "team/2",
        spaces: [{ ari: "space/2", name: "Kestrel", kind: "confluence" }],
      },
      { name: "Supply", ari: "team/3", spaces: [] },
    ]);

    const teamCalls = calls.filter((call) => call.query.includes("atlassianTeamsBySpace"));
    expect(teamCalls.map((call) => call.variables.spaceAri)).toEqual([
      "ari:cloud:jira:cloud-1:project/10042",
      "ari:cloud:jira:cloud-1:project/10042",
      "ari:cloud:jira:cloud-1:project/20000",
    ]);
    expect(teamCalls[1]?.variables).toMatchObject({ after: "c1" });

    // Every paged team is enriched, including the one only found on page 2.
    const spaceCalls = calls.filter((call) => call.query.includes("spacesByAtlassianTeam"));
    expect(spaceCalls.map((call) => call.variables.teamAri)).toEqual([
      "team/1",
      "team/2",
      "team/3",
    ]);
  });

  test("stops querying once the graph request budget is spent", async () => {
    let calls = 0;
    const { deps } = fakeTeamsDeps({
      requestTeamworkGraph: async () => {
        calls += 1;
        return {
          data: {
            atlassianTeamsBySpace: {
              edges: [{ node: { id: "team/1", displayName: "Electrical" } }],
              pageInfo: { hasNextPage: true, endCursor: "more" },
            },
          },
        };
      },
    });

    const teams = await teamsForPo(deps, "PRC-1");
    expect(calls).toBe(MAX_GRAPH_REQUESTS);
    // Only the team the graph returned is linked; enrichment ran out of budget.
    expect(teams).toEqual([
      { name: "Electrical", ari: "team/1", spaces: [] },
      { name: "Mechanical", ari: null, spaces: [] },
      { name: "Supply", ari: null, spaces: [] },
    ]);
  });

  test("returns nothing when the key is not a Lucius PO", async () => {
    const { deps } = fakeTeamsDeps();
    expect(await teamsForPo(deps, "K2-1")).toEqual([]);
  });
});
