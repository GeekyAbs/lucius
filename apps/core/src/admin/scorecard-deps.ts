import api, { route } from "@forge/api";
import { WhereConditions, kvs } from "@forge/kvs";
import { HistoryEvent, Supplier, storageKey, type ScorecardLine } from "@lucius/domain";
import { searchIssues } from "../jira/client.ts";
import { openLinesJql } from "../jira/links.ts";
import { loadPo } from "../jira/po.ts";
import type { ScorecardDeps, ScorecardPage } from "./scorecard.ts";

interface ForgeResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
  json(): Promise<unknown>;
}

async function json<T>(res: ForgeResponse, what: string): Promise<T> {
  if (!res.ok) throw new Error(`${what}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

const LOCK_KEY = "scorecard:lock";

/** Production wiring for the scorecard: Forge storage, Jira lines and Confluence as the admin. */
export const forgeScorecardDeps: ScorecardDeps = {
  now: () => new Date(),

  async claimLock() {
    try {
      await kvs.set(
        LOCK_KEY,
        { at: new Date().toISOString() },
        { keyPolicy: "FAIL_IF_EXISTS", ttl: { value: 5, unit: "MINUTES" } },
      );
      return true;
    } catch (error) {
      if ((await kvs.get(LOCK_KEY)) !== undefined) return false;
      throw error;
    }
  },
  releaseLock: () => kvs.delete(LOCK_KEY),

  async listSuppliers() {
    const suppliers: Supplier[] = [];
    let cursor: string | undefined;
    do {
      let query = kvs.query().where("key", WhereConditions.beginsWith("supplier:")).limit(100);
      if (cursor) query = query.cursor(cursor);
      const page = await query.getMany<unknown>();
      for (const { value } of page.results) {
        const parsed = Supplier.safeParse(value);
        if (parsed.success) suppliers.push(parsed.data);
      }
      cursor = page.nextCursor;
    } while (cursor);
    return suppliers;
  },

  async history(supplierId) {
    const raw = await kvs.get(storageKey.history(supplierId));
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((event) => HistoryEvent.safeParse(event).data ?? []);
  },

  async openLines() {
    const search = await searchIssues(openLinesJql(), 500, { asApp: true });
    // A partial scorecard is worse than an error: say so instead of saving wrong numbers.
    if (search.truncated) {
      throw new Error("Too many open PO lines to score at once. Narrow the search and retry.");
    }
    const poKeys = [...new Set(search.issues.flatMap((issue) => issue.fields.parent?.key ?? []))];
    const lines: ScorecardLine[] = [];
    for (const poKey of poKeys) {
      const loaded = await loadPo(poKey);
      if (!loaded) continue;
      for (const line of loaded.lines) {
        lines.push({
          poKey,
          supplierId: loaded.po.supplierId,
          status: line.status,
          promised: line.promised,
          predicted: line.predicted,
        });
      }
    }
    return lines;
  },

  async findSpace(key) {
    const res = await api
      .asUser()
      .requestConfluence(route`/wiki/api/v2/spaces?keys=${key}&limit=1`);
    const body = await json<{ results?: { id: string }[] }>(res, "spaces");
    const space = body.results?.[0];
    return space ? { id: space.id } : null;
  },

  async savedPage(): Promise<ScorecardPage | null> {
    const raw = await kvs.get(storageKey.scorecardPage());
    if (!raw || typeof raw !== "object") return null;
    const page = raw as { pageId?: unknown; pageUrl?: unknown; spaceKey?: unknown };
    if (typeof page.pageId !== "string" || typeof page.spaceKey !== "string") return null;
    return {
      pageId: page.pageId,
      pageUrl: typeof page.pageUrl === "string" ? page.pageUrl : null,
      spaceKey: page.spaceKey,
    };
  },

  async pageVersion(pageId) {
    const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}`);
    // Deleted or no longer visible: the caller creates a replacement instead.
    if (res.status === 404 || res.status === 403) return null;
    const body = await json<{ version?: { number?: number } }>(res, "page");
    return body.version?.number ?? 0;
  },

  async createPage({ spaceId, spaceKey, title, html }) {
    const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spaceId,
        status: "current",
        title,
        body: { representation: "storage", value: html },
      }),
    });
    const body = await json<{ id: string; _links?: { webui?: string } }>(res, "create page");
    return { pageId: String(body.id), pageUrl: body._links?.webui ?? null, spaceKey };
  },

  async updatePage({ pageId, spaceKey, title, html, version }) {
    const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: pageId,
        status: "current",
        title,
        body: { representation: "storage", value: html },
        version: { number: version + 1 },
      }),
    });
    const body = await json<{ id: string; _links?: { webui?: string } }>(res, "update page");
    return { pageId: String(body.id), pageUrl: body._links?.webui ?? null, spaceKey };
  },

  savePage: (page) =>
    page ? kvs.set(storageKey.scorecardPage(), page) : kvs.delete(storageKey.scorecardPage()),
  saveScorecard: (result) => kvs.set(storageKey.scorecard(), result),
};
