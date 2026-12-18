import { kvs } from "@forge/kvs";
import { HistoryEvent, ReviewCard, Supplier, storageKey, type SupplierId } from "@lucius/domain";

/**
 * The core store the reader fills, read by the Expediter.
 *
 * Both apps run on the same site, so the agent sees the same supplier,
 * history and review-card records as the reader. Values are parsed, never
 * trusted: storage is shared and can be edited by other code.
 */
export interface ExpediterStore {
  getSupplier(id: SupplierId): Promise<Supplier | undefined>;
  getHistory(id: SupplierId): Promise<HistoryEvent[]>;
  getReviewCard(id: string): Promise<ReviewCard | undefined>;
  saveReviewCard(card: ReviewCard): Promise<void>;
}

export const expediterStore: ExpediterStore = {
  async getSupplier(id) {
    const parsed = Supplier.safeParse(await kvs.get(storageKey.supplier(id)));
    return parsed.success ? parsed.data : undefined;
  },

  async getHistory(id) {
    const raw = await kvs.get(storageKey.history(id));
    if (!Array.isArray(raw)) return [];
    return raw
      .map((event) => HistoryEvent.safeParse(event))
      .filter((event) => event.success)
      .map((event) => event.data);
  },

  async getReviewCard(id) {
    const parsed = ReviewCard.safeParse(await kvs.get(storageKey.reviewCard(id)));
    return parsed.success ? parsed.data : undefined;
  },

  async saveReviewCard(card) {
    await kvs.set(storageKey.reviewCard(card.id), card);
  },
};
