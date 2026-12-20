import type { IssueKey } from "../primitives/ids.ts";
import type { LineSnapshot, PoProperty } from "../model/po.ts";
import type { Supplier } from "../model/supplier.ts";

/** A PO as the connector pushes it: its lines and the build work they block. */
export interface GraphPo {
  key: IssueKey;
  po: PoProperty;
  lines: readonly LineSnapshot[];
  blocks: readonly string[];
}

/**
 * POs and suppliers as Teamwork Graph documents, each linked to the Jira work it holds up.
 * Documents, because work-item objects cannot be linked to Jira issues:
 * https://developer.atlassian.com/platform/teamwork-graph/create-relationships/
 * Everyone on the site can find these, so prices and contact details stay out.
 */
export function graphDocuments(input: {
  siteUrl: string;
  now: Date;
  suppliers: readonly Supplier[];
  pos: readonly GraphPo[];
}) {
  const { siteUrl, now, suppliers, pos } = input;
  const at = now.toISOString();
  const document = (doc: {
    id: string;
    displayName: string;
    url: string;
    text: string;
    issues: readonly string[];
  }) => ({
    schemaVersion: "1.0",
    id: doc.id,
    updateSequenceNumber: now.getTime(),
    displayName: doc.displayName,
    url: doc.url,
    createdAt: at,
    lastUpdatedAt: at,
    permissions: [{ accessControls: [{ principals: [{ type: "ATLASSIAN_WORKSPACE" as const }] }] }],
    associations: {
      updateSequenceNumber: now.getTime(),
      lastUpdatedAt: at,
      // The graph takes at most 500 links per document.
      set: [{ associationType: "issueIdOrKeys", values: [...new Set(doc.issues)].slice(0, 500) }],
    },
    "atlassian:document": {
      type: { category: "DOCUMENT" as const, mimeType: "text/plain" },
      content: { mimeType: "text/plain", text: doc.text },
    },
  });

  const names = new Map(suppliers.map(({ id, name }) => [id, name]));
  const ordersOf = Map.groupBy(pos, ({ po }) => po.supplierId);

  return [
    ...suppliers.flatMap((supplier) => {
      const orders = ordersOf.get(supplier.id);
      if (!orders) return [];
      const keys = orders.map(({ key }) => key);
      return document({
        id: `supplier:${supplier.id}`,
        displayName: `${supplier.name} (supplier)`,
        url: `${siteUrl}/issues/?jql=${encodeURIComponent(`key in (${keys.join(", ")})`)}`,
        text: `${supplier.name}, supplier in ${supplier.country}. Purchase orders: ${orders
          .map(({ key, po }) => `${po.poNumber} (${key})`)
          .join(", ")}.`,
        issues: orders.flatMap(({ key, blocks }) => [key, ...blocks]),
      });
    }),
    ...pos.map(({ key, po, lines, blocks }) => {
      const name = names.get(po.supplierId);
      return {
        ...document({
          id: `po:${key}`,
          displayName: name ? `${po.poNumber}, ${name}` : po.poNumber,
          url: `${siteUrl}/browse/${key}`,
          text: [
            `Purchase order ${po.poNumber}${name ? `, ordered from ${name}` : ""}:`,
            ...lines.map(
              (line) =>
                `Line ${line.lineNo}: ${line.qtyOrdered} ${line.uom} ${line.partNumber} ${line.description}, ${line.status}, promised ${line.promised ?? "no date"}, predicted ${line.predicted ?? "unknown"}.`,
            ),
            ...(blocks.length > 0 ? [`Holds up ${blocks.join(", ")}.`] : []),
          ].join("\n"),
          issues: [key, ...lines.map((line) => line.key), ...blocks],
        }),
        ...(name && {
          parentKey: {
            type: "atlassian:document",
            value: { entityId: `supplier:${po.supplierId}` },
          },
        }),
      };
    }),
  ];
}
