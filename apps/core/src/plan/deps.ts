import { ItemDelay, LineProperty, PROPERTY, storageKey } from "@lucius/domain";
import { request, searchIssues } from "../jira/client.ts";
import { commentPayload } from "../jira/comment.ts";
import { issuesByKeysJql } from "../jira/links.ts";
import { kvs } from "@forge/kvs";
import { expediterStore, read } from "../agent/storage.ts";
import { pushOut } from "../chase/store.ts";
import type { PlanDeps } from "./apply.ts";

const issuePath = (key: string) => `/rest/api/3/issue/${encodeURIComponent(key)}`;

/** Production wiring: Jira REST and Forge storage, all as the app. */
export const forgePlanDeps: PlanDeps = {
  fetchIssues: async (keys) =>
    keys.length > 0
      ? (await searchIssues(issuesByKeysJql(keys), keys.length, { asApp: true })).issues
      : [],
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
  setReleaseDate: (id, date) =>
    request(`/rest/api/3/version/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: { releaseDate: date },
      asApp: true,
    }),
  comment: (key, body, internal) =>
    request(`${issuePath(key)}/comment`, {
      method: "POST",
      body: internal === undefined ? { body } : commentPayload(body, !internal),
      asApp: true,
    }),
  getDelay: async (key) => (await read(ItemDelay, storageKey.itemDelay(key))) ?? null,
  async saveDelay(key, delay) {
    await kvs.set(storageKey.itemDelay(key), delay);
  },
  saveCard: (card) => expediterStore.saveReviewCard(card),
  pushOut,
  getHistory: (supplierId) => expediterStore.getHistory(supplierId),
  updateHistory: (supplierId, change) => expediterStore.updateHistory(supplierId, change),
  supplierName: async (po) =>
    (await expediterStore.getSupplier(po.supplierId))?.name ?? po.supplierId,
  now: () => new Date(),
};
