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
  connectHandled: (requestId: string) => `connect-handled:${requestId}`,
  call: (callId: string) => `call:${callId}`,
  contactCalls: (phone: string) => `contact-calls:${phone}`,
  webhook: (event: string, callId: string) => `webhook:${event}:${callId}`,
  radar: (supplierId: string, day: string) => `radar:${supplierId}:${day}`,
} as const;
