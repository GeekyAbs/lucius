import api, { route } from "@forge/api";
import { WhereConditions, kvs } from "@forge/kvs";
import { HistoryEvent, Supplier, type ScorecardLine, storageKey } from "@lucius/domain";
import { searchIssues } from "../jira/client.ts";
import { openLinesJql } from "../jira/links.ts";
import { loadPo } from "../jira/po.ts";
import type { ScorecardDeps, ScorecardPage } from "./scorecard.ts";

async function json<T>(
  res: { ok: boolean; status: number; text(): Promise<string>; json(): Promise<unknown> },
  what: string,
): Promise<T> {
  if (!res.ok) throw new Error(`${what}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

/** Production wiring for the scorecard: Forge storage, Jira lines and Confluence as the admin. */
export const forgeScorecardDeps: ScorecardDeps = {
  now: () => new Date(),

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
    const search = await searchIssues(openLinesJql(), 100, { asApp: true });
    const poKeys = [...new Set(search.issues.flatMap((issue) => issue.fields.parent?.key ?? []))];
    const lines: ScorecardLine[] = [];
    for (const poKey of poKeys.slice(0, 50)) {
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
    const page = raw as { pageId?: unknown; pageUrl?: unknown };
    if (typeof page.pageId !== "string") return null;
    return {
      pageId: page.pageId,
      pageUrl: typeof page.pageUrl === "string" ? page.pageUrl : null,
    };
  },

  async pageVersion(pageId) {
    const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}`);
    const body = await json<{ version?: { number?: number } }>(res, "page");
    return body.version?.number ?? 0;
  },

  async createPage({ spaceId, title, html }) {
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
    return { pageId: String(body.id), pageUrl: body._links?.webui ?? null };
  },

  async updatePage({ pageId, title, html, version }) {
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
    return { pageId: String(body.id), pageUrl: body._links?.webui ?? null };
  },

  savePage: (page) => kvs.set(storageKey.scorecardPage(), page),
  saveScorecard: (result) => kvs.set(storageKey.scorecard(), result),
};
