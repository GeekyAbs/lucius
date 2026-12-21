import { z } from "zod";
import { IsoDate, IsoDateTime, SupplierId, addDays, daysBetween } from "../primitives/ids.ts";
import type { HistoryEvent } from "./plan.ts";
import type { LineSnapshot } from "./po.ts";
import { median } from "./predict.ts";
import type { Supplier } from "./supplier.ts";

export interface SupplierScore {
  supplierId: SupplierId;
  supplierName: string;
  openPos: number;
  openLines: number;
  lateLines: number;
  onTimeDeliveries: number;
  lateDeliveries: number;
  onTimeRate: number | null;
  medianReplyHours: number | null;
}

export interface Scorecard {
  weekOf: IsoDate;
  generatedAt: IsoDateTime;
  suppliers: SupplierScore[];
}

export interface ScorecardLine extends Pick<LineSnapshot, "status" | "promised" | "predicted"> {
  poKey: string;
  supplierId: SupplierId;
}

export interface ScorecardInput {
  suppliers: readonly Supplier[];
  history: readonly HistoryEvent[];
  lines: readonly ScorecardLine[];
  weekOf: IsoDate;
  generatedAt: IsoDateTime;
}

/** Monday of the ISO week containing `today`. */
export function weekOf(today: IsoDate): IsoDate {
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  return addDays(today, -((weekday + 6) % 7));
}

export function scorecardPageTitle(week: IsoDate): string {
  return `Supplier scorecard, week of ${week}`;
}

/** Builds the weekly scorecard from supplier history and the currently open lines. */
export function buildScorecard(input: ScorecardInput): Scorecard {
  const suppliers = [...input.suppliers].sort((a, b) => a.name.localeCompare(b.name));
  const scores = suppliers.map((supplier): SupplierScore => {
    const open = input.lines.filter(
      (line) => line.supplierId === supplier.id && line.status !== "received",
    );
    const late = open.filter(
      (line) =>
        line.promised !== null &&
        line.predicted !== null &&
        daysBetween(line.promised, line.predicted) > 0,
    );

    const events = input.history.filter((event) => event.supplierId === supplier.id);
    // Held to the first promise: re-promising a late part does not make it on time.
    const promises = new Map<string, IsoDate>();
    for (const event of events) {
      if (event.kind !== "promise") continue;
      const line = `${event.poNumber}:${event.lineNo}`;
      if (!promises.has(line)) promises.set(line, event.promised);
    }
    let onTime = 0;
    let lateDeliveries = 0;
    for (const event of events) {
      if (event.kind !== "actual") continue;
      const promised = promises.get(`${event.poNumber}:${event.lineNo}`);
      if (!promised) continue;
      if (daysBetween(promised, event.received) <= 0) onTime += 1;
      else lateDeliveries += 1;
    }
    const deliveries = onTime + lateDeliveries;
    const replies = events.flatMap((event) => (event.kind === "reply" ? [event.hours] : []));

    return {
      supplierId: supplier.id,
      supplierName: supplier.name,
      openPos: new Set(open.map((line) => line.poKey)).size,
      openLines: open.length,
      lateLines: late.length,
      onTimeDeliveries: onTime,
      lateDeliveries,
      onTimeRate: deliveries > 0 ? onTime / deliveries : null,
      medianReplyHours: replies.length > 0 ? median(replies) : null,
    };
  });

  scores.sort(
    (a, b) =>
      b.lateLines - a.lateLines ||
      (a.onTimeRate ?? 2) - (b.onTimeRate ?? 2) ||
      a.supplierName.localeCompare(b.supplierName),
  );

  return { weekOf: input.weekOf, generatedAt: input.generatedAt, suppliers: scores };
}

const escapeHtml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const percent = (rate: number | null) => (rate === null ? "n/a" : `${Math.round(rate * 100)}%`);

/** Confluence storage-format body for the weekly supplier scorecard page. */
export function renderScorecardHtml(scorecard: Scorecard): string {
  const rows = scorecard.suppliers
    .map(
      (supplier) => `<tr>
<td>${escapeHtml(supplier.supplierName)}</td>
<td>${supplier.openPos}</td>
<td>${supplier.openLines}</td>
<td>${supplier.lateLines}</td>
<td>${percent(supplier.onTimeRate)} (${supplier.onTimeDeliveries}/${supplier.onTimeDeliveries + supplier.lateDeliveries})</td>
<td>${supplier.medianReplyHours === null ? "n/a" : `${Math.round(supplier.medianReplyHours)} h`}</td>
</tr>`,
    )
    .join("\n");

  return `<p>Published by Lucius on ${scorecard.generatedAt.slice(0, 10)} from supplier history and open purchase order lines. A late line is predicted to ship after its promised date; on time means by the first promised date.</p>
<table>
<thead>
<tr><th>Supplier</th><th>Open POs</th><th>Open lines</th><th>Late lines</th><th>On-time deliveries</th><th>Median reply</th></tr>
</thead>
<tbody>
${rows}
</tbody>
</table>`;
}

/** The published page. */
export const ScorecardPage = z.object({
  weekOf: IsoDate,
  spaceKey: z.string().min(1),
  url: z.url(),
  /** Why the next weekly page could not be written; null once one goes through. */
  problem: z.string().nullable().default(null),
});
export type ScorecardPage = z.infer<typeof ScorecardPage>;
