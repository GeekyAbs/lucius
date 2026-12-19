import {
  SPACES_BY_TEAM_QUERY,
  TEAMS_BY_SPACE_QUERY,
  connectionPageInfo,
  jiraSpaceAri,
  parseSpacesByTeam,
  parseTeamsBySpace,
  teamFromLabels,
  workTeams,
  type GraphSpace,
  type GraphTeam,
  type WorkTeam,
} from "@lucius/domain";
import type { JiraIssue } from "../jira/client.ts";

export interface TeamsDeps {
  cloudId: string;
  loadPo(poKey: string): Promise<{ lines: { key: string }[] } | null>;
  blockedBuildKeys(lineKey: string): Promise<string[]>;
  getIssue(key: string): Promise<JiraIssue>;
  findProject(key: string): Promise<{ id: string; key: string } | null>;
  /** Runs a curated query as the current user and returns its JSON. */
  requestTeamworkGraph(query: string, variables: Record<string, unknown>): Promise<unknown>;
}

const MAX_ITEMS = 50;
const MAX_PAGES = 20;

/** Follows a curated query's connection until the graph says there is no next page. */
async function allPages<T>(
  deps: TeamsDeps,
  query: string,
  field: string,
  variables: Record<string, unknown>,
  parse: (payload: unknown) => T[],
): Promise<T[]> {
  const items: T[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const payload = await deps.requestTeamworkGraph(query, { ...variables, after });
    items.push(...parse(payload));
    const info = connectionPageInfo(payload, field);
    if (!info.hasNextPage || !info.endCursor) break;
    after = info.endCursor;
  }
  return items;
}

/**
 * Teams behind the build work one PO blocks, with the spaces Teamwork Graph links them to.
 * Reads the PO and its blocked items first, then the graph as the current user.
 */
export async function teamsForPo(deps: TeamsDeps, poKey: string): Promise<WorkTeam[]> {
  const loaded = await deps.loadPo(poKey);
  if (!loaded) return [];

  const blocked = new Set<string>();
  for (const line of loaded.lines.slice(0, MAX_ITEMS)) {
    for (const key of await deps.blockedBuildKeys(line.key)) blocked.add(key);
  }

  const issues: JiraIssue[] = [];
  for (const key of [...blocked].slice(0, MAX_ITEMS)) issues.push(await deps.getIssue(key));

  const names = issues.flatMap((issue) => teamFromLabels(issue.fields.labels) ?? []);

  // Blocked work can span projects, so ask each distinct project's space and merge.
  const projectKeys = [
    ...new Set(issues.flatMap((issue) => issue.fields.project?.key ?? [])),
  ].slice(0, MAX_ITEMS);
  const graphTeams: GraphTeam[] = [];
  const seenTeams = new Set<string>();
  for (const key of projectKeys) {
    const project = await deps.findProject(key);
    if (!project) continue;
    const found = await allPages(
      deps,
      TEAMS_BY_SPACE_QUERY,
      "atlassianTeamsBySpace",
      { spaceAri: jiraSpaceAri(deps.cloudId, project.id) },
      parseTeamsBySpace,
    );
    for (const team of found) {
      if (seenTeams.has(team.ari)) continue;
      seenTeams.add(team.ari);
      graphTeams.push(team);
    }
  }

  const spacesByTeam = new Map<string, GraphSpace[]>();
  for (const team of graphTeams) {
    spacesByTeam.set(
      team.ari,
      await allPages(
        deps,
        SPACES_BY_TEAM_QUERY,
        "spacesByAtlassianTeam",
        { teamAri: team.ari },
        parseSpacesByTeam,
      ),
    );
  }

  return workTeams({ names, graphTeams, spacesByTeam });
}
