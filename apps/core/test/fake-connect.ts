import { ConnectMarker, ConnectRequest, type Supplier } from "@lucius/domain";
import type { ConnectDeps } from "../src/connect/request.ts";

/** Connect as core sees it: a marker on the project and the last request written on each PO. */
export function fakeConnect(
  options: { capabilities?: string[] | null; suppliers?: Supplier[]; now?: string } = {},
) {
  const { capabilities = ["call", "track", "quote", "radar"] } = options;
  const requests: { poKey: string; request: ConnectRequest }[] = [];
  const deps: ConnectDeps = {
    marker: async () =>
      capabilities &&
      ConnectMarker.parse({
        accountId: "connect-app",
        installedAt: "2026-12-18T10:00:00Z",
        capabilities,
      }),
    save: async (poKey, request) => void requests.push({ poKey, request }),
    getSupplier: async (id) => options.suppliers?.find((supplier) => supplier.id === id),
    owners: async (keys) =>
      new Map(keys.map((key) => [key, { accountId: "buyer", name: "Priya" }])),
    now: () => new Date(options.now ?? "2026-12-19T10:00:00.000Z"),
  };
  return { deps, requests };
}
