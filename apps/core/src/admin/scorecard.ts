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
  /** The space the page lives in, so a request for another space does not reuse it. */
  spaceKey: string;
}

export interface ScorecardDeps {
  now(): Date;
  /** Atomically claims the refresh lock; false when another refresh holds it. */
  claimLock(): Promise<boolean>;
  releaseLock(): Promise<void>;
  listSuppliers(): Promise<Supplier[]>;
  history(supplierId: SupplierId): Promise<HistoryEvent[]>;
  openLines(): Promise<ScorecardLine[]>;
  findSpace(key: string): Promise<{ id: string } | null>;
  savedPage(): Promise<ScorecardPage | null>;
  /** The page's current version, or null when the page was deleted or is not visible. */
  pageVersion(pageId: string): Promise<number | null>;
  createPage(input: {
    spaceId: string;
    spaceKey: string;
    title: string;
    html: string;
  }): Promise<ScorecardPage>;
  updatePage(input: {
    pageId: string;
    spaceKey: string;
    title: string;
    html: string;
    version: number;
  }): Promise<ScorecardPage>;
  savePage(page: ScorecardPage | null): Promise<void>;
  saveScorecard(result: ScorecardResult): Promise<void>;
}

/**
 * Scores every supplier from its history and open lines, then creates or updates
 * this week's Confluence page. Space and page access are the invoking admin's.
 * One refresh runs at a time, so two clicks cannot create two pages.
 */
export async function refreshScorecard(
  deps: ScorecardDeps,
  spaceKey: string,
): Promise<ScorecardResult> {
  if (!(await deps.claimLock())) throw new Error("A scorecard refresh is already running.");
  try {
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
    let page: ScorecardPage | null = null;
    // Reuse the saved page only in the requested space and only while it still exists.
    if (saved && saved.spaceKey === spaceKey) {
      const version = await deps.pageVersion(saved.pageId);
      if (version === null) {
        await deps.savePage(null);
      } else {
        page = await deps.updatePage({
          pageId: saved.pageId,
          spaceKey,
          title,
          html,
          version,
        });
      }
    }
    page ??= await deps.createPage({ spaceId: space.id, spaceKey, title, html });

    await deps.savePage(page);
    const result: ScorecardResult = { ...scorecard, ...page };
    await deps.saveScorecard(result);
    return result;
  } finally {
    // The lock expires anyway; a failed cleanup must not hide the refresh's result.
    await deps.releaseLock().catch((error: unknown) => {
      console.error(
        JSON.stringify({
          event: "scorecard.lock.release_failed",
          message: error instanceof Error ? error.message : "unknown error",
        }),
      );
    });
  }
}
