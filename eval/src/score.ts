import { decide, type Change, type Unclear } from "@lucius/domain";
import type { Case, Expected } from "./cases.ts";
import { orders } from "./orders.ts";

/** What the reader made of one case, after code dropped what it could not prove. */
export interface Run {
  id: string;
  /** The model whose answer was kept, or null when neither gave one. */
  model: string | null;
  changes: Change[];
  unclear: Unclear[];
  dropped: string[];
}

export const KINDS = [
  "ship_date",
  "quantity",
  "backorder",
  "confirmation",
  "price",
  "substitution",
  "check_back",
  "tracking_number",
  "lead_time",
  "unit",
  "payment_terms",
] as const satisfies Change["kind"][];

export interface Score {
  replies: { total: number; right: number };
  /** `extra`: reported but neither expected nor fair. */
  kinds: Record<Change["kind"], { expected: number; right: number; extra: number }>;
  questions: { expected: number; asked: number };
  /** The mistakes that matter most: Lucius would have moved the plan on them by itself. */
  wrongAndApplied: string[];
  /** Case ids that were not fully right. */
  missed: string[];
  /** Case ids with no usable answer: the call failed or could not be parsed, and the logs say which. */
  unanswered: string[];
}

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Units and terms are free text: compare the numbers and the words that change the meaning. */
const gist = (text: string) =>
  (text.toLowerCase().match(/\d+|net|deposit|prepa[iy]|box|reel|pack|kg/g) ?? []).sort().join(",");

/** One string per change, so equal means the same line, kind and value. */
function fingerprint(line: string, kind: Change["kind"], value: unknown): string {
  const v = value as {
    partNumber?: string;
    number?: string;
    carrier?: string | null;
    qty?: number;
    until?: string;
  };
  const what =
    kind === "substitution"
      ? squash(v.partNumber ?? "")
      : kind === "tracking_number"
        ? `${squash(v.carrier ?? "")}:${squash(v.number ?? "")}`
        : kind === "backorder"
          ? `${v.qty}|${v.until}`
          : kind === "unit" || kind === "payment_terms"
            ? gist(value as string)
            : JSON.stringify(value);
  return `${line}|${kind}|${what}`;
}

/** Without a line it cannot be right yet: a buyer still has to pick one. */
const fingerprintOf = ({ lineKey, orLines, kind, value }: Change) =>
  fingerprint(orLines ? "no line" : lineKey, kind, value);

export function score(cases: readonly Case[], runs: readonly Run[]): Score {
  const result: Score = {
    replies: { total: cases.length, right: 0 },
    kinds: Object.fromEntries(
      KINDS.map((kind) => [kind, { expected: 0, right: 0, extra: 0 }]),
    ) as Score["kinds"],
    questions: { expected: 0, asked: 0 },
    wrongAndApplied: [],
    missed: [],
    unanswered: [],
  };
  for (const { id, order, expect, fair = [], asks } of cases) {
    const run = runs.find((r) => r.id === id);
    if (!run?.model) result.unanswered.push(id);
    const print = ([line, kind, value]: Expected) =>
      fingerprint(orders[order][line - 1]?.key ?? "", kind, value);
    const got = new Set(run?.changes.map((c) => fingerprintOf(c)));
    const wanted = new Set(expect.map(print));
    const allowed = new Set([...wanted, ...fair.map(print)]);

    for (const entry of expect) {
      result.kinds[entry[1]].expected += 1;
      if (got.has(print(entry))) result.kinds[entry[1]].right += 1;
    }
    const extras = (run?.changes ?? []).filter((c) => !allowed.has(fingerprintOf(c)));
    for (const { kind } of extras) result.kinds[kind].extra += 1;
    for (const { kind } of decide(extras).apply) result.wrongAndApplied.push(`${id}: ${kind}`);

    const asked = (run?.unclear.length ?? 0) > 0;
    if (asks) {
      result.questions.expected += 1;
      if (asked) result.questions.asked += 1;
    }
    const right =
      run?.model != null &&
      extras.length === 0 &&
      [...wanted].every((w) => got.has(w)) &&
      (!asks || asked);
    if (right) result.replies.right += 1;
    else result.missed.push(id);
  }
  return result;
}
