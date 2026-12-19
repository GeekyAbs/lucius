import { randomUUID } from "node:crypto";
import { kvs } from "@forge/kvs";
import { capAllows, storageKey } from "@lucius/domain";

type Claim = { state?: string; at?: string; token?: string };

const DAY_MS = 24 * 60 * 60 * 1000;
const LOCK_TTL = { ttl: { unit: "SECONDS", value: 90 } } as const;

/** One winner per request id, even when two poll invocations overlap. */
export async function claimRequest(id: string): Promise<boolean> {
  const key = storageKey.connectHandled(id);
  const token = randomUUID();
  try {
    await kvs.set(
      key,
      { state: "claimed", at: new Date().toISOString(), token },
      { keyPolicy: "FAIL_IF_EXISTS" },
    );
    return true;
  } catch (err) {
    const seen = (await kvs.get(key)) as Claim | undefined;
    // The write may have committed even though the call errored: then it is ours.
    if (seen?.token === token) return true;
    if (seen !== undefined) return false;
    throw err;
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
    const cutoff = now.getTime() - DAY_MS;
    const kept = recent.filter((iso) => Date.parse(iso) > cutoff);
    await kvs.set(key, [...kept, now.toISOString()]);
    return "ok";
  } finally {
    await kvs.delete(lock).catch(() => undefined);
  }
}
