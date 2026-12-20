import {
  SPACES_BY_TEAM_QUERY,
  TEAMS_BY_SPACE_QUERY,
  jiraSpaceAri,
  parseSpacesByTeam,
  parseTeamsBySpace,
  teamFromLabels,
  teamsBehind,
  type WorkTeam,
} from "@lucius/domain";
import type { JiraIssue } from "../jira/client.ts";
import { blockedIssueKeys } from "../jira/links.ts";

export interface TeamsDeps {
  cloudId: string;
  lineKeys(poKey: string): Promise<string[]>;
  fetchIssues(keys: string[]): Promise<JiraIssue[]>;
  /** Runs a curated query as the current user: the graph answers nobody else. */
  query(query: string, variables: Record<string, string>): Promise<unknown>;
}

/** The teams behind the build work one PO blocks, with the spaces Teamwork Graph links them to. */
export async function teamsForPo(deps: TeamsDeps, poKey: string): Promise<WorkTeam[]> {
  const lines = await deps.fetchIssues(await deps.lineKeys(poKey));
  const blocked = await deps.fetchIssues([...new Set(lines.flatMap(blockedIssueKeys))]);

  const projectIds = new Set(blocked.flatMap(({ fields }) => fields.project?.id ?? []));
  const linked = await Promise.all(
    [...projectIds].map(async (id) =>
      parseTeamsBySpace(
        await deps.query(TEAMS_BY_SPACE_QUERY, { spaceAri: jiraSpaceAri(deps.cloudId, id) }),
      ),
    ),
  );
  const unique = new Map(linked.flat().map((team) => [team.ari, team]));
  const named = blocked.flatMap(({ fields }) => teamFromLabels(fields.labels) ?? []);

  return Promise.all(
    teamsBehind(named, [...unique.values()]).map(async (team) => ({
      ...team,
      spaces: team.ari
        ? parseSpacesByTeam(await deps.query(SPACES_BY_TEAM_QUERY, { teamAri: team.ari }))
        : [],
    })),
  );
}
