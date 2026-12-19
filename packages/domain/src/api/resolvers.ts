import { z } from "zod";
import { Change, ReaderResult } from "../reader/change.ts";
import { ConnectRequest } from "../connect/protocol.ts";
import { IsoDate, IssueKey } from "../primitives/ids.ts";
import { ReviewCard, SlipResult } from "../model/plan.ts";
import { LineSnapshot, PoProperty } from "../model/po.ts";
import { Supplier } from "../model/supplier.ts";
import { WorkTeam } from "../model/team.ts";
import { SetupChecklist } from "../model/setup.ts";
import { ScorecardResult } from "../model/scorecard.ts";
import { SimulatorReplyView } from "../model/demo.ts";

export const PoView = z.object({
  key: IssueKey,
  po: PoProperty,
  supplier: Supplier,
  lines: z.array(LineSnapshot),
  /** Teams behind the work these PO lines block, as Teamwork Graph knows them. */
  teams: z.array(WorkTeam).default([]),
});
export type PoView = z.infer<typeof PoView>;

const cardId = { id: z.string().min(1) };

/** Custom UI `invoke` names, each with the payload it takes and what it returns. */
export const resolvers = {
  getPoPanel: {
    input: z.object({ poKey: IssueKey }),
    output: PoView.extend({ cards: z.array(ReviewCard), connectInstalled: z.boolean() }),
  },
  getSlipChain: { input: z.object({ lineKey: IssueKey }), output: SlipResult.nullable() },
  listReviewCards: { input: z.object({ poKey: IssueKey.nullable() }), output: z.array(ReviewCard) },
  decideReviewCard: {
    input: z.discriminatedUnion("decision", [
      z.object({ ...cardId, decision: z.literal("confirmed") }),
      z.object({ ...cardId, decision: z.literal("dismissed") }),
      z.object({ ...cardId, decision: z.literal("corrected"), change: Change }),
    ]),
    output: ReviewCard,
  },
  listSuppliers: { input: z.object({}), output: z.array(Supplier) },
  saveSupplier: { input: Supplier, output: Supplier },
  requestConnect: {
    input: ConnectRequest.pick({ kind: true, lineKeys: true, reason: true }).extend({
      poKey: IssueKey,
    }),
    output: ConnectRequest,
  },
  simulateReply: {
    input: z.object({ poKey: IssueKey, text: z.string().min(1) }),
    output: ReaderResult,
  },
  seedWorld: {
    input: z.object({}),
    output: z.object({
      suppliers: z.int(),
      pos: z.int(),
      lines: z.int(),
      seededOn: IsoDate,
    }),
  },
  /** Admin checklist: setup steps on this site and whether each is done. */
  getSetupChecklist: { input: z.object({}), output: SetupChecklist },
  /** Simulator reply library, with the request key of each reply's PO when the demo is seeded. */
  listSimulatorReplies: { input: z.object({}), output: z.array(SimulatorReplyView) },
  /** Builds the weekly scorecard and creates or updates its Confluence page in `spaceKey`. */
  refreshScorecard: {
    input: z.object({ spaceKey: z.string().min(1) }),
    output: ScorecardResult,
  },
  /** Teams behind the build work blocked by one PO's lines, enriched with their Teamwork Graph spaces. */
  getTeamsForPo: { input: z.object({ poKey: IssueKey }), output: z.array(WorkTeam) },
} as const;

export type ResolverName = keyof typeof resolvers;
export type ResolverInput<N extends ResolverName> = z.input<(typeof resolvers)[N]["input"]>;
export type ResolverOutput<N extends ResolverName> = z.infer<(typeof resolvers)[N]["output"]>;
