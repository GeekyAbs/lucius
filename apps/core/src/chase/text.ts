import { daysBetween, type IsoDate, type LineSnapshot, type PoProperty } from "@lucius/domain";
import { adf, type AdfDoc, type Inline } from "../jira/comment.ts";

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** The email the supplier reads: every line asked about, each with its own link. */
export function chaseText(input: {
  po: PoProperty;
  contactName?: string;
  lines: readonly { line: LineSnapshot; url: string }[];
  reason?: string;
  today: IsoDate;
}): AdfDoc {
  const { po, contactName, lines, reason, today } = input;
  const why = oneLine((reason ?? "").replace(/`/g, ""));
  const rows = lines.map(({ line, url }): Inline[] => {
    const late = line.promised !== null && daysBetween(line.promised, today) > 0;
    const date = line.promised
      ? `promised ${line.promised}${late ? ", now late" : ""}`
      : "no ship date yet";
    return [
      oneLine(
        `Line ${line.lineNo}: ${line.qtyOrdered} ${line.uom} ${line.partNumber} ${line.description}, ${date}.`,
      ),
      " ",
      {
        link: url,
        text: late || !line.promised ? "Give a ship date" : "Confirm or change this date",
      },
    ];
  });
  return adf([
    [contactName ? `Hello ${contactName},` : "Hello,"],
    [`We need an update on purchase order ${po.poNumber}.`],
    ...rows,
    why ? [`Reason: ${why}`] : [],
    ["You can also reply to this email with the ship date and the quantity you can commit to."],
    ["Sent by Lucius, an automated assistant, on behalf of the buyer."],
  ]);
}
