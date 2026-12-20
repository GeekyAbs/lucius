import { PROPERTY } from "@lucius/domain";
import { expediterStore } from "../agent/storage.ts";
import { request } from "../jira/client.ts";
import { owners } from "../jira/owners.ts";
import { connectMarker } from "../jira/po.ts";
import type { ConnectDeps } from "./request.ts";

export const forgeConnectDeps: ConnectDeps = {
  marker: connectMarker,
  save: (poKey, body) =>
    request(`/rest/api/3/issue/${encodeURIComponent(poKey)}/properties/${PROPERTY.request}`, {
      method: "PUT",
      body,
      asApp: true,
    }),
  getSupplier: (id) => expediterStore.getSupplier(id),
  owners,
  now: () => new Date(),
};
