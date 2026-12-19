import type { SupplierId } from "./primitives/ids.ts";

/** Entity property keys. `request` and `po` sit on the PO request, `line` on each line, `connect` on the Procurement project. */
export const PROPERTY = {
  po: "lucius.po",
  line: "lucius.line",
  request: "lucius.request",
  connect: "lucius.connect",
} as const;

/** Forge storage keys. */
export const storageKey = {
  supplier: (id: SupplierId) => `supplier:${id}`,
  history: (id: SupplierId) => `history:${id}`,
  reviewCard: (id: string) => `card:${id}`,
  /** Prefix of every card raised on one PO, for a `beginsWith` query. */
  reviewCardsOf: (poKey: string) => `card:${poKey}:`,
  /** Set once a supplier reply has been decided, so a retried trigger does not apply it twice. */
  replyHandled: (commentId: string) => `reply-handled:${commentId}`,
  connectHandled: (requestId: string) => `connect-handled:${requestId}`,
  demoTeams: () => "demo:teams",
  seedState: () => "seed:state",
  scorecard: () => "scorecard:latest",
  scorecardPage: () => "scorecard:page",
  graphConnection: () => "graph:connection",
} as const;

/** Review card ids name the PO and the reply they came from, so cards list by PO. */
export const reviewCardId = (poKey: string, commentId: string, n: number) =>
  `${poKey}:${commentId}:${n}`;
