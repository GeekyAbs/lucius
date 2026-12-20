import { kvs } from "@forge/kvs";
import { ConnectResult, connectComment, looksRisky, storageKey } from "@lucius/domain";
import { addComment, listPos, readSupplierDirectory } from "../jira.ts";
import { searchExa } from "../providers/exa.ts";
import { getSettings } from "../settings.ts";

const DONE_TTL = { ttl: { unit: "DAYS", value: 2 } } as const;
const LOCK_TTL = { ttl: { unit: "HOURS", value: 1 } } as const;
const SENT_TTL = { ttl: { unit: "DAYS", value: 30 } } as const;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Hourly: searches near each supplier's country and comments on the POs it
 * affects when the news looks like a supply-chain risk.
 *
 * Supplier records live in core's app storage, which Connect cannot read, so
 * core mirrors them into the `lucius.suppliers` project property
 * (docs/connect-protocol.md). Without it the radar does nothing.
 */
export async function runRadar(): Promise<void> {
  const settings = await getSettings();
  const project = settings.procurementProjectKey;
  if (!settings.features.radar || !project) return;

  const suppliers = await readSupplierDirectory(project);
  if (suppliers.length === 0) {
    console.log(JSON.stringify({ radar: "no supplier directory", project }));
    return;
  }

  const pos = await listPos(project);
  const bySupplier = new Map<string, string[]>();
  for (const { key, po } of pos) {
    bySupplier.set(po.supplierId, [...(bySupplier.get(po.supplierId) ?? []), key]);
  }

  const today = new Date().toISOString().slice(0, 10);
  const since = new Date(Date.now() - WEEK_MS).toISOString();

  for (const supplier of suppliers) {
    const poKeys = bySupplier.get(supplier.id) ?? [];
    if (poKeys.length === 0) continue;

    const seenKey = storageKey.radar(supplier.id, today);
    if ((await kvs.get(seenKey)) !== undefined) continue;
    try {
      // Claim the day before searching, so overlapping runs do not both alert.
      await kvs.set(
        seenKey,
        { state: "running", at: new Date().toISOString() },
        {
          keyPolicy: "FAIL_IF_EXISTS",
          ...LOCK_TTL,
        },
      );
    } catch (err) {
      // A claim conflict is expected; a real storage error is not, and must be visible.
      if ((await kvs.get(seenKey)) === undefined) {
        console.error(JSON.stringify({ radar: supplier.id, claim: String(err) }));
      }
      continue;
    }

    try {
      const query = `news this week: port congestion, customs delays, strikes or factory shutdowns affecting suppliers in ${supplier.country}`;
      const results = await searchExa(query, supplier.country, since);

      // The search covers a week but the marker is per day: do not alert the same
      // article every day.
      const sentKey = `radar-sent:${supplier.id}`;
      const sent = new Set(((await kvs.get(sentKey)) as string[] | undefined) ?? []);
      const fresh = results.filter((r) => !sent.has(r.url));
      const texts = fresh.flatMap((r) => [r.title ?? "", ...(r.highlights ?? []), r.text ?? ""]);

      if (fresh.length > 0 && looksRisky(texts)) {
        const summary = `Risk radar near ${supplier.name} (${supplier.country}): ${fresh
          .slice(0, 3)
          .map((r) => (r.title ? `${r.title} (${r.url})` : r.url))
          .join("; ")}`;
        const result = ConnectResult.parse({
          requestId: null,
          source: "radar",
          changes: [],
          transcriptUrl: null,
        });
        for (const poKey of poKeys) {
          // A retry after a failed comment must not comment on the earlier POs again.
          const commented = `radar-commented:${supplier.id}:${today}:${poKey}`;
          if ((await kvs.get(commented)) !== undefined) continue;
          await addComment(poKey, connectComment(summary, result));
          await kvs.set(commented, true, DONE_TTL);
        }
        await kvs.set(sentKey, [...sent, ...fresh.map((r) => r.url)], SENT_TTL);
      }
      await kvs.set(
        seenKey,
        { state: "done", at: new Date().toISOString(), urls: results.map((r) => r.url) },
        DONE_TTL,
      );
    } catch (err) {
      // Do not suppress tomorrow's alert because today's search or comment failed.
      await kvs.delete(seenKey);
      console.error(JSON.stringify({ radar: supplier.id, error: String(err) }));
    }
  }
}
