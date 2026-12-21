import { z } from "zod";
import { IsoDate, daysBetween } from "../primitives/ids.ts";
import type { LineSnapshot } from "./po.ts";

const qty = z.int().positive();

/** What a buyer asks a supplier to change about lines on an order. */
export const SupplierRequest = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("expedite"), askFor: IsoDate }),
  z.object({ kind: z.literal("push_out"), askFor: IsoDate }),
  /** `qty` by `askFor`, the rest later. */
  z.object({ kind: z.literal("split"), askFor: IsoDate, qty }),
  /** Only `qty` is needed now. */
  z.object({ kind: z.literal("reduce"), qty }),
  /** Changes nothing: how long would this part take if ordered today? */
  z.object({ kind: z.literal("lead_time") }),
]);
export type SupplierRequest = z.infer<typeof SupplierRequest>;

/** Why a request makes no sense for these lines, in words for the buyer, or null. */
export function requestProblem(
  request: SupplierRequest,
  lines: readonly LineSnapshot[],
  today: IsoDate,
): string | null {
  if ("askFor" in request && daysBetween(today, request.askFor) < 0) {
    return `${request.askFor} is in the past.`;
  }
  if (request.kind === "split" || request.kind === "reduce") {
    const [line, ...others] = lines;
    if (!line || others.length > 0) return "Pick one line, because the quantity is about one part.";
    if (request.qty >= line.qtyOrdered) {
      return `The quantity has to be fewer than the ${line.qtyOrdered} ordered.`;
    }
    return null;
  }
  if (request.kind === "lead_time") {
    return lines.length === 1 ? null : "Pick one line, because a lead time is about one part.";
  }
  const sooner = request.kind === "expedite";
  const wrong = lines.find(({ promised }) => {
    const days = promised && daysBetween(promised, request.askFor);
    return days !== null && (sooner ? days >= 0 : days <= 0);
  });
  return wrong
    ? `${wrong.key} is promised for ${wrong.promised}, so ${request.askFor} is not ${sooner ? "sooner" : "later"}.`
    : null;
}
