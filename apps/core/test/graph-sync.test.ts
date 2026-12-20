import { expect, test } from "vite-plus/test";
import { IssueKey, LineSnapshot, type GraphPo } from "@lucius/domain";
import { kestrelWorld } from "@lucius/domain/fixtures";
import { syncGraph, type GraphDeps } from "../src/graph/sync.ts";
import { teamsForPo } from "../src/graph/teams.ts";
import type { JiraIssue } from "../src/jira/client.ts";

const world = kestrelWorld(LineSnapshot.shape.promised.unwrap().parse("2026-12-20"));

function order(n: number): GraphPo {
  const po = world.pos[n % world.pos.length]!;
  const key = IssueKey.parse(`PRC-${n * 10 + 1}`);
  return {
    key,
    po: po.property,
    lines: po.lines.map((line, i) =>
      LineSnapshot.parse({ ...line, poKey: key, key: `PRC-${n * 10 + 2 + i}` }),
    ),
    blocks: ["K2-4"],
  };
}

function graph(pos: GraphPo[], refuse: string[] = []) {
  const calls: Parameters<GraphDeps["push"]>[] = [];
  const deps: GraphDeps = {
    now: () => new Date("2026-12-20T10:00:00Z"),
    connectionId: async () => "conn-1",
    siteUrl: async () => "https://kestrel.example.com",
    suppliers: async () => world.suppliers,
    pos: async () => pos,
    push: async (...call) => {
      calls.push(call);
      return refuse;
    },
  };
  return { deps, calls };
}

test("pushes orders under their supplier, linked to the Jira work they hold up", async () => {
  const { deps, calls } = graph([order(0)]);
  expect(await syncGraph(deps)).toBe(2);
  const [supplier, po] = calls[0]![1];
  expect(supplier).toMatchObject({ id: "supplier:sup_jadecrest" });
  expect(po).toMatchObject({
    id: "po:PRC-1",
    displayName: "KR-PO-2041, Jadecrest Motion Co.",
    url: "https://kestrel.example.com/browse/PRC-1",
    parentKey: { type: "atlassian:document", value: { entityId: "supplier:sup_jadecrest" } },
    associations: {
      set: [{ associationType: "issueIdOrKeys", values: ["PRC-1", "PRC-2", "PRC-3", "K2-4"] }],
    },
  });
  // The whole site can search these.
  const sent = JSON.stringify(calls);
  expect(sent).not.toContain("mei.zhou");
  expect(sent).not.toContain("18200");
});

test("sends at most 100 documents a call and reports refusals", async () => {
  const { deps, calls } = graph(Array.from({ length: 120 }, (_, n) => order(n)));
  await syncGraph(deps);
  expect(calls.map(([, documents]) => documents.length)).toEqual([100, 26]);
  await expect(syncGraph(graph([order(0)], ["po:PRC-1: bad url"]).deps)).rejects.toThrow("bad url");
});

test("does nothing until an admin connects it", async () => {
  const { deps, calls } = graph([order(0)]);
  expect(await syncGraph({ ...deps, connectionId: async () => null })).toBeNull();
  expect(calls).toEqual([]);
});

const issue = (key: string, fields: JiraIssue["fields"]): JiraIssue => ({ id: key, key, fields });

const teamsDeps = (labels: string[]) => {
  const issues = [
    issue("PRC-2", {
      issuelinks: [{ id: "1", type: { name: "Blocks" }, outwardIssue: { key: "K2-4" } }],
    }),
    issue("K2-4", { labels, project: { id: "10204", key: "K2" } }),
  ];
  return {
    cloudId: "cloud",
    lineKeys: async () => ["PRC-2"],
    fetchIssues: async (keys: string[]) => issues.filter(({ key }) => keys.includes(key)),
    query: async (_: string, variables: Record<string, string>) =>
      variables["spaceAri"]
        ? {
            data: {
              atlassianTeamsBySpace: {
                edges:
                  variables["spaceAri"] === "ari:cloud:jira:cloud:project/10204"
                    ? [
                        { node: { id: "team/1", displayName: "Electrical" } },
                        { node: { id: "team/2", displayName: "Firmware" } },
                      ]
                    : [],
              },
            },
          }
        : {
            data: {
              spacesByAtlassianTeam: {
                edges: [{ node: { __typename: "JiraSpace", id: "s/1", jiraName: "K2" } }],
              },
            },
          },
  };
};

test("names the teams behind blocked work, with their spaces", async () => {
  const spaces = [{ ari: "s/1", name: "K2", kind: "jira" }];
  expect(await teamsForPo(teamsDeps(["lucius-team-electrical"]), "PRC-1")).toEqual([
    { name: "Electrical", ari: "team/1", spaces },
  ]);
  expect(await teamsForPo(teamsDeps(["lucius-team-supply"]), "PRC-1")).toEqual([
    { name: "Supply", ari: null, spaces: [] },
  ]);
  const unnamed = await teamsForPo(teamsDeps([]), "PRC-1");
  expect(unnamed.map(({ name }) => name)).toEqual(["Electrical", "Firmware"]);
});
