import { WhereConditions, kvs } from "@forge/kvs";
import { HistoryEvent, ReviewCard, Supplier, storageKey, type SupplierId } from "@lucius/domain";

/**
 * Core's Forge storage: suppliers, history and review cards (`packages/domain/src/keys.ts`).
 * The agent runs in the same app as the reader, so it reads the same records. Values are
 * parsed; a record that fails is logged and treated as missing.
 */
export interface ExpediterStore {
  getSupplier(id: SupplierId): Promise<Supplier | undefined>;
  listSuppliers(): Promise<Supplier[]>;
  saveSupplier(supplier: Supplier): Promise<void>;
  getHistory(id: SupplierId): Promise<HistoryEvent[]>;
  /** Reads the latest history and writes it back changed, or not at all when `change` returns it as is. */
  updateHistory(
    id: SupplierId,
    change: (latest: readonly HistoryEvent[]) => readonly HistoryEvent[],
  ): Promise<void>;
  getReviewCard(id: string): Promise<ReviewCard | undefined>;
  saveReviewCard(card: ReviewCard): Promise<void>;
  /** Open cards raised on one PO, oldest first. */
  openCards(poKey: string): Promise<ReviewCard[]>;
}

export async function read<T>(
  schema: { safeParse(value: unknown): { success: boolean; data?: T } },
  key: string,
): Promise<T | undefined> {
  const raw = await kvs.get(key);
  if (raw === undefined) return undefined;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) console.error(JSON.stringify({ event: "expediter.store.invalid", key }));
  return parsed.data;
}

/** Every valid record under a key prefix; a broken one is logged and skipped. */
export async function readAll<T>(
  schema: { safeParse(value: unknown): { data?: T } },
  prefix: string,
): Promise<T[]> {
  const found: T[] = [];
  let cursor: string | undefined;
  do {
    let query = kvs.query().where("key", WhereConditions.beginsWith(prefix)).limit(100);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany<unknown>();
    for (const { key, value } of page.results) {
      const { data } = schema.safeParse(value);
      if (data === undefined)
        console.error(JSON.stringify({ event: "expediter.store.invalid", key }));
      else found.push(data);
    }
    cursor = page.nextCursor;
  } while (cursor);
  return found;
}

export const expediterStore: ExpediterStore = {
  getSupplier: (id) => read(Supplier, storageKey.supplier(id)),
  listSuppliers: () => readAll(Supplier, "supplier:"),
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
  async saveSupplier(supplier) {
    await kvs.set(storageKey.supplier(supplier.id), supplier);
  },
  // Forge storage has no compare-and-set on a value; reading right before the write keeps the gap small.
  async updateHistory(id, change) {
    const latest = await expediterStore.getHistory(id);
    const next = change(latest);
    if (next !== latest) await kvs.set(storageKey.history(id), next);
  },
  async saveReviewCard(card) {
    await kvs.set(storageKey.reviewCard(card.id), card);
  },
  async openCards(poKey) {
    const all = await readAll(ReviewCard, storageKey.reviewCardsOf(poKey));
    const cards = all.filter(({ status }) => status === "open");
    return cards.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },
};
