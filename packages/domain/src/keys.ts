import type { SupplierId } from "./primitives/ids.ts";

/** Entity property keys. `request` and `po` sit on the PO request, `line` on each line, `connect` on the Procurement project. */
export const PROPERTY = {
  po: "lucius.po",
  line: "lucius.line",
  request: "lucius.request",
  connect: "lucius.connect",
  /** Supplier directory core mirrors for Connect (radar needs locations). */
  suppliers: "lucius.suppliers",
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
  /** `ChaseState` of one PO. */
  chase: (poKey: string) => `chase:${poKey}`,
  /** Claimed before a chase goes out, named by the chase before it, so two runs cannot both send. */
  chaseSlot: (poKey: string, previous: string | null) =>
    `chase-slot:${poKey}:${previous ?? "first"}`,
  /** Claimed when the buyer is told a supplier went quiet, named by the last chase. */
  gaveUp: (poKey: string, lastChasedAt: string | null) => `gave-up:${poKey}:${lastChasedAt}`,
  digest: (date: string, accountId: string) => `digest:${date}:${accountId}`,
  /** `BuildAsk` for one line; a newer move of the build replaces it. */
  ask: (poKey: string, lineKey: string) => `ask:${poKey}:${lineKey}`,
  asksOf: (poKey: string) => `ask:${poKey}:`,
  /** `ItemDelay` of one build item. */
  itemDelay: (key: string) => `item-delay:${key}`,
  /** Claimed per Jira changelog entry, so a repeated event asks once. */
  planChange: (changelogId: string) => `plan-change:${changelogId}`,
  /** The line behind a confirm link. */
  confirm: (token: string) => `confirm:${token}`,
  confirmUsed: (token: string) => `confirm-used:${token}`,
  connectHandled: (requestId: string) => `connect-handled:${requestId}`,
  contactCalls: (phone: string) =>
    // Forge storage keys allow no "+", so keep the E.164 digits only.
    `contact-calls:${phone.replace(/\D/g, "")}`,
  /** How often a tracking request has been tried, so an outage cannot eat the monthly quota. */
  trackAttempts: (requestId: string) => `track-attempts:${requestId}`,
  radar: (supplierId: SupplierId, day: string) => `radar:${supplierId}:${day}`,
  /** Article urls the radar has already read for this supplier. */
  radarRead: (supplierId: SupplierId) => `radar-read:${supplierId}`,
  radarCommented: (supplierId: SupplierId, day: string, poKey: string) =>
    `radar-commented:${supplierId}:${day}:${poKey}`,
  seedState: () => "seed:state",
  seedLock: () => "seed:lock",
  scorecardPage: () => "scorecard:page",
  /** Held while the weekly run writes its page, so two runs cannot both create one. */
  scorecardRun: () => "scorecard:run",
  /** The Teamwork Graph connection an admin made, which every push has to name. */
  graphConnection: () => "graph:connection",
} as const;

/** Review card ids name the PO and the reply they came from, so cards list by PO. */
export const reviewCardId = (poKey: string, commentId: string, n: number) =>
  `${poKey}:${commentId}:${n}`;
