import { expect, test } from "vite-plus/test";
import {
  IsoDate,
  TEAMS_BY_SPACE_QUERY,
  buildSetupChecklist,
  connectionPageInfo,
  parseSpacesByTeam,
  parseTeamsBySpace,
  teamFromLabels,
  teamLabel,
  workTeams,
} from "../../src/index.ts";

test("build work carries its team as a label", () => {
  expect(teamLabel("Mechanical")).toBe("lucius-team-mechanical");
  expect(teamFromLabels(["lucius-demo", teamLabel("Electrical")])).toBe("Electrical");
  expect(teamFromLabels(["other"])).toBeUndefined();
  expect(teamFromLabels(undefined)).toBeUndefined();
});

test("curated query parsers keep teams and spaces, tolerating broken nodes", () => {
  expect(TEAMS_BY_SPACE_QUERY).toContain("atlassianTeamsBySpace");
  expect(
    parseTeamsBySpace({
      data: {
        atlassianTeamsBySpace: {
          edges: [
            { node: { id: "ari:cloud:identity::team/1", displayName: "Electrical" } },
            { node: {} },
            {},
          ],
        },
      },
    }),
  ).toEqual([{ ari: "ari:cloud:identity::team/1", name: "Electrical" }]);

  expect(parseTeamsBySpace({ errors: [{ message: "nope" }] })).toEqual([]);
  expect(
    parseSpacesByTeam({
      data: {
        spacesByAtlassianTeam: {
          edges: [
            {
              node: {
                __typename: "JiraSpace",
                id: "ari:cloud:jira:cloud:project/1",
                name: "K2",
              },
            },
            {
              node: {
                __typename: "ConfluenceSpace",
                id: "ari:cloud:confluence:cloud:space/2",
                name: "Kestrel",
              },
            },
          ],
        },
      },
    }),
  ).toEqual([
    { ari: "ari:cloud:jira:cloud:project/1", name: "K2", kind: "jira" },
    { ari: "ari:cloud:confluence:cloud:space/2", name: "Kestrel", kind: "confluence" },
  ]);
});

test("connection page info lets a caller follow every page", () => {
  expect(
    connectionPageInfo(
      {
        data: {
          atlassianTeamsBySpace: {
            edges: [],
            pageInfo: { hasNextPage: true, endCursor: "cursor-2" },
          },
        },
      },
      "atlassianTeamsBySpace",
    ),
  ).toEqual({ hasNextPage: true, endCursor: "cursor-2" });
  expect(connectionPageInfo({ data: {} }, "atlassianTeamsBySpace")).toEqual({
    hasNextPage: false,
    endCursor: null,
  });
});

test("work teams pair plan team names with graph teams and their spaces", () => {
  const electrical = { ari: "ari:cloud:identity::team/1", name: "Electrical" };
  const mechanical = { ari: "ari:cloud:identity::team/2", name: "Mechanical" };
  const spaces = new Map([
    [
      electrical.ari,
      [{ ari: "ari:cloud:jira:cloud:project/1", name: "K2", kind: "jira" as const }],
    ],
  ]);

  expect(
    workTeams({
      names: ["electrical", "Supply"],
      graphTeams: [electrical, mechanical],
      spacesByTeam: spaces,
    }),
  ).toEqual([
    { name: "electrical", ari: electrical.ari, spaces: spaces.get(electrical.ari) },
    { name: "Supply", ari: null, spaces: [] },
  ]);

  // With no names on the plan, every team linked to the space is shown.
  expect(
    workTeams({ names: [], graphTeams: [electrical, mechanical], spacesByTeam: spaces }).map(
      (team) => team.name,
    ),
  ).toEqual(["Electrical", "Mechanical"]);
});

test("setup checklist marks done steps and keeps portal setting manual", () => {
  const todo = buildSetupChecklist({
    seededOn: null,
    procurementDesk: false,
    graphConnection: false,
    scorecardPage: false,
  });
  expect(todo.checks.map((c) => c.status)).toEqual(["manual", "todo", "todo", "todo", "todo"]);

  const done = buildSetupChecklist({
    seededOn: IsoDate.parse("2026-12-19"),
    procurementDesk: true,
    graphConnection: true,
    scorecardPage: true,
  });
  expect(done.seededOn).toBe("2026-12-19");
  expect(done.checks.filter((c) => c.status === "done")).toHaveLength(4);
  expect(done.checks.find((c) => c.id === "demo-data")?.detail).toContain("2026-12-19");
});
