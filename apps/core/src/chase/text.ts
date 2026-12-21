import {
  daysBetween,
  type BuildAsk,
  type IsoDate,
  type LineSnapshot,
  type PoProperty,
} from "@lucius/domain";
import { adf, type AdfDoc, type Inline } from "../jira/comment.ts";

/** Never reworded: every email says an AI sent it. */
export const SIGNATURE = "Sent by Lucius, an automated assistant, on behalf of the buyer.";

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** What the buyer wants from one line because the build moved. */
export type BuildRequest = Pick<BuildAsk, "playbook" | "askFor">;

const requestText = ({ playbook, askFor }: BuildRequest) =>
  playbook === "expedite"
    ? `Our build moved up. Can you ship by ${askFor} instead? If not the full quantity, how many could ship by then, and when would the rest follow?`
    : `Our build moved back, so you may ship as late as ${askFor} if that helps you. Please tell us which date you will hold.`;

/** The email the supplier reads: every line asked about, each with its own link. */
export function chaseText(input: {
  po: PoProperty;
  contactName?: string;
  lines: readonly { line: LineSnapshot; url: string }[];
  reason?: string;
  request?: BuildRequest;
  today: IsoDate;
}): AdfDoc {
  const { po, contactName, lines, reason, request, today } = input;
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
        text:
          late || !line.promised || request ? "Give a ship date" : "Confirm or change this date",
      },
    ];
  });
  return adf([
    [contactName ? `Hello ${contactName},` : "Hello,"],
    [`We need an update on purchase order ${po.poNumber}.`],
    ...rows,
    request ? [requestText(request)] : [],
    why ? [`Reason: ${why}`] : [],
    ["You can also reply to this email with the ship date and the quantity you can commit to."],
    [SIGNATURE],
  ]);
}
