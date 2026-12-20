import { z } from "zod";

export const TeamName = z.enum(["Mechanical", "Electrical", "Supply"]);
export type TeamName = z.infer<typeof TeamName>;

/** Demo build work names its team in a label, because Forge apps cannot create Atlassian teams. */
export const teamLabel = (name: TeamName) => `lucius-team-${name.toLowerCase()}`;

export const teamFromLabels = (labels: readonly string[] = []): TeamName | undefined =>
  TeamName.options.find((name) => labels.includes(teamLabel(name)));

export const GraphSpace = z.object({
  ari: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(["jira", "confluence"]),
});
export type GraphSpace = z.infer<typeof GraphSpace>;

/** A team behind blocked build work, with the spaces Teamwork Graph links it to. */
export const WorkTeam = z.object({
  name: z.string().min(1),
  /** Null when no Atlassian team with this name is linked to the build's space. */
  ari: z.string().min(1).nullable(),
  spaces: z.array(GraphSpace),
});
export type WorkTeam = z.infer<typeof WorkTeam>;
