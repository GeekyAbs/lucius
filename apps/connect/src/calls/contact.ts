import { kvs } from "@forge/kvs";
import { capAllows, recentCalls, storageKey } from "@lucius/domain";

const LOCK_TTL = { ttl: { unit: "SECONDS", value: 90 } } as const;
/** TTL deletion is lazy, so an expired lock can linger; take it over after this. */
const LOCK_STALE_MS = 2 * 60 * 1000;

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
  const stamp = now.toISOString();
  try {
    await kvs.set(lock, stamp, { keyPolicy: "FAIL_IF_EXISTS", ...LOCK_TTL });
  } catch {
    const held = await kvs.get(lock);
    if (typeof held !== "string" || Date.now() - Date.parse(held) < LOCK_STALE_MS) return "busy";
    await kvs.set(lock, stamp, LOCK_TTL);
    // Last writer wins, so only the writer whose stamp survived may proceed.
    if ((await kvs.get(lock)) !== stamp) return "busy";
  }

  try {
    const stored = await kvs.get(key);
    const recent = Array.isArray(stored)
      ? stored.filter((at): at is string => typeof at === "string")
      : [];
    if (!capAllows(recent, now, cap)) return "capped";
    await kvs.set(key, [...recentCalls(recent, now), stamp]);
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

/** Gives back the slot for a call that was never placed. */
export async function releaseContactCall(phone: string, at: Date): Promise<void> {
  const key = storageKey.contactCalls(phone);
  try {
    const stored = await kvs.get(key);
    const recent = Array.isArray(stored)
      ? stored.filter((iso): iso is string => typeof iso === "string")
      : [];
    const stamp = at.toISOString();
    await kvs.set(
      key,
      recent.filter((iso) => iso !== stamp),
    );
  } catch (err) {
    console.error(JSON.stringify({ contact: "redacted", release: String(err) }));
  }
}
