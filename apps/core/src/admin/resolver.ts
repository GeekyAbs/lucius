import api from "@forge/api";
import { makeResolver, type Request } from "@forge/resolver";
import {
  IsoDate,
  PROCUREMENT_KEY,
  resolvers,
  setupChecks,
  type ResolverInput,
  type ResolverName,
  type ResolverOutput,
} from "@lucius/domain";
import { findServiceDesk, forgeSeedDeps, getSeedState } from "../demo/deps.ts";
import { demoLoaded, seedWorld, simulatorReplies } from "../demo/seed.ts";
import { forgeGraphDeps } from "../graph/deps.ts";
import { syncGraph } from "../graph/sync.ts";
import { teamsForPo } from "../graph/teams.ts";
import { searchIssues } from "../jira/client.ts";
import { issuesByKeysJql } from "../jira/links.ts";
import { loadPo } from "../jira/po.ts";
import { forgeScorecardDeps, getScorecardPage, listSpaces } from "../scorecard/deps.ts";
import { publishScorecard } from "../scorecard/publish.ts";

interface Caller {
  accountId: string;
  cloudId: string;
}

/** A resolver that checks its payload against the contract in `@lucius/domain` before it runs. */
const handle =
  <N extends ResolverName>(
    name: N,
    run: (
      input: ReturnType<(typeof resolvers)[N]["input"]["parse"]>,
      caller: Caller,
    ) => Promise<ResolverOutput<N>>,
  ) =>
  ({ payload, context }: Request<ResolverInput<N>>): Promise<ResolverOutput<N>> =>
    run(
      resolvers[name].input.parse(payload ?? {}) as ReturnType<
        (typeof resolvers)[N]["input"]["parse"]
      >,
      context as unknown as Caller,
    );

/** Behind the admin page, `src/frontend/index.tsx`. Only Jira admins can open it. */
export const adminResolver = makeResolver({
  seedWorld: handle("seedWorld", (_, { accountId }) => seedWorld(forgeSeedDeps(accountId))),

  getSetupChecks: handle("getSetupChecks", async () => {
    const [desk, state, connectionId, page] = await Promise.all([
      findServiceDesk(PROCUREMENT_KEY),
      getSeedState(),
      forgeGraphDeps.connectionId(),
      getScorecardPage(),
    ]);
    return setupChecks({
      procurement: desk !== null,
      demoData: demoLoaded(state),
      graph: connectionId !== null,
      scorecard: page !== undefined,
    });
  }),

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
