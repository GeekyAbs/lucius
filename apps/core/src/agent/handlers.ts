import { createExpediterActions } from "./actions.ts";
import { forgeDeps } from "./deps.ts";

/** Manifest entry points. Keep these names in sync with rovo action `function` keys. */
const actions = createExpediterActions(forgeDeps);

export const listAtRiskBuilds = actions.listAtRiskBuilds;
export const explainSlip = actions.explainSlip;
export const chasePo = actions.chasePo;
export const confirmReviewCard = actions.confirmReviewCard;
export const decideBuildAsk = actions.decideBuildAsk;
export const setChaseAutonomy = actions.setChaseAutonomy;
export const reportDelivery = actions.reportDelivery;
export const needsMe = actions.needsMe;
export const supplierProfile = actions.supplierProfile;
