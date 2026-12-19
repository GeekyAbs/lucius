import { z } from "zod";

export const TeamName = z.enum(["Mechanical", "Electrical", "Supply"]);
export type TeamName = z.infer<typeof TeamName>;

export const DemoTeam = z.object({
  name: TeamName,
  description: z.string().min(1),
});
export type DemoTeam = z.infer<typeof DemoTeam>;

/** The three Kestrel build teams the demo world talks about. */
export const DEMO_TEAMS: readonly DemoTeam[] = [
  {
    name: "Mechanical",
    description: "Chassis, harness routing and drop tests",
  },
  {
    name: "Electrical",
    description: "Motor bring-up, sensor calibration and thermal tests",
  },
  {
    name: "Supply",
    description: "Supplier chasing, purchase orders and part availability",
  },
];

/** Build work carries its team as a label so the PO panel can explain who is blocked. */
export const teamLabel = (name: TeamName) => `lucius-team-${name.toLowerCase()}`;

export function teamFromLabels(labels: readonly string[] | undefined): TeamName | undefined {
  if (!labels) return undefined;
  return TeamName.options.find((name) => labels.includes(teamLabel(name)));
}

export const GraphSpace = z.object({
  ari: z.string().min(1),
  name: z.string().min(1).nullable(),
  kind: z.enum(["jira", "confluence", "unknown"]),
});
export type GraphSpace = z.infer<typeof GraphSpace>;

/** A team behind affected build work, enriched with the spaces it is linked to in Teamwork Graph. */
export const WorkTeam = z.object({
  name: z.string().min(1),
  ari: z.string().min(1).nullable(),
  spaces: z.array(GraphSpace),
});
export type WorkTeam = z.infer<typeof WorkTeam>;
