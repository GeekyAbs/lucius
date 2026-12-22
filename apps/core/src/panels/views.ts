import {
  IsoDate,
  PROCUREMENT_KEY,
  PROPERTY,
  PoProperty,
  normalizePhone,
  supplierDrift,
  linesOf,
  type BuildAsk,
  type ConnectMarker,
  type HistoryEvent,
  type IssueKey,
  type Part,
  type ResolverInput,
  type ResolverOutput,
  type ReviewCard,
  type Supplier,
  type SupplierId,
  type WorkItem,
  type ChaseState,
} from "@lucius/domain";
import type { JiraIssue } from "../jira/client.ts";
import { affectedKind, blockedIssueKeys, blockingIssueKeys, openPartsJql } from "../jira/links.ts";
import { loadParts, type PartDeps } from "./parts.ts";

/** Most work items walked back from the one a person is looking at. */
const MAX_WALK = 200;

export interface PanelDeps extends PartDeps {
  marker(projectKey: string): Promise<ConnectMarker | null>;
  getChase(poKey: string): Promise<ChaseState>;
  getAsks(poKey: string): Promise<BuildAsk[]>;
  openCards(poKey: string): Promise<ReviewCard[]>;
  getHistory(id: SupplierId): Promise<HistoryEvent[]>;
  /** Whether the person looking may edit this issue. */
  canEdit(issueId: string): Promise<boolean>;
}

/** Requests still worth deciding: open, for a part that has not arrived. */
const openAsks = async (deps: PanelDeps, poKey: string, parts: readonly Part[]) =>
  (await deps.getAsks(poKey)).filter(
    ({ status, lineKey }) =>
      status === "open" &&
      parts.some(({ line }) => line.key === lineKey && line.status !== "received"),
  );

export async function getPoPanel(
  deps: PanelDeps,
  { poKey }: ResolverInput<"getPoPanel">,
): Promise<ResolverOutput<"getPoPanel">> {
  const [order] = await deps.getIssues([poKey], [PROPERTY.po]);
  const po = PoProperty.safeParse(order?.properties?.[PROPERTY.po]).data;
  if (!order || !po) throw new Error(`${poKey} is not a Lucius purchase order.`);

  const key = poKey as IssueKey;
  const [{ parts }, supplier, marker, cards, chase, canEdit] = await Promise.all([
    loadParts(
      deps,
      (order.fields.subtasks ?? []).map((line) => line.key),
    ),
    deps.getSupplier(po.supplierId),
    deps.marker(poKey.split("-")[0] ?? ""),
    deps.openCards(poKey),
    deps.getChase(poKey),
    deps.canEdit(order.id),
  ]);
  const [asks, others] = await Promise.all([
    openAsks(deps, poKey, parts),
    Promise.all(
      (supplier?.alternates ?? [])
        .filter((id) => id !== supplier?.id)
        .map((id) => deps.getSupplier(id)),
    ),
  ]);
  return {
    key,
    po,
    supplier: supplier ?? null,
    parts,
    cards,
    asks,
    chase: { lastChasedAt: chase.lastChasedAt, unanswered: chase.unanswered },
    connect: marker?.capabilities ?? null,
    alternates: others.flatMap((other) => (other && canCall(other) ? [other.name] : [])),
    canEdit,
  };
}

const canCall = (supplier: Supplier) =>
  supplier.contacts.some(({ phone }) => phone && normalizePhone(phone));

const toWorkItem = (issue: JiraIssue): WorkItem => ({
  key: issue.key,
  kind: affectedKind(issue),
  summary: issue.fields.summary ?? issue.key,
  ownerName: issue.fields.assignee?.displayName ?? null,
  due: IsoDate.safeParse(issue.fields.duedate).data ?? null,
});

/** Walks the "blocks" links back from one piece of build work to every part it waits on. */
export async function getBuildPanel(
  deps: PanelDeps,
  { issueKey }: ResolverInput<"getBuildPanel">,
): Promise<ResolverOutput<"getBuildPanel">> {
  const seen = new Map<string, JiraIssue>();
  let pending: string[] = [issueKey];
  while (pending.length > 0 && seen.size < MAX_WALK) {
    const batch = pending.slice(0, Math.min(100, MAX_WALK - seen.size));
    const issues = await deps.getIssues(batch);
    for (const issue of issues) seen.set(issue.key, issue);
    pending = [...new Set([...pending.slice(batch.length), ...issues.flatMap(blockingIssueKeys)])];
    pending = pending.filter((key) => !seen.has(key) && !batch.includes(key));
  }
  const item = seen.get(issueKey);
  if (!item) return { item: null, parts: [], truncated: false };

  // PO lines are the only work in the chain that sits under an order; parts checks the order is one.
  const lines = [...seen.values()].filter(
    (issue) => issue.key !== issueKey && issue.fields.parent && blockedIssueKeys(issue).length > 0,
  );
  const cut = pending.length > 0;
  if (lines.length === 0) return { item: toWorkItem(item), parts: [], truncated: cut };
  const { parts, truncated } = await loadParts(
    deps,
    lines.map(({ key }) => key),
    issueKey,
  );
  return {
    item: toWorkItem(item),
    parts: parts.filter(({ line }) => line.status !== "received"),
    truncated: cut || truncated,
  };
}

export async function getBoard(
  deps: PanelDeps,
  { projectKey }: ResolverInput<"getBoard">,
): Promise<ResolverOutput<"getBoard">> {
  const found = await loadParts(deps, openPartsJql(null));
  const { pos, suppliers, truncated } = found;
  // In a build space, the parts its work waits on; in the procurement space, its own lines.
  const mine = (key: string) => !projectKey || key.startsWith(`${projectKey}-`);
  const parts = found.parts.filter(
    ({ line, risk, chain }) =>
      mine(line.key) || chain.some(({ key }) => mine(key)) || (risk.need && mine(risk.need.key)),
  );
  const orders = [...new Set(parts.map(({ poKey }) => poKey))];
  // The buyer picks among a card's lines, so a board has to list every one that is still open.
  const listsAll = ({ change }: ReviewCard) => {
    const open = linesOf(change).filter((key) => found.parts.some(({ line }) => line.key === key));
    return open.length > 0 && open.every((key) => parts.some(({ line }) => line.key === key));
  };
  const [cards, asks, rows] = await Promise.all([
    Promise.all(orders.map((key) => deps.openCards(key))),
    Promise.all(orders.map((key) => openAsks(deps, key, parts))),
    Promise.all(
      [...suppliers.values()]
        .filter(({ id }) => parts.some(({ poKey }) => pos.get(poKey)?.supplierId === id))
        .map(async (supplier) => {
          const { id, name, country, autonomy, typicalReplyHours } = supplier;
          const mine = parts.filter(({ poKey }) => pos.get(poKey)?.supplierId === id);
          const drift = supplierDrift(await deps.getHistory(id));
          return {
            id,
            name,
            country,
            autonomy,
            typicalReplyHours,
            openLines: mine.length,
            lateLines: mine.filter(({ risk }) => risk.level === "late").length,
            drift: drift && { days: drift.days, samples: drift.samples },
          };
        }),
    ),
  ]);
  return {
    parts,
    // Other boards show only cards about lines they list; the procurement board shows them all.
    cards: cards.flat().filter((card) => projectKey === PROCUREMENT_KEY || listsAll(card)),
    asks: asks.flat(),
    suppliers: rows.sort((a, b) => b.lateLines - a.lateLines || a.name.localeCompare(b.name)),
    truncated,
  };
}
