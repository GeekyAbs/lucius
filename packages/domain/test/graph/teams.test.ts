import { expect, test } from "vite-plus/test";
import {
  SPACES_BY_TEAM_QUERY,
  TEAMS_BY_SPACE_QUERY,
  parseSpacesByTeam,
  parseTeamsBySpace,
  teamsBehind,
} from "../../src/index.ts";

test("operation names have the shape Teamwork Graph demands", () => {
  for (const query of [TEAMS_BY_SPACE_QUERY, SPACES_BY_TEAM_QUERY]) {
    expect(query).toMatch(/^query [a-z]{3,}_[A-Za-z]{4,}\(/);
  }
});

test("a rejected query is an error, not an empty answer", () => {
  // What the graph sends with status 200 for a query it refuses.
  const refused = { errors: [{ message: "Field 'id' is undefined" }], data: null };
  expect(() => parseTeamsBySpace(refused)).toThrow("Field 'id' is undefined");
  expect(() => parseSpacesByTeam(refused)).toThrow("Field 'id' is undefined");
});

test("reads teams and spaces, skipping what the user may not see", () => {
  expect(
    parseTeamsBySpace({
      data: {
        atlassianTeamsBySpace: {
          edges: [{ node: null }, { node: { id: "team/1", displayName: "Electrical" } }],
        },
      },
    }),
  ).toEqual([{ ari: "team/1", name: "Electrical" }]);
  expect(
    parseSpacesByTeam({
      data: {
        spacesByAtlassianTeam: {
          edges: [
            { node: { __typename: "JiraSpace", id: "s/1", jiraName: "K2" } },
            { node: { __typename: "ConfluenceSpace", id: "s/2", confluenceName: "Builds" } },
          ],
        },
      },
    }),
  ).toEqual([
    { ari: "s/1", name: "K2", kind: "jira" },
    { ari: "s/2", name: "Builds", kind: "confluence" },
  ]);
  expect(parseTeamsBySpace({ data: { atlassianTeamsBySpace: null } })).toEqual([]);
});

test("named teams come first; without names, every linked team", () => {
  const linked = [{ ari: "team/1", name: "electrical" }];
  expect(teamsBehind(["Electrical", "Electrical", "Supply"], linked)).toEqual([
    linked[0],
    { name: "Supply", ari: null },
  ]);
  expect(teamsBehind([], linked)).toEqual(linked);
});
