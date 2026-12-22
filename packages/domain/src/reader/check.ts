import { Change, type ReaderOutput, type ReaderResult } from "./change.ts";
import { evidenceHolds } from "./evidence.ts";
import { daysBetween, type IsoDate } from "../primitives/ids.ts";
import type { LineSnapshot } from "../model/po.ts";

type Extracted = ReaderOutput["changes"][number];

export type DropReason =
  | "evidence_not_in_source"
  | "unknown_line"
  | "date_in_past"
  | "qty_over_order"
  | "currency_mismatch"
  | "same_unit"
  | "conflicting";

export interface CheckedReply {
  result: ReaderResult;
  dropped: { change: Extracted; reason: DropReason }[];
}

/**
 * Whether a better model might do better: a check failed, or a change has no line. Naming the unit
 * already ordered is no mistake.
 */
export const failedCheck = ({ dropped, result }: CheckedReply) =>
  dropped.some(({ reason }) => reason !== "same_unit") ||
  result.changes.some(({ orLines }) => orLines);

/** Kinds where two different values for one line contradict each other. */
const SINGLE_VALUED = new Set<Change["kind"]>([
  "ship_date",
  "quantity",
  "price",
  "check_back",
  "substitution",
  "lead_time",
  "unit",
  "payment_terms",
]);

const squash = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

function findLine(ref: string | null, lines: LineSnapshot[]): LineSnapshot | undefined {
  if (ref === null) return lines.length === 1 ? lines[0] : undefined;
  const lineNo = /^\s*(?:line|item|pos(?:ition)?)\s*#?\s*(\d+)\s*$/i.exec(ref)?.[1];
  if (lineNo) return lines.find((line) => line.lineNo === Number(lineNo));
  const wanted = squash(ref);
  const matches = lines.filter(
    (line) => squash(line.partNumber) === wanted || squash(line.key) === wanted,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

/** Why a change does not fit its line, or null. Also used on buyer corrections. */
export function changeProblem(
  change: Change,
  line: LineSnapshot,
  today: IsoDate,
): DropReason | null {
  const past = (date: IsoDate | null) => date !== null && daysBetween(today, date) < 0;
  switch (change.kind) {
    case "ship_date":
    case "check_back":
      return past(change.value) ? "date_in_past" : null;
    case "backorder":
      if (change.value.qty > line.qtyOrdered) return "qty_over_order";
      return past(change.value.until) ? "date_in_past" : null;
    case "quantity":
      return change.value > line.qtyOrdered ? "qty_over_order" : null;
    case "price":
      return change.value.currency === line.unitPrice.currency ? null : "currency_mismatch";
    case "unit":
      return squash(change.value) === squash(line.uom) ? "same_unit" : null;
    case "substitution":
    case "confirmation":
    case "tracking_number":
    case "lead_time":
    case "payment_terms":
      return null;
  }
}

/** Code's half of the reader: keep only changes that quote the reply, name a real line and fit the PO. */
export function checkReaderOutput(input: {
  output: ReaderOutput;
  source: string;
  lines: LineSnapshot[];
  today: IsoDate;
}): CheckedReply {
  const dropped: CheckedReply["dropped"] = [];
  const kept = new Map<string, { change: Change; extracted: Extracted; line: LineSnapshot }>();
  /** Kept apart: without a line, a change contradicts nothing. */
  const unnamed = new Map<string, Change>();

  for (const extracted of input.output.changes) {
    const drop = (reason: DropReason) => dropped.push({ change: extracted, reason });
    if (!evidenceHolds(input.source, extracted.evidence)) {
      drop("evidence_not_in_source");
      continue;
    }
    // "Check back on the 28th" and one tracking number for the shipment are about every line;
    // other changes must resolve to one.
    const everyLine =
      extracted.lineRef === null &&
      (extracted.kind === "check_back" || extracted.kind === "tracking_number");
    const named = findLine(extracted.lineRef, input.lines);
    // Payment terms are about the whole order, so its first line carries them.
    const wholeOrder = extracted.kind === "payment_terms";
    const targets = everyLine
      ? input.lines
      : wholeOrder
        ? [...input.lines].sort((a, b) => a.lineNo - b.lineNo).slice(0, 1)
        : named
          ? [named]
          : [];
    const { lineRef, ...rest } = extracted;
    if (targets.length === 0) {
      const open = lineRef === null ? input.lines.filter((l) => l.status !== "received") : [];
      const problems = open.map((line) =>
        changeProblem(Change.parse({ ...rest, lineKey: line.key }), line, input.today),
      );
      const [lineKey, ...orLines] = open.filter((_, n) => !problems[n]).map((line) => line.key);
      if (lineKey) {
        const change = Change.parse({ ...rest, lineKey, orLines });
        const id = `${change.kind}|${JSON.stringify(change.value)}`;
        const seen = unnamed.get(id);
        if (!seen || seen.confidence < change.confidence) unnamed.set(id, change);
      } else drop(problems[0] ?? "unknown_line");
      continue;
    }
    for (const line of targets) {
      const change = Change.parse({ ...rest, lineKey: line.key });
      const reason = changeProblem(change, line, input.today);
      if (reason) {
        drop(reason);
        // Only its date can be wrong with a check-back, and that is the same on every line.
        break;
      }
      const id = `${change.lineKey}|${change.kind}|${JSON.stringify(change.value)}`;
      const seen = kept.get(id);
      if (!seen || seen.change.confidence < change.confidence)
        kept.set(id, { change, extracted, line });
    }
  }

  const entries = [...kept.values()];
  const rejected = new Map<(typeof entries)[number], DropReason>();
  const onLine = (key: string, kind: Change["kind"]) =>
    entries.filter((e) => e.change.lineKey === key && e.change.kind === kind);

  for (const { change, line } of entries) {
    if (SINGLE_VALUED.has(change.kind)) {
      const same = onLine(change.lineKey, change.kind);
      if (same.length > 1) same.forEach((e) => rejected.set(e, "conflicting"));
    }
    if (change.kind === "quantity") {
      const held = onLine(change.lineKey, "backorder");
      const heldQty = held.reduce(
        (n, e) => n + (e.change.kind === "backorder" ? e.change.value.qty : 0),
        0,
      );
      if (change.value + heldQty > line.qtyOrdered) {
        for (const e of [...onLine(change.lineKey, "quantity"), ...held])
          rejected.set(e, "qty_over_order");
      }
    }
  }

  for (const [entry, reason] of rejected) dropped.push({ change: entry.extracted, reason });
  const changes = [
    ...entries.filter((e) => !rejected.has(e)).map((e) => e.change),
    ...unnamed.values(),
  ];
  return { result: { changes, unclear: input.output.unclear }, dropped };
}
