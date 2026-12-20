import { graphDocuments, type GraphPo, type Supplier } from "@lucius/domain";

type GraphDocument = ReturnType<typeof graphDocuments>[number];

/** The most objects one `setObjects` call takes. */
const MAX_OBJECTS = 100;

export interface GraphDeps {
  now(): Date;
  /** The connection an admin made, or null before that. */
  connectionId(): Promise<string | null>;
  siteUrl(): Promise<string>;
  suppliers(): Promise<Supplier[]>;
  pos(): Promise<GraphPo[]>;
  /** Pushes documents and returns why any were refused. */
  push(connectionId: string, documents: GraphDocument[]): Promise<string[]>;
}

/** Pushes every PO and its supplier to Teamwork Graph. Null when no admin has connected it. */
export async function syncGraph(deps: GraphDeps): Promise<number | null> {
  const connectionId = await deps.connectionId();
  if (!connectionId) return null;
  // Orders the documents, so it is taken before the reads: a slow sync must not beat a newer one.
  const now = deps.now();
  const [siteUrl, suppliers, pos] = await Promise.all([
    deps.siteUrl(),
    deps.suppliers(),
    deps.pos(),
  ]);
  const documents = graphDocuments({ siteUrl, now, suppliers, pos });
  const refused: string[] = [];
  for (let i = 0; i < documents.length; i += MAX_OBJECTS) {
    refused.push(...(await deps.push(connectionId, documents.slice(i, i + MAX_OBJECTS))));
  }
  if (refused.length > 0) {
    throw new Error(`Teamwork Graph refused ${refused.length} documents, first: ${refused[0]}`);
  }
  return documents.length;
}
