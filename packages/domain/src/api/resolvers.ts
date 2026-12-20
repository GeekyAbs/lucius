import { z } from "zod";
import { Change, ReaderResult } from "../reader/change.ts";
import { ConnectRequest } from "../connect/protocol.ts";
import { IssueKey } from "../primitives/ids.ts";
import { ReviewCard, SlipResult } from "../model/plan.ts";
import { LineSnapshot, PoProperty } from "../model/po.ts";
import { Supplier } from "../model/supplier.ts";
import { WorkTeam } from "../model/team.ts";
import { SetupCheck } from "../model/setup.ts";
import { ScorecardPage } from "../model/scorecard.ts";
import { SeedProgress, SimulatorReplyView } from "../model/demo.ts";

export const PoView = z.object({
  key: IssueKey,
  po: PoProperty,
  supplier: Supplier,
  lines: z.array(LineSnapshot),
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
    // A tracking check needs the supplier's number, so only a reply asks for one.
    input: ConnectRequest.pick({ lineKeys: true, reason: true }).extend({
      poKey: IssueKey,
      kind: z.enum(["call", "quote"]),
    }),
    output: ConnectRequest,
  },
  simulateReply: {
    input: z.object({ poKey: IssueKey, text: z.string().min(1) }),
    output: ReaderResult,
  },
  /** Loads the demo world a slice at a time; call again until `done`. */
  seedWorld: { input: z.object({}), output: SeedProgress },
  getSetupChecks: { input: z.object({}), output: z.array(SetupCheck) },
  listSimulatorReplies: { input: z.object({}), output: z.array(SimulatorReplyView) },
  /** Confluence spaces the scorecard can go into, and the page published last. */
  getScorecard: {
    input: z.object({}),
    output: z.object({
      spaces: z.array(z.object({ key: z.string(), name: z.string() })),
      page: ScorecardPage.nullable(),
    }),
  },
  publishScorecard: { input: z.object({ spaceKey: z.string().min(1) }), output: ScorecardPage },
  /** Pushes POs and suppliers to Teamwork Graph now; null when no admin has connected it. */
  syncGraph: { input: z.object({}), output: z.object({ pushed: z.int().nullable() }) },
  /** Teams behind the build work one PO's lines block, with their Teamwork Graph spaces. */
  getTeamsForPo: { input: z.object({ poKey: IssueKey }), output: z.array(WorkTeam) },
} as const;

export type ResolverName = keyof typeof resolvers;
export type ResolverInput<N extends ResolverName> = z.input<(typeof resolvers)[N]["input"]>;
export type ResolverOutput<N extends ResolverName> = z.infer<(typeof resolvers)[N]["output"]>;
