import { randomUUID } from "node:crypto";
import { kvs } from "@forge/kvs";
import { storageKey } from "@lucius/domain";

type Claim = { state?: string; at?: string; token?: string };

/** A poll is capped at 60s, so a claim older than this belongs to a run that died. */
const CLAIM_STALE_MS = 10 * 60 * 1000;

/** One winner per request id, even when two poll invocations overlap. */
export async function claimRequest(id: string): Promise<boolean> {
  const key = storageKey.connectHandled(id);
  const token = randomUUID();
  const marker = { state: "claimed", at: new Date().toISOString(), token };
  try {
    await kvs.set(key, marker, { keyPolicy: "FAIL_IF_EXISTS" });
    return true;
  } catch (err) {
    const seen = (await kvs.get(key)) as Claim | undefined;
    // The write may have committed even though the call errored: then it is ours.
    if (seen?.token === token) return true;
    if (seen === undefined) throw err;
    // A run killed mid-request would otherwise claim it forever. A done or dialled
    // request is never taken over: nothing clears the request, so it would repeat.
    if (seen.state === "claimed" && Date.now() - Date.parse(seen.at ?? "") > CLAIM_STALE_MS) {
      await kvs.set(key, marker);
      // Last writer wins, so only the writer whose token survived may proceed.
      const confirmed = (await kvs.get(key)) as Claim | undefined;
      return confirmed?.token === token;
    }
    return false;
  }
}

/** Gives a claim back so a later poll can retry it. Only the claim's owner should call this. */
export async function releaseRequest(id: string): Promise<void> {
  await kvs.delete(storageKey.connectHandled(id));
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

/** The call is out: keep the claim, but never take it over or repeat it. */
export async function markDialled(id: string, callId: string): Promise<void> {
  await kvs.set(storageKey.connectHandled(id), {
    state: "dialled",
    at: new Date().toISOString(),
    callId,
  });
}
