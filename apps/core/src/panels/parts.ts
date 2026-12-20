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
import type { SearchResult } from "../jira/client.ts";
import { blockedIssueKeys, issuesByKeysJql } from "../jira/links.ts";
import { toLine } from "../jira/po.ts";
import { loadBlockedItems } from "../plan/graph.ts";

const MAX_LINES = 300;
const MAX_WORK = 300;
/** Jira takes about this many keys in one `key in (...)`. */
const KEYS_PER_SEARCH = 100;

export interface PartDeps {
  /** Runs as the person looking, so nobody sees an issue here they cannot open. */
  search(jql: string, max: number, properties?: string[]): Promise<SearchResult>;
  getSupplier(id: SupplierId): Promise<Supplier | undefined>;
}

export interface LoadedParts {
  /** Worst first. */
  parts: Part[];
  pos: Map<string, PoProperty>;
  suppliers: Map<SupplierId, Supplier>;
  truncated: boolean;
}

/** The PO lines a JQL query finds, each measured against the build work that waits on it. */
export async function loadParts(
  deps: PartDeps,
  jql: string,
  target?: string,
): Promise<LoadedParts> {
  const found = await deps.search(jql, MAX_LINES, [PROPERTY.line]);
  const byKeys = async (keys: string[], properties?: string[]) => {
    const pages = [];
    for (let at = 0; at < keys.length; at += KEYS_PER_SEARCH) {
      const slice = keys.slice(at, at + KEYS_PER_SEARCH);
      pages.push(deps.search(issuesByKeysJql(slice), slice.length, properties));
    }
    return (await Promise.all(pages)).flatMap(({ issues }) => issues);
  };

  // Cancelled lines and lines outside an order are dropped below, so they must not use up the walk.
  const kept = found.issues.filter((issue) => issue.fields.parent && toLine(issue));
  const poKeys = [...new Set(kept.flatMap(({ fields }) => fields.parent?.key ?? []))];
  const roots = kept.flatMap(blockedIssueKeys);
  const [orders, work] = await Promise.all([
    byKeys(poKeys, [PROPERTY.po]),
    loadBlockedItems(roots, byKeys, MAX_WORK),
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
