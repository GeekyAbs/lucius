import { WhereConditions, kvs } from "@forge/kvs";
import {
  BuildAsk,
  ChaseState,
  ConfirmLink,
  NEW_CHASE,
  storageKey,
  type IsoDate,
} from "@lucius/domain";

/** Longer than any function may run, so a claim this old belongs to a run that died. */
const LEASE_MS = 15 * 60_000;

/**
 * Takes `key` if nobody has it. Triggers can fire twice, so whatever must happen once is
 * claimed first, then finished, or released if it failed.
 * https://developer.atlassian.com/platform/forge/storage-reference/kvs-api/
 */
export async function claim(key: string): Promise<boolean> {
  const held = { until: Date.now() + LEASE_MS };
  try {
    await kvs.set(key, held, { keyPolicy: "FAIL_IF_EXISTS" });
    return true;
  } catch (error) {
    // The docs name no error code for a taken key, so look.
    const holder = await kvs.get<{ until?: number }>(key);
    if (holder === undefined) throw error;
    if (holder.until === undefined || holder.until > Date.now()) return false;
    await kvs.set(key, held);
    return true;
  }
}

const bestEffort = (event: string, key: string, write: Promise<void>) =>
  write.catch((error: unknown) =>
    // Only the kind of key: a confirm key holds the link's token.
    console.error(JSON.stringify({ event, kind: key.split(":")[0], message: String(error) })),
  );

/** Makes a claim permanent; storage drops it after `days`. Never throws: the work is already out. */
export const finish = (key: string, days: number): Promise<void> =>
  bestEffort(
    "claim.finish_failed",
    key,
    kvs.set(key, { done: true }, { ttl: { unit: "DAYS", value: days } }),
  );

/** Never throws: a claim that cannot be released runs out on its own. */
export const release = (key: string): Promise<void> =>
  bestEffort("claim.release_failed", key, kvs.delete(key));

export async function getState(poKey: string): Promise<ChaseState> {
  const key = storageKey.chase(poKey);
  const raw = await kvs.get(key);
  if (raw === undefined) return NEW_CHASE;
  return ChaseState.parse(raw);
}

export const saveState = (poKey: string, state: ChaseState): Promise<void> =>
  kvs.set(storageKey.chase(poKey), state);

export const getLink = async (token: string): Promise<ConfirmLink | undefined> =>
  ConfirmLink.safeParse(await kvs.get(storageKey.confirm(token))).data;

export const saveLink = (token: string, link: ConfirmLink, days: number): Promise<void> =>
  kvs.set(storageKey.confirm(token), link, { ttl: { unit: "DAYS", value: days } });

/** Requests raised on one PO because the build moved, one per line. */
export async function getAsks(poKey: string): Promise<BuildAsk[]> {
  const { results } = await kvs
    .query()
    .where("key", WhereConditions.beginsWith(storageKey.asksOf(poKey)))
    .limit(100)
    .getMany<unknown>();
  return results.flatMap(({ value }) => BuildAsk.safeParse(value).data ?? []);
}

export const saveAsk = (ask: BuildAsk): Promise<void> =>
  kvs.set(storageKey.ask(ask.poKey, ask.lineKey), ask);

/** The date a supplier may ship by because we offered it, or null. */
export async function agreedDate(poKey: string, lineKey: string): Promise<IsoDate | null> {
  const ask = BuildAsk.safeParse(await kvs.get(storageKey.ask(poKey, lineKey))).data;
  return ask?.playbook === "push_out" && ask.status === "sent" ? ask.askFor : null;
}
