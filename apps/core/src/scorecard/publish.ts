import {
  IsoDate,
  IsoDateTime,
  buildScorecard,
  renderScorecardHtml,
  scorecardPageTitle,
  weekOf,
  type HistoryEvent,
  type ScorecardLine,
  type ScorecardPage,
  type Supplier,
  type SupplierId,
} from "@lucius/domain";

export interface ScorecardDeps {
  now(): Date;
  suppliers(): Promise<Supplier[]>;
  history(supplierId: SupplierId): Promise<HistoryEvent[]>;
  lines(): Promise<ScorecardLine[]>;
  spaceId(spaceKey: string): Promise<string | null>;
  findPage(spaceId: string, title: string): Promise<{ id: string; version: number } | null>;
  /** Creates the page, or writes the next version of `existing`. Returns its full URL. */
  writePage(page: {
    spaceId: string;
    title: string;
    html: string;
    existing: { id: string; version: number } | null;
  }): Promise<string>;
  savePage(page: ScorecardPage): Promise<void>;
}

/** Publishes this week's supplier scorecard: one page a week, updated when run again. */
export async function publishScorecard(
  deps: ScorecardDeps,
  spaceKey: string,
): Promise<ScorecardPage> {
  const spaceId = await deps.spaceId(spaceKey);
  if (!spaceId) throw new Error(`There is no Confluence space with the key ${spaceKey}.`);

  const suppliers = await deps.suppliers();
  // Reading the lines records deliveries nobody had noticed yet, so history comes after.
  const lines = await deps.lines();
  const history = await Promise.all(suppliers.map(({ id }) => deps.history(id)));
  const now = deps.now().toISOString();
  const scorecard = buildScorecard({
    suppliers,
    history: history.flat(),
    lines,
    weekOf: weekOf(IsoDate.parse(now.slice(0, 10))),
    generatedAt: IsoDateTime.parse(now),
  });

  const title = scorecardPageTitle(scorecard.weekOf);
  const url = await deps.writePage({
    spaceId,
    title,
    html: renderScorecardHtml(scorecard),
    existing: await deps.findPage(spaceId, title),
  });
  const page = { weekOf: scorecard.weekOf, spaceKey, url };
  await deps.savePage(page);
  return page;
}
