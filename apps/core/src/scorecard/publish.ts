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
import { logFailure } from "../log.ts";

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
  const page = { weekOf: scorecard.weekOf, spaceKey, url, problem: null };
  await deps.savePage(page);
  return page;
}

/** Starts a new week's page where an admin last published one. Cheap to call every hour. */
export async function publishWeekly(
  deps: ScorecardDeps & { getPage(): Promise<ScorecardPage | undefined> },
): Promise<"never published" | "up to date" | "published" | "failed"> {
  const last = await deps.getPage();
  if (!last) return "never published";
  if (last.weekOf === weekOf(IsoDate.parse(deps.now().toISOString().slice(0, 10)))) {
    return "up to date";
  }
  try {
    await publishScorecard(deps, last.spaceKey);
    return "published";
  } catch (error) {
    logFailure("scorecard.weekly_failed", last.spaceKey, error);
    const problem = (error instanceof Error ? error.message : String(error)).slice(0, 300);
    if (problem !== last.problem) await deps.savePage({ ...last, problem });
    return "failed";
  }
}
