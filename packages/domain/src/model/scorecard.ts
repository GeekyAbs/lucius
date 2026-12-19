import { z } from "zod";
import { IsoDate, IsoDateTime, SupplierId, addDays, daysBetween } from "../primitives/ids.ts";
import type { HistoryEvent } from "./plan.ts";
import type { LineStatus } from "./po.ts";
import type { Supplier } from "./supplier.ts";

export const SupplierScore = z.object({
  supplierId: SupplierId,
  supplierName: z.string().min(1),
  openPos: z.int().nonnegative(),
  openLines: z.int().nonnegative(),
  lateLines: z.int().nonnegative(),
  onTimeDeliveries: z.int().nonnegative(),
  lateDeliveries: z.int().nonnegative(),
  onTimeRate: z.number().min(0).max(1).nullable(),
  medianReplyHours: z.number().nonnegative().nullable(),
});
export type SupplierScore = z.infer<typeof SupplierScore>;

export const Scorecard = z.object({
  weekOf: IsoDate,
  generatedAt: IsoDateTime,
  suppliers: z.array(SupplierScore),
});
export type Scorecard = z.infer<typeof Scorecard>;

export interface ScorecardLine {
  poKey: string;
  supplierId: Supplier["id"];
  status: LineStatus;
  promised: IsoDate | null;
  predicted: IsoDate | null;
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
  return `Supplier scorecard — week of ${week}`;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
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
    const promises = new Map<string, IsoDate>();
    for (const event of events) {
      if (event.kind === "promise") {
        promises.set(`${event.poNumber}:${event.lineNo}`, event.promised);
      }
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
      medianReplyHours: median(replies),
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

const percent = (rate: number | null) => (rate === null ? "—" : `${Math.round(rate * 100)}%`);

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
<td>${supplier.medianReplyHours === null ? "—" : `${Math.round(supplier.medianReplyHours)} h`}</td>
</tr>`,
    )
    .join("\n");

  return `<h1>${escapeHtml(scorecardPageTitle(scorecard.weekOf))}</h1>
<p>Generated ${escapeHtml(scorecard.generatedAt.slice(0, 10))} from Lucius supplier history and open PO lines. Kestrel Robotics is a fictional demo company.</p>
<table>
<thead>
<tr><th>Supplier</th><th>Open POs</th><th>Open lines</th><th>Late lines</th><th>On-time deliveries</th><th>Median reply</th></tr>
</thead>
<tbody>
${rows}
</tbody>
</table>`;
}

export const ScorecardResult = Scorecard.extend({
  pageId: z.string().min(1).nullable(),
  pageUrl: z.string().min(1).nullable(),
});
export type ScorecardResult = z.infer<typeof ScorecardResult>;
