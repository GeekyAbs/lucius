import { z } from "zod";
import { Change, ReaderResult } from "../reader/change.ts";
import { ConnectCapability, ConnectRequest } from "../connect/protocol.ts";
import { ProjectKey } from "../connect/settings.ts";
import { IsoDateTime, IssueKey, SupplierId } from "../primitives/ids.ts";
import { BuildAsk } from "../model/ask.ts";
import { ReviewCard } from "../model/plan.ts";
import { Dispute, PoProperty } from "../model/po.ts";
import { SupplierRequest } from "../model/request.ts";
import { Part, WorkItem } from "../model/risk.ts";
import { Autonomy, Supplier } from "../model/supplier.ts";
import { WorkTeam } from "../model/team.ts";
import { SetupCheck } from "../model/setup.ts";
import { ScorecardPage } from "../model/scorecard.ts";
import { SeedProgress, SimulatorReplyView } from "../model/demo.ts";

/** A supplier as the board lists it. */
export const SupplierRow = z.object({
  id: SupplierId,
  name: z.string(),
  country: z.string(),
  autonomy: Autonomy,
  typicalReplyHours: z.number(),
  openLines: z.int(),
  lateLines: z.int(),
  /** Usual days between promise and delivery; null without enough deliveries. */
  drift: z.object({ days: z.int(), samples: z.int() }).nullable(),
});
export type SupplierRow = z.infer<typeof SupplierRow>;

/** What a buyer still has to settle. */
const decisions = { cards: z.array(ReviewCard), asks: z.array(BuildAsk) };
const cardId = { id: z.string().min(1) };
/** The lines a buyer picked, when the supplier named none. */
const pickedLines = { lineKeys: z.array(IssueKey).optional() };

/** UI `invoke` names, each with the payload it takes and what it returns. */
export const resolvers = {
  getPoPanel: {
    input: z.object({ poKey: IssueKey }),
    output: z.object({
      key: IssueKey,
      po: PoProperty,
      supplier: Supplier.nullable(),
      parts: z.array(Part),
      ...decisions,
      chase: z.object({ lastChasedAt: IsoDateTime.nullable(), unanswered: z.int() }),
      /** What Lucius Connect can do here; null when it is not installed. */
      connect: z.array(ConnectCapability).nullable(),
      /** Suppliers Connect could ask for a quote. */
      alternates: z.array(z.string()),
      /** Whether this person may decide and contact the supplier. */
      canEdit: z.boolean(),
    }),
  },
  /** The parts one piece of build work waits on, worst first. `item` is null when it cannot be read. */
  getBuildPanel: {
    input: z.object({ issueKey: IssueKey }),
    output: z.object({
      item: WorkItem.nullable(),
      parts: z.array(Part),
      truncated: z.boolean(),
    }),
  },
  /** Every open line the person can see, in one service space or on the whole site. */
  getBoard: {
    input: z.object({ projectKey: ProjectKey.nullable() }),
    output: z.object({
      parts: z.array(Part),
      ...decisions,
      suppliers: z.array(SupplierRow),
      truncated: z.boolean(),
    }),
  },
  decideReviewCard: {
    input: z.discriminatedUnion("decision", [
      z.object({ ...cardId, decision: z.literal("confirmed"), ...pickedLines }),
      z.object({ ...cardId, decision: z.literal("dismissed") }),
      z.object({ ...cardId, decision: z.literal("corrected"), change: Change, ...pickedLines }),
    ]),
    output: ReviewCard,
  },
  decideAsk: {
    input: z.object({ lineKey: IssueKey, decision: z.enum(["send", "dismiss"]) }),
    output: BuildAsk,
  },
  /** Emails the supplier about these lines, at most once a day per order. */
  chaseSupplier: {
    input: z.object({
      poKey: IssueKey,
      lineKeys: z.array(IssueKey).min(1),
      reason: z.string().max(200).optional(),
      request: SupplierRequest.optional(),
    }),
    output: z.object({ commentId: z.string() }),
  },
  /** Marks a line disputed and asks the supplier for the rest, unless the order was emailed today. */
  reportDelivery: {
    input: z.object({ lineKey: IssueKey }).extend(Dispute.omit({ on: true }).shape),
    output: z.object({ asked: z.enum(["now", "later", "unsure"]) }),
  },
  requestConnect: {
    // A tracking check needs the supplier's number, so only a reply asks for one.
    input: ConnectRequest.pick({ lineKeys: true, reason: true }).extend({
      poKey: IssueKey,
      kind: z.enum(["call", "quote"]),
    }),
    output: ConnectRequest,
  },
  listSuppliers: { input: z.object({}), output: z.array(Supplier) },
  saveSupplier: { input: Supplier, output: Supplier },
  /** Plays the supplier: the text goes through the same reader and rules as a real email. */
  simulateReply: {
    input: z.object({ poKey: IssueKey, text: z.string().min(1).max(5000) }),
    output: ReaderResult,
  },
  /** Shows the order and build panels on every work item in the spaces Lucius uses. */
  showPanels: { input: z.object({}), output: z.object({ spaces: z.array(z.string()) }) },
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
