import { kvs } from "@forge/kvs";
import { HistoryEvent, ReviewCard, Supplier, storageKey, type SupplierId } from "@lucius/domain";

/**
 * Core's Forge storage: suppliers, history and review cards (`packages/domain/src/keys.ts`).
 * The agent runs in the same app as the reader, so it reads the same records. Values are
 * parsed; a record that fails is logged and treated as missing.
 */
export interface ExpediterStore {
  getSupplier(id: SupplierId): Promise<Supplier | undefined>;
  getHistory(id: SupplierId): Promise<HistoryEvent[]>;
  getReviewCard(id: string): Promise<ReviewCard | undefined>;
  saveReviewCard(card: ReviewCard): Promise<void>;
}

async function read<T>(
  schema: { safeParse(value: unknown): { success: boolean; data?: T } },
  key: string,
): Promise<T | undefined> {
  const raw = await kvs.get(key);
  if (raw === undefined) return undefined;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) console.error(JSON.stringify({ event: "expediter.store.invalid", key }));
  return parsed.data;
}

export const expediterStore: ExpediterStore = {
  getSupplier: (id) => read(Supplier, storageKey.supplier(id)),
  getReviewCard: (id) => read(ReviewCard, storageKey.reviewCard(id)),
  async getHistory(id) {
    const key = storageKey.history(id);
    const raw = await kvs.get(key);
    if (raw === undefined) return [];
    if (!Array.isArray(raw)) {
      console.error(JSON.stringify({ event: "expediter.store.invalid", key }));
      return [];
    }
    // One bad event must not hide the rest.
    const events = raw.flatMap((event) => HistoryEvent.safeParse(event).data ?? []);
    if (events.length < raw.length) {
      console.error(JSON.stringify({ event: "expediter.store.invalid", key }));
    }
    return events;
  },
  async saveReviewCard(card) {
    await kvs.set(storageKey.reviewCard(card.id), card);
  },
};
