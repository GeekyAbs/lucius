import { z } from "zod";
import { GraphSpace, type WorkTeam } from "../model/team.ts";

/** Curated Teamwork Graph query: Atlassian teams linked to a Jira project space. */
export const TEAMS_BY_SPACE_QUERY = `query LuciusTeamsBySpace($spaceAri: ID!, $after: String) {
  atlassianTeamsBySpace(spaceAri: $spaceAri, first: 25, after: $after) {
    edges {
      node {
        id
        displayName
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`;

/** Curated Teamwork Graph query: Jira and Confluence spaces linked from a team. */
export const SPACES_BY_TEAM_QUERY = `query LuciusSpacesByTeam($teamAri: ID!, $after: String) {
  spacesByAtlassianTeam(teamAri: $teamAri, first: 25, after: $after) {
    edges {
      node {
        __typename
        ... on JiraSpace {
          id
          name
        }
        ... on ConfluenceSpace {
          id
          name
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`;

export const GraphTeam = z.object({
  ari: z.string().min(1),
  name: z.string().min(1),
});
export type GraphTeam = z.infer<typeof GraphTeam>;

function connectionNodes(payload: unknown, field: string): Record<string, unknown>[] {
  if (!payload || typeof payload !== "object") return [];
  const data = (payload as { data?: unknown }).data;
  if (!data || typeof data !== "object") return [];
  const connection = (data as Record<string, unknown>)[field];
  if (!connection || typeof connection !== "object") return [];
  const edges = (connection as { edges?: unknown }).edges;
  if (!Array.isArray(edges)) return [];
  return edges.flatMap((edge) => {
    if (!edge || typeof edge !== "object") return [];
    const node = (edge as { node?: unknown }).node;
    return node && typeof node === "object" ? [node as Record<string, unknown>] : [];
  });
}

const text = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

/** Cursor of a GraphQL connection, so the caller can follow pages until the graph runs out. */
export function connectionPageInfo(
  payload: unknown,
  field: string,
): { hasNextPage: boolean; endCursor: string | null } {
  const data = (payload as { data?: Record<string, unknown> } | null)?.data;
  const connection = data?.[field] as { pageInfo?: Record<string, unknown> } | undefined;
  return {
    hasNextPage: connection?.pageInfo?.["hasNextPage"] === true,
    endCursor: text(connection?.pageInfo?.["endCursor"]),
  };
}

export function parseTeamsBySpace(payload: unknown): GraphTeam[] {
  return connectionNodes(payload, "atlassianTeamsBySpace").flatMap((node) => {
    const ari = text(node["id"]);
    if (!ari) return [];
    return [{ ari, name: text(node["displayName"]) ?? ari }];
  });
}

export function parseSpacesByTeam(payload: unknown): GraphSpace[] {
  return connectionNodes(payload, "spacesByAtlassianTeam").flatMap((node) => {
    const ari = text(node["id"]);
    if (!ari) return [];
    const typename = text(node["__typename"]);
    const kind =
      typename === "JiraSpace" ? "jira" : typename === "ConfluenceSpace" ? "confluence" : "unknown";
    // JiraSpace and ConfluenceSpace expose their name as `name`, unlike AtlassianTeam's displayName.
    return [{ ari, name: text(node["name"]), kind }];
  });
}

/** ARI of a Jira project/space, which Teamwork Graph addresses as `project/<id>`. */
export function jiraSpaceAri(cloudId: string, projectId: string): string {
  return `ari:cloud:jira:${cloudId}:project/${projectId}`;
}

export function jiraWorkItemAri(cloudId: string, issueId: string): string {
  return `ari:cloud:jira:${cloudId}:issue/${issueId}`;
}

const keyName = (name: string) => name.trim().toLowerCase();

/** Pairs the teams a plan item names with the Atlassian teams and spaces Teamwork Graph knows. */
export function workTeams(input: {
  names: readonly string[];
  graphTeams: readonly GraphTeam[];
  spacesByTeam: ReadonlyMap<string, readonly GraphSpace[]>;
}): WorkTeam[] {
  const wanted = new Map<string, string>();
  for (const name of input.names) {
    const trimmed = name.trim();
    if (trimmed) wanted.set(keyName(trimmed), trimmed);
  }
  const byName = new Map(input.graphTeams.map((team) => [keyName(team.name), team]));
  const result: WorkTeam[] = [];

  for (const [key, name] of wanted) {
    const team = byName.get(key);
    result.push(
      team
        ? { name, ari: team.ari, spaces: [...(input.spacesByTeam.get(team.ari) ?? [])] }
        : { name, ari: null, spaces: [] },
    );
  }
  // When the plan carries no team names, show every team linked to the space.
  if (wanted.size === 0) {
    for (const team of input.graphTeams) {
      result.push({
        name: team.name,
        ari: team.ari,
        spaces: [...(input.spacesByTeam.get(team.ari) ?? [])],
      });
    }
  }
  return result;
}
