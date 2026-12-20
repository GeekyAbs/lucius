import { randomUUID } from "node:crypto";
import { kvs } from "@forge/kvs";
import { capAllows, recentCalls, storageKey } from "@lucius/domain";

type Claim = { state?: string; at?: string; token?: string };

const LOCK_TTL = { ttl: { unit: "SECONDS", value: 90 } } as const;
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
    // A run killed mid-request would otherwise claim it forever.
    if (Date.now() - Date.parse(seen.at ?? "") > CLAIM_STALE_MS) {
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

/**
 * Reserves one slot in the contact's 24h cap before dialling. The short lock makes
 * check-and-record atomic enough that two requests for one number cannot both pass.
 * `busy` means another invocation holds the contact; retry on the next poll.
 */
export async function reserveContactCall(
  phone: string,
  now: Date,
  cap: number,
): Promise<"ok" | "capped" | "busy"> {
  const key = storageKey.contactCalls(phone);
  const lock = `${key}:lock`;
  try {
    await kvs.set(lock, now.toISOString(), { keyPolicy: "FAIL_IF_EXISTS", ...LOCK_TTL });
  } catch {
    return "busy";
  }

  try {
    const stored = await kvs.get(key);
    const recent = Array.isArray(stored)
      ? stored.filter((at): at is string => typeof at === "string")
      : [];
    if (!capAllows(recent, now, cap)) return "capped";
    await kvs.set(key, [...recentCalls(recent, now), now.toISOString()]);
    return "ok";
  } catch (err) {
    // A storage error must not leave the already-claimed request stuck: the caller
    // releases on anything but "ok", and the next poll retries.
    console.error(JSON.stringify({ contact: "redacted", reserve: String(err) }));
    return "busy";
  } finally {
    await kvs.delete(lock).catch(() => undefined);
  }
}
