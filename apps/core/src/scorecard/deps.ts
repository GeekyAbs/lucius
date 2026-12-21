import api, { assumeTrustedRoute } from "@forge/api";
import { kvs } from "@forge/kvs";
import { ScorecardPage, storageKey } from "@lucius/domain";
import { expediterStore, read } from "../agent/storage.ts";
import { inBatches } from "../batch.ts";
import { surveyDeps } from "../chase/survey-deps.ts";
import type { ScorecardDeps } from "./publish.ts";

type Confluence = <T>(path: string, init?: { method: string; body: unknown }) => Promise<T>;

async function send<T>(
  client: Pick<ReturnType<typeof api.asUser>, "requestConfluence">,
  path: string,
  init?: { method: string; body: unknown },
): Promise<T> {
  const response = await client.requestConfluence(assumeTrustedRoute(path), {
    method: init?.method ?? "GET",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    ...(init && { body: JSON.stringify(init.body) }),
  });
  if (!response.ok) {
    const problem = (await response.text()).slice(0, 300);
    if (problem.includes("not installed")) {
      throw new Error(
        "Connect Lucius to Confluence (the Setup list above says where), then reload this page.",
      );
    }
    throw new Error(`Confluence ${response.status}: ${problem}`);
  }
  return response.json() as Promise<T>;
}

/** The admin who clicked, so a page only goes where they may write. */
const asAdmin: Confluence = (path, init) => send(api.asUser(), path, init);
/** The weekly run has no person behind it. It writes only where an admin has published before. */
const asApp: Confluence = (path, init) => send(api.asApp(), path, init);

const query = (params: Record<string, string>) => new URLSearchParams(params).toString();

export async function listSpaces(): Promise<{ key: string; name: string }[]> {
  const spaces: { key: string; name: string }[] = [];
  let next: string | undefined =
    `/wiki/api/v2/spaces?${query({ type: "global", status: "current", limit: "250" })}`;
  while (next) {
    const page: { results: { key: string; name: string }[]; _links?: { next?: string } } =
      await asAdmin(next);
    spaces.push(...page.results.map(({ key, name }) => ({ key, name })));
    next = page._links?.next;
  }
  return spaces;
}

export const getScorecardPage = () => read(ScorecardPage, storageKey.scorecardPage());

const scorecardDeps = (confluence: Confluence): ScorecardDeps => ({
  now: () => new Date(),
  suppliers: () => expediterStore.listSuppliers(),
  history: (supplierId) => expediterStore.getHistory(supplierId),
  async lines() {
    const pos = await inBatches(await surveyDeps.openPoKeys(), async (poKey) => {
      const loaded = await surveyDeps.loadPo(poKey);
      if (!loaded) return [];
      const { supplierId } = loaded.po;
      return loaded.lines.map((line) => ({ ...line, poKey, supplierId }));
    });
    return pos.flat();
  },
  async spaceId(key) {
    const { results } = await confluence<{ results: { id: string }[] }>(
      `/wiki/api/v2/spaces?${query({ keys: key })}`,
    );
    return results[0]?.id ?? null;
  },
  async findPage(spaceId, title) {
    const { results } = await confluence<{
      results: { id: string; version: { number: number } }[];
    }>(`/wiki/api/v2/pages?${query({ "space-id": spaceId, title, status: "current" })}`);
    const page = results[0];
    return page ? { id: page.id, version: page.version.number } : null;
  },
  async writePage({ spaceId, title, html, existing }) {
    const page = {
      spaceId,
      status: "current",
      title,
      body: { representation: "storage", value: html },
    };
    const { _links } = await confluence<{ _links: { base: string; webui: string } }>(
      `/wiki/api/v2/pages${existing ? `/${encodeURIComponent(existing.id)}` : ""}`,
      existing
        ? {
            method: "PUT",
            body: { ...page, id: existing.id, version: { number: existing.version + 1 } },
          }
        : { method: "POST", body: page },
    );
    return _links.base + _links.webui;
  },
  savePage: (page) => kvs.set(storageKey.scorecardPage(), page),
});

export const forgeScorecardDeps = scorecardDeps(asAdmin);
export const weeklyScorecardDeps = { ...scorecardDeps(asApp), getPage: getScorecardPage };
