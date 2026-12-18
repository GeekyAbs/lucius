import { z } from "zod";
import { Change, ReaderResult } from "../reader/change.ts";
import { ConnectRequest } from "../connect/protocol.ts";
import { IssueKey } from "../primitives/ids.ts";
import { ReviewCard, SlipResult } from "../model/plan.ts";
import { LineSnapshot, PoProperty } from "../model/po.ts";
import { Supplier } from "../model/supplier.ts";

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
    output: z.object({ suppliers: z.int(), pos: z.int(), lines: z.int() }),
  },
} as const;

export type ResolverName = keyof typeof resolvers;
export type ResolverInput<N extends ResolverName> = z.input<(typeof resolvers)[N]["input"]>;
export type ResolverOutput<N extends ResolverName> = z.infer<(typeof resolvers)[N]["output"]>;
