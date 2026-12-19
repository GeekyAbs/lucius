import { z } from "zod";
import { IsoDate } from "../primitives/ids.ts";

export const SetupCheckId = z.enum([
  "portal-customers",
  "procurement-space",
  "demo-data",
  "teamwork-graph",
  "scorecard",
]);
export type SetupCheckId = z.infer<typeof SetupCheckId>;

export const SetupCheck = z.object({
  id: SetupCheckId,
  title: z.string().min(1),
  status: z.enum(["done", "todo", "manual"]),
  detail: z.string().min(1),
});
export type SetupCheck = z.infer<typeof SetupCheck>;

export const SetupChecklist = z.object({
  seededOn: IsoDate.nullable(),
  checks: z.array(SetupCheck),
});
export type SetupChecklist = z.infer<typeof SetupChecklist>;

export interface SetupCheckInput {
  seededOn: IsoDate | null;
  procurementDesk: boolean;
  graphConnection: boolean;
  scorecardPage: boolean;
}

/** The admin checklist: what is done on this site, and the two settings only a person can change. */
export function buildSetupChecklist(input: SetupCheckInput): SetupChecklist {
  return {
    seededOn: input.seededOn,
    checks: [
      {
        id: "portal-customers",
        title: "Portal-only customers can email support",
        status: "manual",
        detail:
          "In Atlassian Administration > Apps > Sites > your site > Service Collection > Portal-only customers, turn on “Allow portal-only customers to get support in Jira Service Management” so supplier replies reach the request.",
      },
      {
        id: "procurement-space",
        title: "Procurement JSM space exists",
        status: input.procurementDesk ? "done" : "todo",
        detail: input.procurementDesk
          ? "Lucius found the procurement service desk and can create purchase orders in it."
          : "Create a service management project with key PRC named Procurement in Jira. A project made through the REST API has no service desk behind it.",
      },
      {
        id: "demo-data",
        title: "Demo data loaded",
        status: input.seededOn ? "done" : "todo",
        detail: input.seededOn
          ? `Kestrel Robotics is in the K2 project, procurement POs, and Forge storage, dated from ${input.seededOn}.`
          : "Load Kestrel Robotics: the K2 build plan, six fictional suppliers, POs, lines, history and teams, all dated from today.",
      },
      {
        id: "teamwork-graph",
        title: "Teamwork Graph connector connected",
        status: input.graphConnection ? "done" : "todo",
        detail: input.graphConnection
          ? "POs and suppliers are pushed to Teamwork Graph linked to the build tasks they block."
          : "In Atlassian Administration > Connected apps > Lucius > Connections, connect the Teamwork Graph connector.",
      },
      {
        id: "scorecard",
        title: "Weekly supplier scorecard in Confluence",
        status: input.scorecardPage ? "done" : "todo",
        detail: input.scorecardPage
          ? "The scorecard page exists and can be refreshed from the admin page."
          : "Refresh the scorecard from the admin page to create the Confluence page for this week.",
      },
    ],
  };
}
