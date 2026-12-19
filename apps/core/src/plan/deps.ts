import { LineProperty, PROPERTY } from "@lucius/domain";
import { request, searchIssues } from "../jira/client.ts";
import { issuesByKeysJql } from "../jira/links.ts";
import { expediterStore } from "../agent/storage.ts";
import type { PlanDeps } from "./apply.ts";

const issuePath = (key: string) => `/rest/api/3/issue/${encodeURIComponent(key)}`;

/** Production wiring: Jira REST and Forge storage, all as the app. */
export const forgePlanDeps: PlanDeps = {
  fetchIssues: async (keys) =>
    keys.length > 0 ? (await searchIssues(issuesByKeysJql(keys), keys.length, true)).issues : [],
  async saveLine(line) {
    const { key, promised: _, ...rest } = line;
    await request(`${issuePath(key)}/properties/${PROPERTY.line}`, {
      method: "PUT",
      body: LineProperty.parse(rest),
      asApp: true,
    });
  },
  setDue: (key, due) =>
    request(issuePath(key), { method: "PUT", body: { fields: { duedate: due } }, asApp: true }),
  comment: (key, body, internal) =>
    request(`${issuePath(key)}/comment`, {
      method: "POST",
      body: {
        body,
        ...(internal === undefined
          ? {}
          : { properties: [{ key: "sd.public.comment", value: { internal } }] }),
      },
      asApp: true,
    }),
  saveCard: (card) => expediterStore.saveReviewCard(card),
  supplierName: async (po) =>
    (await expediterStore.getSupplier(po.supplierId))?.name ?? po.supplierId,
  now: () => new Date(),
};
