import { z } from "zod";

/** One setup step on this site. `manual` steps cannot be checked from inside the app. */
export const SetupCheck = z.object({
  id: z.enum(["procurement", "demo-data", "supplier-email", "teamwork-graph", "scorecard"]),
  title: z.string().min(1),
  status: z.enum(["done", "todo", "manual"]),
  detail: z.string().min(1),
});
export type SetupCheck = z.infer<typeof SetupCheck>;

/** The admin page's checklist, in the order an admin works through it. */
export function setupChecks(site: {
  procurement: boolean;
  demoData: boolean;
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
        "Create space > Service management > General service management > Company-managed, with the key PRC. Any name works.",
    },
    {
      id: "demo-data",
      title: "Demo data",
      status: status(site.demoData),
      detail: "Load Kestrel Robotics below: a build plan, purchase orders and supplier history.",
    },
    {
      id: "supplier-email",
      title: "Suppliers can reply by email",
      status: "manual",
      detail:
        "Atlassian Administration > Apps > Sites > your site > Service Collection > Portal-only customers: turn on “Allow portal-only customers to get support in Jira Service Management”.",
    },
    {
      id: "teamwork-graph",
      title: "Teamwork Graph connection",
      status: status(site.graph),
      detail:
        "Atlassian Administration > Apps > Sites > your site > Connected apps > Lucius > Connections: connect “Lucius supply”. Purchase orders and suppliers then show up in Search and Rovo.",
    },
    {
      id: "scorecard",
      title: "Supplier scorecard",
      status: status(site.scorecard),
      detail: "Pick a Confluence space below and publish this week's page.",
    },
  ];
}
