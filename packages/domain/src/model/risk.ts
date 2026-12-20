import { z } from "zod";
import { IsoDate, IssueKey, daysBetween } from "../primitives/ids.ts";
import { PlanKind, type BlockedItem } from "./plan.ts";
import { LineSnapshot } from "./po.ts";

/** Fewer spare days than this and one more slip reaches the build. */
const TIGHT_DAYS = 3;

/** A piece of build work, as the panels show it. */
export const WorkItem = z.object({
  key: z.string().min(1),
  kind: z.enum([...PlanKind.options, "release"]),
  summary: z.string(),
  ownerName: z.string().nullable(),
  due: IsoDate.nullable(),
});
export type WorkItem = z.infer<typeof WorkItem>;

export const PartRisk = z.object({
  /** When the part will really land: the supplier's promise, or our prediction when that is later. */
  expected: IsoDate.nullable(),
  /** The first dated work that waits on the part. */
  need: WorkItem.nullable(),
  /** Days between the two: negative when the part comes too late. Null when either date is missing. */
  margin: z.int().nullable(),
  level: z.enum(["late", "tight", "fits", "arrived", "unknown"]),
});
export type PartRisk = z.infer<typeof PartRisk>;

/** One PO line with the order it is on and the build work it holds up. */
export const Part = z.object({
  line: LineSnapshot,
  poKey: IssueKey,
  poNumber: z.string(),
  supplier: z.string(),
  risk: PartRisk,
  /** From the first work that waits on the part to the milestone behind it, or as far as the links go. */
  chain: z.array(WorkItem),
});
export type Part = z.infer<typeof Part>;

const toWorkItem = ({ key, kind, summary, ownerName, due }: BlockedItem): WorkItem => ({
  key,
  kind,
  summary,
  ownerName,
  due,
});

const byDue = (a: BlockedItem, b: BlockedItem) =>
  (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.key.localeCompare(b.key);

/** The shortest way from a line to the first item that `wanted` accepts, earliest work first. */
function walk(
  blocks: readonly string[],
  items: ReadonlyMap<string, BlockedItem>,
  wanted: (item: BlockedItem) => boolean,
): { path: BlockedItem[]; seen: BlockedItem[] } {
  const next = (keys: readonly string[]) => keys.flatMap((key) => items.get(key) ?? []).sort(byDue);
  const seen = new Map<string, BlockedItem>();
  const queue = next(blocks).map((item) => [item]);
  let path: BlockedItem[] = [];
  for (let found = queue.shift(); found; found = queue.shift()) {
    const item = found.at(-1);
    if (!item || seen.has(item.key)) continue;
    seen.set(item.key, item);
    if (path.length === 0 && wanted(item)) path = found;
    queue.push(...next(item.blocks).map((after) => [...found, after]));
  }
  return { path, seen: [...seen.values()] };
}

/** Will the part be there when the build needs it, and what waits on it? `target` picks whose chain to show. */
export function partRisk(
  line: LineSnapshot,
  blocks: readonly string[],
  items: ReadonlyMap<string, BlockedItem>,
  target?: string,
): { risk: PartRisk; chain: WorkItem[] } {
  const { path, seen } = walk(blocks, items, (item) =>
    target ? item.key === target : item.kind === "milestone",
  );
  const dated = seen.filter(({ due }) => due !== null).sort(byDue);
  const need = dated[0] ?? null;
  const { promised, predicted } = line;
  const expected =
    promised && predicted && daysBetween(promised, predicted) > 0 ? predicted : promised;
  const margin = need?.due && expected ? daysBetween(expected, need.due) : null;
  // No milestone behind it: show the work that needs it first.
  const chain = path.length > 0 ? path : need ? [need] : seen.slice(0, 1);
  return {
    risk: {
      expected,
      need: need && toWorkItem(need),
      margin,
      level: line.status === "received" ? "arrived" : levelOf(margin),
    },
    chain: chain.map(toWorkItem),
  };
}

function levelOf(margin: number | null): PartRisk["level"] {
  if (margin === null) return "unknown";
  if (margin < 0) return "late";
  return margin < TIGHT_DAYS ? "tight" : "fits";
}

const RANK: Record<PartRisk["level"], number> = {
  late: 0,
  tight: 1,
  unknown: 2,
  fits: 3,
  arrived: 4,
};

/** Worst first. */
export const byRisk = (a: Part, b: Part) =>
  RANK[a.risk.level] - RANK[b.risk.level] ||
  (a.risk.margin ?? 0) - (b.risk.margin ?? 0) ||
  a.line.key.localeCompare(b.line.key, "en", { numeric: true });
