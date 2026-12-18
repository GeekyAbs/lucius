import { kvs } from "@forge/kvs";
import { storageKey } from "@lucius/domain";

/** One winner per request id, even when two poll invocations overlap. */
export async function claimRequest(id: string): Promise<boolean> {
  const key = storageKey.connectHandled(id);
  try {
    await kvs.set(
      key,
      { state: "claimed", at: new Date().toISOString() },
      { keyPolicy: "FAIL_IF_EXISTS" },
    );
    return true;
  } catch (err) {
    if ((await kvs.get(key)) !== undefined) return false;
    throw err;
  }
}

export async function markRequestDone(
  id: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  await kvs.set(storageKey.connectHandled(id), {
    state: "done",
    at: new Date().toISOString(),
    ...extra,
  });
}
