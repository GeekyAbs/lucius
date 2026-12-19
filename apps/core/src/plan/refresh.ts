import {
  IsoDate,
  IsoDateTime,
  predictDate,
  recordReceipt,
  supplierDrift,
  type Drift,
  type LineSnapshot,
  type PoProperty,
} from "@lucius/domain";
import { logFailure } from "../log.ts";
import type { PlanDeps } from "./apply.ts";

type RefreshDeps = Pick<PlanDeps, "getHistory" | "updateHistory" | "saveLine" | "now">;

/**
 * Brings a PO's lines up to date with Jira and the supplier's history: a line closed in Jira
 * has arrived, and every open line gets the date it will probably ship. Only changes are written.
 */
export async function refreshLines(
  deps: RefreshDeps,
  input: { po: PoProperty; lines: LineSnapshot[]; closedOn: ReadonlyMap<string, IsoDate> },
): Promise<LineSnapshot[]> {
  const { po, lines, closedOn } = input;
  const now = deps.now().toISOString();
  const today = IsoDate.parse(now.slice(0, 10));
  const at = IsoDateTime.parse(now);
  const arrived = lines.filter(({ key, status }) => closedOn.has(key) && status !== "received");
  let drift: Drift | null;
  try {
    // Before the lines: a received line is never looked at again, so its delivery must be kept first.
    if (arrived.length > 0) {
      await deps.updateHistory(po.supplierId, (latest) =>
        arrived.reduce((history, { key, lineNo, promised }) => {
          const received = closedOn.get(key);
          const order = { supplierId: po.supplierId, poNumber: po.poNumber, lineNo };
          return received ? recordReceipt(history, order, { promised, received, at }) : history;
        }, latest),
      );
    }
    drift = supplierDrift(await deps.getHistory(po.supplierId));
  } catch (error) {
    // Nothing is saved, so the next run records the delivery; this one goes on with what Jira says.
    logFailure("plan.history_failed", po.supplierId, error);
    return lines.map((line) => (closedOn.has(line.key) ? { ...line, status: "received" } : line));
  }
  const updated: LineSnapshot[] = [];
  for (const line of lines) {
    let next = line;
    if (line.status !== "received") {
      const predicted = predictDate(line.promised, drift, today);
      if (closedOn.has(line.key)) next = { ...line, status: "received" };
      else if (predicted !== line.predicted) next = { ...line, predicted };
    }
    if (next !== line) await deps.saveLine(next);
    updated.push(next);
  }
  return updated;
}
