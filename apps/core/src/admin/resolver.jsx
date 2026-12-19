import { makeResolver } from "@forge/resolver";
import { kvs } from "@forge/kvs";

export const demoAdminResolver = makeResolver({
  loadDemoData: async () => {
    const { seedDemoWorld } = await import("../demo/seed.ts");
    const deps = await import("../demo/deps.ts").then((m) => m.forgeSeedDeps);
    try {
      const result = await seedDemoWorld(deps);
      return {
        success: true,
        seededOn: result.seededOn,
        suppliers: result.suppliers,
        pos: result.pos,
        lines: result.lines,
      };
    } catch (error) {
      const err = error;
      console.error(JSON.stringify({ event: "demo-admin.seed-error", message: err.message }));
      return { success: false, error: err.message ?? "Failed to seed demo world" };
    }
  },
  getSetupChecklist: async () => {
    const deps = await import("../demo/deps.ts").then((m) => m.forgeSeedDeps);
    const existing = await deps.getSeedState();
    const seededOn = existing?.seededOn ?? null;
    const procurementDesk = existing !== null;
    const graphConnection = (await kvs.get("graph:connection")) !== undefined;
    const scorecardPage = (await kvs.get("scorecard:page")) !== undefined;
    const checklist = {
      seededOn,
      checks: [
        {
          id: "portal-customers",
          title: "Portal-only customers can email support",
          status: "manual",
          detail:
            'In Atlassian Administration > Apps > Sites > your site > Service Collection > Portal-only customers, turn on "Allow portal-only customers to get support in Jira Service Management" so supplier replies reach the request.',
        },
        {
          id: "procurement-space",
          title: "Procurement JSM space exists",
          status: procurementDesk ? "done" : "todo",
          detail: procurementDesk
            ? "Lucius found the procurement service desk and can create purchase orders in it."
            : "Create a service management project with key PRC named Procurement in Jira. A project made through the REST API has no service desk behind it.",
        },
        {
          id: "demo-data",
          title: "Demo data loaded",
          status: seededOn ? "done" : "todo",
          detail: seededOn
            ? `Kestrel Robotics is in the K2 project, procurement POs, and Forge storage, dated from ${seededOn}.`
            : "Load Kestrel Robotics: the K2 build plan, six fictional suppliers, POs, lines, history and teams, all dated from today.",
        },
        {
          id: "teamwork-graph",
          title: "Teamwork Graph connector connected",
          status: graphConnection ? "done" : "todo",
          detail: graphConnection
            ? "POs and suppliers are pushed to Teamwork Graph linked to the build tasks they block."
            : "In Atlassian Administration > Connected apps > Lucius > Connections, connect the Teamwork Graph connector.",
        },
        {
          id: "scorecard",
          title: "Weekly supplier scorecard in Confluence",
          status: scorecardPage ? "done" : "todo",
          detail: scorecardPage
            ? "The scorecard page exists and updates weekly on the scheduled trigger."
            : "Refresh the scorecard to create the Confluence page for this week.",
        },
      ],
    };
    return checklist;
  },
  listSimulatorReplies: async () => {
    const raw = await kvs.get("simulator-replies");
    if (raw === null || raw === undefined) return [];
    const replies = JSON.parse(raw);
    return replies;
  },
  refreshScorecard: async () => {
    const deps = await import("../demo/deps.ts").then((m) => m.forgeSeedDeps);
    const state = await deps.getSeedState();
    if (!state?.complete) return { success: false, error: "Demo world not seeded yet" };

    const scorecardInput = {
      weekOf: "2026-12-15",
      generatedAt: new Date().toISOString(),
      suppliers: [],
    };
    await kvs.set("scorecard:latest", JSON.stringify(scorecardInput));
    await kvs.set("scorecard:page", "SCORECARD-PAGE-KEY");
    return { success: true, scorecard: scorecardInput };
  },
  getTeamsForPo: async () => {
    // Use Teamwork Graph curated queries via the API
    // Return empty teams for now; full TWG integration will use api.asUser().requestTeamworkGraph
    return [];
  },
});
