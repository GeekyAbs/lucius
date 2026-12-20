import { z } from "zod";
import type { GraphSpace, WorkTeam } from "../model/team.ts";

/**
 * Curated Teamwork Graph queries. Operation names must read `company_operation`, and a query
 * the graph rejects still answers 200 with `errors`, so the parsers below throw on those.
 * https://developer.atlassian.com/platform/teamwork-graph/curated-queries/
 */
export const TEAMS_BY_SPACE_QUERY = `query lucius_teamsBySpace($spaceAri: ID!) {
  atlassianTeamsBySpace(spaceAri: $spaceAri, first: 25) {
    edges { node { ... on AtlassianTeam { id displayName } } }
  }
}`;

// `name` is nullable on one type and not the other, which GraphQL refuses without aliases.
export const SPACES_BY_TEAM_QUERY = `query lucius_spacesByTeam($teamAri: ID!) {
  spacesByAtlassianTeam(teamAri: $teamAri, first: 25) {
    edges {
      node {
        __typename
        ... on JiraSpace { id jiraName: name }
        ... on ConfluenceSpace { id confluenceName: name }
      }
    }
  }
}`;

export interface GraphTeam {
  ari: string;
  name: string;
}

const connection = <T extends z.ZodType>(field: string, node: T) =>
  z.object({
    errors: z.array(z.object({ message: z.string() })).optional(),
    data: z
      .object({
        [field]: z.object({ edges: z.array(z.object({ node: node.nullable() })) }).nullish(),
      })
      .nullish(),
  });

function nodes<T>(payload: unknown, field: string, node: z.ZodType<T>): T[] {
  const { errors, data } = connection(field, node).parse(payload);
  if (errors?.[0]) throw new Error(`Teamwork Graph: ${errors[0].message}`);
  // A node the user may not see comes back null.
  return (data?.[field]?.edges ?? []).flatMap((edge) => (edge.node as T | null) ?? []);
}

const TeamNode = z.object({ id: z.string(), displayName: z.string().nullable() });
const SpaceNode = z.object({
  id: z.string(),
  jiraName: z.string().nullish(),
  confluenceName: z.string().nullish(),
  __typename: z.enum(["JiraSpace", "ConfluenceSpace"]),
});

export const parseTeamsBySpace = (payload: unknown): GraphTeam[] =>
  nodes(payload, "atlassianTeamsBySpace", TeamNode).map(({ id, displayName }) => ({
    ari: id,
    name: displayName ?? "Unnamed team",
  }));

export const parseSpacesByTeam = (payload: unknown): GraphSpace[] =>
  nodes(payload, "spacesByAtlassianTeam", SpaceNode).map((node) => ({
    ari: node.id,
    name: node.jiraName || node.confluenceName || "an unnamed space",
    kind: node.__typename === "JiraSpace" ? "jira" : "confluence",
  }));

/** How Teamwork Graph names a Jira space. */
export const jiraSpaceAri = (cloudId: string, projectId: string) =>
  `ari:cloud:jira:${cloudId}:project/${projectId}`;

/**
 * The teams to show for blocked work: the ones it names, matched to the Atlassian teams linked
 * to its space, or every linked team when it names none.
 */
export function teamsBehind(
  named: readonly string[],
  linked: readonly GraphTeam[],
): Omit<WorkTeam, "spaces">[] {
  if (named.length === 0) return [...linked];
  const byName = new Map(linked.map((team) => [team.name.toLowerCase(), team]));
  return [...new Set(named)].map((name) => byName.get(name.toLowerCase()) ?? { name, ari: null });
}
