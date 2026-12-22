import { makeResolver } from "@forge/resolver";
import { createExpediterActions, type ActionResult } from "../agent/actions.ts";
import { forgeDeps } from "../agent/deps.ts";
import { expediterStore } from "../agent/storage.ts";
import { getAsks, getState } from "../chase/store.ts";
import { forgeConnectDeps } from "../connect/deps.ts";
import { requestFromBuyer } from "../connect/request.ts";
import { getIssues, searchIssues } from "../jira/client.ts";
import { connectMarker } from "../jira/po.ts";
import { handle } from "../resolve.ts";
import { getBoard, getBuildPanel, getPoPanel, type PanelDeps } from "./views.ts";

const deps: PanelDeps = {
  search: (jql, max, properties) => searchIssues(jql, max, properties ? { properties } : {}),
  getIssues: (keys, properties) => getIssues(keys, properties ? { properties } : {}),
  getSupplier: (id) => expediterStore.getSupplier(id),
  getHistory: (id) => expediterStore.getHistory(id),
  openCards: (poKey) => expediterStore.openCards(poKey),
  marker: connectMarker,
  getChase: getState,
  getAsks,
  canEdit: (issueId) => forgeDeps.canEditIssue(issueId),
};

/** The panels decide through the agent's actions, so both follow the same rules and permissions. */
const actions = createExpediterActions(forgeDeps);

function unwrap<T>(result: ActionResult<T>): T {
  if (!result.ok) throw new Error(result.error);
  return result.data;
}
const by = (accountId: string) => ({ principal: { accountId } });

/** Behind the order panel, the build panel and the supply board: anyone who can open the issue. */
export const panelResolver = makeResolver({
  getPoPanel: handle("getPoPanel", (input) => getPoPanel(deps, input)),
  getBuildPanel: handle("getBuildPanel", (input) => getBuildPanel(deps, input)),
  getBoard: handle("getBoard", (input) => getBoard(deps, input)),

  decideReviewCard: handle("decideReviewCard", async (input, { accountId }) =>
    unwrap(
      await actions.confirmReviewCard(
        {
          cardId: input.id,
          decision: input.decision,
          confirmDecision: true,
          ...(input.decision === "corrected" ? { value: JSON.stringify(input.change.value) } : {}),
          ...(input.decision === "dismissed" ? {} : { lineKeys: input.lineKeys }),
        },
        by(accountId),
      ),
    ),
  ),
  decideAsk: handle("decideAsk", async (input, { accountId }) =>
    unwrap(await actions.decideBuildAsk({ ...input, confirmDecision: true }, by(accountId))),
  ),
  chaseSupplier: handle("chaseSupplier", async ({ request, ...input }, { accountId }) =>
    unwrap(
      await actions.chasePo(
        {
          ...input,
          confirmPublicComment: true,
          ...(request && {
            request: request.kind,
            ...("askFor" in request && { askFor: request.askFor }),
            ...("qty" in request && { quantity: request.qty }),
          }),
        },
        by(accountId),
      ),
    ),
  ),
  reportDelivery: handle("reportDelivery", async (input, { accountId }) =>
    unwrap(await actions.reportDelivery({ ...input, confirmPublicComment: true }, by(accountId))),
  ),
  requestConnect: handle("requestConnect", (input) =>
    requestFromBuyer(
      {
        ...forgeConnectDeps,
        loadPo: (poKey) => forgeDeps.loadPo(poKey),
        canEdit: async (poKey) => forgeDeps.canEditIssue((await forgeDeps.getIssue(poKey)).id),
      },
      input,
    ),
  ),
});
