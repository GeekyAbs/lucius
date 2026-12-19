import api from "@forge/api";
import { makeResolver } from "@forge/resolver";
import { kvs } from "@forge/kvs";
import {
  IssueKey,
  SimulatorReplyView,
  buildSetupChecklist,
  storageKey,
  type ScorecardResult,
  type SetupChecklist,
  type SimulatorReplyView as ReplyView,
  type WorkTeam,
} from "@lucius/domain";
import { forgeSeedDeps } from "../demo/deps.ts";
import { seedDemoWorld } from "../demo/seed.ts";
import { blockedBuildKeys, getIssue, request } from "../jira/client.ts";
import { loadPo } from "../jira/po.ts";
import { refreshScorecard as buildScorecard } from "./scorecard.ts";
import { forgeScorecardDeps } from "./scorecard-deps.ts";
import { teamsForPo } from "./teams.ts";

/** Resolver context carries the site's cloud id, which Teamwork Graph ARIs need. */
interface AdminContext {
  cloudId?: string;
}

/**
 * Resolvers behind the admin page (`src/admin/index.jsx`), exported as
 * `demoAdminResolver` from `src/index.ts`. Entries return the shapes declared in
 * `packages/domain/src/api/resolvers.ts` directly, except `loadDemoData`, which
 * reports its own failure so a retry message can reach the page.
 */
export const demoAdminResolver = makeResolver({
  loadDemoData: async () => {
    try {
      const result = await seedDemoWorld(forgeSeedDeps);
      return {
        success: true,
        seededOn: result.seededOn,
        suppliers: result.suppliers,
        pos: result.pos,
        lines: result.lines,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to seed demo world";
      console.error(JSON.stringify({ event: "demo-admin.seed-error", message }));
      return { success: false, error: message };
    }
  },

  getSetupChecklist: async (): Promise<SetupChecklist> => {
    const state = await forgeSeedDeps.getSeedState();
    const [graphConnection, scorecardPage] = await Promise.all([
      kvs.get(storageKey.graphConnection()),
      kvs.get(storageKey.scorecardPage()),
    ]);
    return buildSetupChecklist({
      seededOn: state?.seededOn ?? null,
      // A SeedState only exists after the loader found the Procurement desk.
      procurementDesk: state !== undefined,
      graphConnection: graphConnection !== undefined,
      scorecardPage: scorecardPage !== undefined,
    });
  },

  listSimulatorReplies: async (): Promise<ReplyView[]> => {
    const raw = await kvs.get(storageKey.simulatorReplies());
    if (raw === undefined) return [];
    const replies = SimulatorReplyView.array().safeParse(raw);
    if (!replies.success) {
      console.error(JSON.stringify({ event: "demo-admin.replies.invalid" }));
      return [];
    }
    return replies.data;
  },

  refreshScorecard: async ({
    payload,
  }: {
    payload: { spaceKey: string };
  }): Promise<ScorecardResult> => buildScorecard(forgeScorecardDeps, payload.spaceKey),

  getTeamsForPo: async ({
    payload,
    context,
  }: {
    payload: { poKey: string };
    context: AdminContext;
  }): Promise<WorkTeam[]> => {
    const poKey = IssueKey.safeParse(payload.poKey);
    if (!poKey.success) throw new Error(`${payload.poKey} is not a Jira issue key.`);
    const cloudId = context.cloudId;
    if (!cloudId) throw new Error("No cloud id in this request.");

    return teamsForPo(
      {
        cloudId,
        loadPo,
        blockedBuildKeys,
        getIssue,
        findProject: async (key) => {
          try {
            const project = await request<{ id: string | number; key: string }>(
              `/rest/api/3/project/${encodeURIComponent(key)}`,
            );
            return { id: String(project.id), key: project.key };
          } catch (error) {
            if ((error as { status?: number }).status === 404) return null;
            throw error;
          }
        },
        requestTeamworkGraph: async (query, variables) => {
          const response = await api.asUser().requestTeamworkGraph(query, variables);
          if (!response.ok) {
            throw new Error(`Teamwork Graph: ${response.status} ${await response.text()}`);
          }
          return response.json();
        },
      },
      poKey.data,
    );
  },
});
