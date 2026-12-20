import api from "@forge/api";
import { makeResolver } from "@forge/resolver";
import { IsoDate, PROCUREMENT_KEY, setupChecks } from "@lucius/domain";
import { expediterStore } from "../agent/storage.ts";
import { findServiceDesk, forgeSeedDeps, getSeedState } from "../demo/deps.ts";
import { demoLoaded, seedWorld, simulatorReplies } from "../demo/seed.ts";
import { forgeGraphDeps } from "../graph/deps.ts";
import { syncGraph } from "../graph/sync.ts";
import { teamsForPo } from "../graph/teams.ts";
import { searchIssues } from "../jira/client.ts";
import { issuesByKeysJql } from "../jira/links.ts";
import { loadPo } from "../jira/po.ts";
import { logFailure } from "../log.ts";
import { panelsShown, showPanels } from "../panels/pin.ts";
import { handle } from "../resolve.ts";
import { forgeScorecardDeps, getScorecardPage, listSpaces } from "../scorecard/deps.ts";
import { publishScorecard } from "../scorecard/publish.ts";
import { simulateReply } from "../triggers/comment.ts";

/** Behind the admin page, `src/frontend/index.tsx`. Only Jira admins can open it. */
export const adminResolver = makeResolver({
  seedWorld: handle("seedWorld", (_, { accountId }) => seedWorld(forgeSeedDeps(accountId))),

  getSetupChecks: handle("getSetupChecks", async () => {
    const [desk, state, connectionId, page, panels] = await Promise.all([
      findServiceDesk(PROCUREMENT_KEY),
      getSeedState(),
      forgeGraphDeps.connectionId(),
      getScorecardPage(),
      // Without both spaces there is nothing to pin yet.
      panelsShown().catch(() => false),
    ]);
    return setupChecks({
      procurement: desk !== null,
      demoData: demoLoaded(state),
      panels,
      graph: connectionId !== null,
      scorecard: page !== undefined,
    });
  }),

  showPanels: handle("showPanels", () => showPanels()),

  listSuppliers: handle("listSuppliers", () => expediterStore.listSuppliers()),

  saveSupplier: handle("saveSupplier", async (supplier) => {
    await expediterStore.saveSupplier(supplier);
    // Connect's radar reads the copy on the space; without a service space there is none to keep.
    await forgeSeedDeps("")
      .mirrorSuppliers(PROCUREMENT_KEY)
      .catch((error: unknown) => logFailure("admin.mirror_failed", supplier.id, error));
    return supplier;
  }),

  simulateReply: handle("simulateReply", ({ poKey, text }) => simulateReply(poKey, text)),

  listSimulatorReplies: handle("listSimulatorReplies", async () =>
    simulatorReplies(await getSeedState(), IsoDate.parse(new Date().toISOString().slice(0, 10))),
  ),

  getScorecard: handle("getScorecard", async () => {
    const [spaces, page = null] = await Promise.all([listSpaces(), getScorecardPage()]);
    return { spaces, page };
  }),

  publishScorecard: handle("publishScorecard", ({ spaceKey }) =>
    publishScorecard(forgeScorecardDeps, spaceKey),
  ),

  syncGraph: handle("syncGraph", async () => ({ pushed: await syncGraph(forgeGraphDeps) })),

  getTeamsForPo: handle("getTeamsForPo", ({ poKey }, { cloudId }) =>
    teamsForPo(
      {
        cloudId,
        async lineKeys(key) {
          const loaded = await loadPo(key);
          if (!loaded) throw new Error(`${key} is not a Lucius purchase order.`);
          return loaded.lines.map((line) => line.key);
        },
        fetchIssues: async (keys) =>
          keys.length > 0 ? (await searchIssues(issuesByKeysJql(keys), keys.length)).issues : [],
        async query(query, variables) {
          const response = await api.asUser().requestTeamworkGraph(query, variables);
          if (!response.ok) throw new Error(`Teamwork Graph answered ${response.status}.`);
          return response.json();
        },
      },
      poKey,
    ),
  ),
});
