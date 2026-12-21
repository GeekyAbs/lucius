import {
  daysBetween,
  type IsoDate,
  type LineSnapshot,
  type PoProperty,
  type SupplierRequest,
} from "@lucius/domain";
import { adf, type AdfDoc, type Inline } from "../jira/comment.ts";

/** Never reworded: every email says an AI sent it. */
export const SIGNATURE = "Sent by Lucius, an automated assistant, on behalf of the buyer.";

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

const requestText = (request: SupplierRequest, [line]: readonly LineSnapshot[]) => {
  const ordered = line?.qtyOrdered ?? 0;
  switch (request.kind) {
    case "expedite":
      return `Our build moved up. Can you ship by ${request.askFor} instead? If not the full quantity, how many could ship by then, and when would the rest follow?`;
    case "push_out":
      return `Our build moved back, so you may ship as late as ${request.askFor} if that helps you. Please tell us which date you will hold.`;
    case "split":
      return `Can you ship ${request.qty} of the ${ordered} by ${request.askFor}, and the other ${ordered - request.qty} later? Please give us a date for each part.`;
    case "reduce":
      return `We now need ${request.qty} of this part instead of ${ordered}. Can you change the order to that, and does your ship date still hold?`;
    case "lead_time":
      return "What is your current lead time for this part, in days or weeks, if we ordered more today? This is only a question, not a change to the order.";
  }
};

/** One line as the supplier reads it. A dispute replaces the date: that shipment already came. */
function lineText(line: LineSnapshot, late: boolean): string {
  const { lineNo, qtyOrdered, uom, partNumber, description, promised, dispute } = line;
  const part = `Line ${lineNo}: ${qtyOrdered} ${uom} ${partNumber} ${description}`;
  if (line.status === "disputed" && dispute) {
    return `${part}: ${dispute.usable} of ${qtyOrdered} arrived usable (${dispute.problem.replace(/`/g, "")}). When will the other ${qtyOrdered - dispute.usable} ship?`;
  }
  return `${part}, ${promised ? `promised ${promised}${late ? ", now late" : ""}` : "no ship date yet"}.`;
}

/** The email the supplier reads: every line asked about, each with its own link. */
export function chaseText(input: {
  po: PoProperty;
  contactName?: string;
  lines: readonly { line: LineSnapshot; url: string }[];
  reason?: string;
  request?: SupplierRequest;
  today: IsoDate;
}): AdfDoc {
  const { po, contactName, lines, reason, request, today } = input;
  const why = oneLine((reason ?? "").replace(/`/g, ""));
  const rows = lines.map(({ line, url }): Inline[] => {
    const late = line.promised !== null && daysBetween(line.promised, today) > 0;
    const ask = late || !line.promised || request || line.status === "disputed";
    // Their answer is a number of days, which the page behind the link does not take.
    if (request?.kind === "lead_time") return [oneLine(lineText(line, late))];
    return [
      oneLine(lineText(line, late)),
      " ",
      {
        link: url,
        text: ask ? "Give a ship date" : "Confirm or change this date",
      },
    ];
  });
  return adf([
    [contactName ? `Hello ${contactName},` : "Hello,"],
    [`We need an update on purchase order ${po.poNumber}.`],
    ...rows,
    request
      ? [
          requestText(
            request,
            lines.map(({ line }) => line),
          ),
        ]
      : [],
    why ? [`Reason: ${why}`] : [],
    [
      request?.kind === "lead_time"
        ? "Reply to this email with the answer."
        : "You can also reply to this email with the ship date and the quantity you can commit to.",
    ],
    [SIGNATURE],
  ]);
}
