import {
  IsoDate,
  IsoDateTime,
  buildScorecard,
  renderScorecardHtml,
  scorecardPageTitle,
  weekOf,
  type HistoryEvent,
  type ScorecardLine,
  type ScorecardResult,
  type Supplier,
  type SupplierId,
} from "@lucius/domain";

/** A Confluence page Lucius created or updated for the scorecard. */
export interface ScorecardPage {
  pageId: string;
  pageUrl: string | null;
}

export interface ScorecardDeps {
  now(): Date;
  listSuppliers(): Promise<Supplier[]>;
  history(supplierId: SupplierId): Promise<HistoryEvent[]>;
  openLines(): Promise<ScorecardLine[]>;
  findSpace(key: string): Promise<{ id: string } | null>;
  savedPage(): Promise<ScorecardPage | null>;
  pageVersion(pageId: string): Promise<number>;
  createPage(input: { spaceId: string; title: string; html: string }): Promise<ScorecardPage>;
  updatePage(input: {
    pageId: string;
    title: string;
    html: string;
    version: number;
  }): Promise<ScorecardPage>;
  savePage(page: ScorecardPage): Promise<void>;
  saveScorecard(result: ScorecardResult): Promise<void>;
}

/**
 * Scores every supplier from its history and open lines, then creates or updates
 * this week's Confluence page. Space and page access are the invoking admin's.
 */
export async function refreshScorecard(
  deps: ScorecardDeps,
  spaceKey: string,
): Promise<ScorecardResult> {
  const space = await deps.findSpace(spaceKey);
  if (!space) throw new Error(`No Confluence space with key ${spaceKey}.`);

  const suppliers = await deps.listSuppliers();
  const history = (
    await Promise.all(suppliers.map((supplier) => deps.history(supplier.id)))
  ).flat();
  const lines = await deps.openLines();
  const now = deps.now();
  const today = IsoDate.parse(now.toISOString().slice(0, 10));

  const scorecard = buildScorecard({
    suppliers,
    history,
    lines,
    weekOf: weekOf(today),
    generatedAt: IsoDateTime.parse(now.toISOString()),
  });
  const title = scorecardPageTitle(scorecard.weekOf);
  const html = renderScorecardHtml(scorecard);

  const saved = await deps.savedPage();
  const page = saved
    ? await deps.updatePage({
        pageId: saved.pageId,
        title,
        html,
        version: await deps.pageVersion(saved.pageId),
      })
    : await deps.createPage({ spaceId: space.id, title, html });

  await deps.savePage(page);
  const result: ScorecardResult = { ...scorecard, ...page };
  await deps.saveScorecard(result);
  return result;
}
