import type { ConnectRequest, LineSnapshot } from "@lucius/domain";

interface CallBrief {
  /** The first thing the supplier hears. */
  opening: string;
  /** Values for the `{{variables}}` in the agent's prompt, see docs/retell-agent.md. */
  variables: Record<string, string>;
}

/**
 * What the assistant knows on a call. A quote goes to another supplier, so it must not learn
 * whose order this is, that it is late, or what was promised.
 */
export function callBrief(
  { supplier, buyer, reason }: ConnectRequest,
  poNumber: string,
  lines: LineSnapshot[],
  tracking: Record<string, string>,
  source: "call" | "quote",
): CallBrief {
  const buyerName = buyer?.name ?? "the procurement team";
  const parts = lines.map(
    (line) => `${line.partNumber} "${line.description}", ${line.qtyOrdered} ${line.uom}`,
  );
  const who = `Hi, this is Lucius, an AI assistant calling for ${buyerName}`;
  const ask = supplier ? ` Am I speaking with ${supplier.contactName}?` : "";
  const variables = {
    supplier_name: supplier?.name ?? "the supplier",
    contact_name: supplier?.contactName ?? "there",
    buyer_name: buyerName,
    // Retell's own clock and calendar follow this, so "Friday" means the supplier's Friday.
    ...(supplier?.timezone ? { system_timezone: supplier.timezone } : {}),
  };

  if (source === "quote") {
    return {
      opening: `${who} to ask for a quote.${ask}`,
      variables: { ...variables, call_kind: "quote", line_details: parts.join("; ") },
    };
  }
  return {
    opening: `${who} about purchase order ${poNumber}.${ask}`,
    variables: {
      ...variables,
      ...tracking,
      call_kind: "late order",
      po_number: poNumber,
      reason,
      line_details: lines
        .map(
          (line, i) => `line ${line.lineNo}: ${parts[i]}, promised ${line.promised ?? "no date"}`,
        )
        .join("; "),
    },
  };
}
