import {
  IssueKey,
  PROPERTY,
  PoProperty,
  byRisk,
  partRisk,
  type BlockedItem,
  type Part,
  type Supplier,
  type SupplierId,
} from "@lucius/domain";
import type { JiraIssue, SearchResult } from "../jira/client.ts";
import { blockedIssueKeys } from "../jira/links.ts";
import { toLine } from "../jira/po.ts";
import { loadBlockedItems } from "../plan/graph.ts";

const MAX_LINES = 300;
const MAX_WORK = 300;

export interface PartDeps {
  /** Runs as the person looking, so nobody sees an issue here they cannot open. */
  search(jql: string, max: number, properties?: string[]): Promise<SearchResult>;
  /** The same for issues known by key. */
  getIssues(keys: readonly string[], properties?: string[]): Promise<JiraIssue[]>;
  getSupplier(id: SupplierId): Promise<Supplier | undefined>;
}

export interface LoadedParts {
  /** Worst first. */
  parts: Part[];
  pos: Map<string, PoProperty>;
  suppliers: Map<SupplierId, Supplier>;
  truncated: boolean;
}

/** The PO lines with these keys, or that a JQL query finds, each measured against the build work that waits on it. */
export async function loadParts(
  deps: PartDeps,
  source: string | readonly string[],
  target?: string,
): Promise<LoadedParts> {
  const found =
    typeof source === "string"
      ? await deps.search(source, MAX_LINES, [PROPERTY.line])
      : {
          issues: await deps.getIssues(source.slice(0, MAX_LINES), [PROPERTY.line]),
          truncated: source.length > MAX_LINES,
        };

  // Cancelled lines and lines outside an order are dropped below, so they must not use up the walk.
  const kept = found.issues.filter((issue) => issue.fields.parent && toLine(issue));
  const poKeys = [...new Set(kept.flatMap(({ fields }) => fields.parent?.key ?? []))];
  const roots = kept.flatMap(blockedIssueKeys);
  const [orders, work] = await Promise.all([
    deps.getIssues(poKeys, [PROPERTY.po]),
    loadBlockedItems(roots, (keys) => deps.getIssues(keys), MAX_WORK),
  ]);

  const pos = new Map<string, PoProperty>();
  for (const { key, properties } of orders) {
    const po = PoProperty.safeParse(properties?.[PROPERTY.po]);
    if (po.success) pos.set(key, po.data);
  }
  const suppliers = new Map<SupplierId, Supplier>();
  await Promise.all(
    [...new Set([...pos.values()].map(({ supplierId }) => supplierId))].map(async (id) => {
      const supplier = await deps.getSupplier(id);
      if (supplier) suppliers.set(id, supplier);
    }),
  );

  const items = new Map<string, BlockedItem>(work.items.map((item) => [item.key, item]));
  const parts = found.issues.flatMap((issue): Part[] => {
    const line = toLine(issue);
    const poKey = IssueKey.safeParse(issue.fields.parent?.key).data;
    const po = poKey && pos.get(poKey);
    if (!line || !po) return [];
    const supplier = suppliers.get(po.supplierId)?.name ?? po.supplierId;
    const measured = partRisk(line, blockedIssueKeys(issue), items, target);
    return [{ line, poKey, poNumber: po.poNumber, supplier, ...measured }];
  });
  return {
    parts: parts.sort(byRisk),
    pos,
    suppliers,
    truncated: found.truncated || work.truncated,
  };
}
