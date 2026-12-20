import { kvs } from "@forge/kvs";
import { graph } from "@forge/teamwork-graph";
import { IssueKey, storageKey } from "@lucius/domain";
import { expediterStore } from "../agent/storage.ts";
import { inBatches } from "../batch.ts";
import { request, searchIssues } from "../jira/client.ts";
import { allLinesJql, blockedIssueKeys } from "../jira/links.ts";
import { loadPo } from "../jira/po.ts";
import { logFailure } from "../log.ts";
import type { GraphDeps } from "./sync.ts";
import { syncGraph } from "./sync.ts";

const MAX_LINES = 1000;

export const forgeGraphDeps: GraphDeps = {
  now: () => new Date(),
  connectionId: async () => (await kvs.get<string>(storageKey.graphConnection())) ?? null,
  siteUrl: async () =>
    (await request<{ baseUrl: string }>("/rest/api/3/serverInfo", { asApp: true })).baseUrl,
  suppliers: () => expediterStore.listSuppliers(),
  async pos() {
    const found = await searchIssues(allLinesJql(), MAX_LINES, { asApp: true });
    if (found.truncated) console.warn(JSON.stringify({ event: "graph.truncated", MAX_LINES }));
    const byPo = Map.groupBy(found.issues, ({ fields }) => fields.parent?.key);
    const pos = await inBatches([...byPo], async ([parent, lines]) => {
      const key = IssueKey.safeParse(parent).data;
      const loaded = key && (await loadPo(key));
      if (!loaded) return [];
      const blocks = [...new Set(lines.flatMap(blockedIssueKeys))];
      return [{ key, po: loaded.po, lines: loaded.lines, blocks }];
    });
    return pos.flat();
  },
  async push(connectionId, objects) {
    const { success, results, error } = await graph.setObjects({ connectionId, objects });
    const rejected = (results?.rejected ?? []).map(
      ({ key, errors }) =>
        `${Object.values(key.entityId).join("/")}: ${errors.map(({ message }) => message).join("; ")}`,
    );
    return success || rejected.length > 0 ? rejected : [error ?? "unknown error"];
  },
};

/**
 * An admin connected, changed or removed the connection in Atlassian Administration.
 * On removal Atlassian deletes the pushed documents itself.
 * https://developer.atlassian.com/platform/forge/manifest-reference/modules/teamwork-graph-connector/
 */
export async function onGraphConnection(event: {
  action: "CREATED" | "UPDATED" | "DELETED";
  connectionId: string;
}): Promise<{ success: boolean }> {
  const key = storageKey.graphConnection();
  if (event.action === "DELETED") {
    if ((await kvs.get(key)) === event.connectionId) await kvs.delete(key);
    return { success: true };
  }
  await kvs.set(key, event.connectionId);
  await syncQuietly();
  return { success: true };
}

/** A push that fails is logged and tried again by the hourly watch. */
export async function syncQuietly(): Promise<void> {
  try {
    const pushed = await syncGraph(forgeGraphDeps);
    if (pushed !== null) console.log(JSON.stringify({ event: "graph.synced", pushed }));
  } catch (error) {
    logFailure("graph.sync_failed", "graph", error);
  }
}
