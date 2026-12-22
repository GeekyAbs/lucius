import {
  chaseDecision,
  linesOf,
  type ChaseDecision,
  type ChaseState,
  type IssueKey,
  type LineSnapshot,
  type PoProperty,
  type ReviewCard,
  type Supplier,
} from "@lucius/domain";
import type { Owner } from "../jira/owners.ts";
import type { ChaseDeps } from "./deps.ts";

export interface SurveyDeps {
  chase: ChaseDeps;
  openPoKeys(): Promise<IssueKey[]>;
  loadPo(poKey: string): Promise<{ po: PoProperty; lines: LineSnapshot[] } | null>;
  owners(poKeys: readonly string[]): Promise<Map<string, Owner>>;
}

export interface SurveyedPo {
  poKey: IssueKey;
  po: PoProperty;
  lines: LineSnapshot[];
  supplier: Supplier | null;
  state: ChaseState;
  cards: ReviewCard[];
  decision: ChaseDecision;
}

/** Where one PO stands with its supplier, or null when it is not a Lucius PO. */
export async function surveyPo(deps: SurveyDeps, poKey: IssueKey): Promise<SurveyedPo | null> {
  const loaded = await deps.loadPo(poKey);
  if (!loaded) return null;
  const { po, lines } = loaded;
  const [supplier = null, state, cards] = await Promise.all([
    deps.chase.getSupplier(po.supplierId),
    deps.chase.getState(poKey),
    deps.chase.openCards(poKey),
  ]);
  const decision = chaseDecision({
    lines,
    state,
    supplier,
    orderedOn: po.orderedOn,
    heldLines: new Set(cards.flatMap(({ change }) => linesOf(change))),
    now: deps.chase.now(),
  });
  return {
    poKey,
    po,
    lines,
    supplier,
    state,
    cards,
    decision,
  };
}
