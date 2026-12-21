import { z } from "zod";

/** One setup step on this site. `manual` steps cannot be checked from inside the app. */
export const SetupCheck = z.object({
  id: z.enum([
    "procurement",
    "demo-data",
    "panels",
    "supplier-email",
    "teamwork-graph",
    "scorecard",
  ]),
  title: z.string().min(1),
  status: z.enum(["done", "todo", "manual"]),
  detail: z.string().min(1),
});
export type SetupCheck = z.infer<typeof SetupCheck>;

/** The admin page's checklist, in the order an admin works through it. */
export function setupChecks(site: {
  procurement: boolean;
  demoData: boolean;
  panels: boolean;
  graph: boolean;
  scorecard: boolean;
}): SetupCheck[] {
  const status = (done: boolean) => (done ? ("done" as const) : ("todo" as const));
  return [
    {
      id: "procurement",
      title: "Procurement service space",
      status: status(site.procurement),
      detail:
        "Create space > Service management > General service management, with the key PRC. Any name works. If Jira asks, choose Company-managed.",
    },
    {
      id: "demo-data",
      title: "Demo data",
      status: status(site.demoData),
      detail: "Load Kestrel Robotics below: a build plan, purchase orders and supplier history.",
    },
    {
      id: "panels",
      title: "Panels on orders and build work",
      status: status(site.panels),
      detail:
        "Done when the Purchase order and Parts this waits on panels are switched on for PRC and K2; each shows on the work items it applies to. Loading the demo data turns them on, or press Show the panels. In any other space, open a panel from the Apps menu on a work item and choose Show for all work items in its menu.",
    },
    {
      id: "supplier-email",
      title: "Suppliers can reply by email",
      status: "manual",
      detail:
        "Atlassian Administration > Apps > Sites > your site > Service Collection > Portal-only customers: turn on “Allow portal-only customers to get support in Jira Service Management”. Also check that Jira settings > System > Outgoing mail is on.",
    },
    {
      id: "teamwork-graph",
      title: "Teamwork Graph connection",
      status: status(site.graph),
      detail:
        "Atlassian Administration > Apps > Sites > your site > Connected apps > Lucius > View app details > Connections: click Connect next to Lucius supply. Purchase orders and suppliers then show up in Search and Rovo.",
    },
    {
      id: "scorecard",
      title: "Supplier scorecard",
      status: status(site.scorecard),
      detail:
        "Atlassian Administration > Apps > Sites > your site > Connected apps > Lucius > View app details > Connections: click Connect next to Confluence. Then pick a space below and publish this week's page.",
    },
  ];
}
