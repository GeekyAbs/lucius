import { IssueKey, LineSnapshot, PoProperty, type ReviewCard, type Supplier } from "@lucius/domain";
import type { SurveyDeps } from "../src/chase/survey.ts";
import { fakeChase } from "./fake-chase.ts";

export const po = PoProperty.parse({
  poNumber: "PO-1042",
  supplierId: "sup_jadecrest",
  currency: "USD",
  orderedOn: "2026-12-01",
});

export const line = (poKey: string, key: string, overrides: Record<string, unknown> = {}) =>
  LineSnapshot.parse({
    key,
    poKey,
    lineNo: 1,
    partNumber: "MC-400",
    description: "motor controller",
    qtyOrdered: 60,
    qtyConfirmed: null,
    uom: "ea",
    unitPrice: { amountMinor: 12000, currency: "USD" },
    promised: "2026-12-10",
    predicted: null,
    status: "pending",
    ...overrides,
  });

/** Open POs by key, each with its lines. Every PO belongs to `buyer` unless `owners` says otherwise. */
export function fakeSurvey(
  pos: Record<string, LineSnapshot[]>,
  options: { supplier?: Supplier; cards?: ReviewCard[]; owners?: Record<string, string> } = {},
) {
  const { deps: chase, world } = fakeChase(options);
  chase.openCards = async (poKey) => (options.cards ?? []).filter((card) => card.poKey === poKey);
  const deps: SurveyDeps = {
    chase,
    openPoKeys: async () => Object.keys(pos).map((key) => IssueKey.parse(key)),
    loadPo: async (key) => ({ po, lines: pos[key] ?? [] }),
    owners: async (keys) =>
      new Map(
        keys.map((key) => [key, { accountId: options.owners?.[key] ?? "buyer", name: "Priya" }]),
      ),
  };
  return { deps, world };
}
