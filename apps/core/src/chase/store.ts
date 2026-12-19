import { kvs } from "@forge/kvs";
import { ChaseState, ConfirmLink, NEW_CHASE, storageKey } from "@lucius/domain";

/**
 * Takes `key` if nobody has it. Scheduled and event triggers can fire twice, so whatever
 * must happen once is claimed first and released if it fails.
 * https://developer.atlassian.com/platform/forge/storage-reference/kvs-api/
 */
export async function claim(key: string, days: number): Promise<boolean> {
  try {
    await kvs.set(key, new Date().toISOString(), {
      keyPolicy: "FAIL_IF_EXISTS",
      ttl: { unit: "DAYS", value: days },
    });
    return true;
  } catch (error) {
    // The docs name no error code for a taken key, so look.
    if ((await kvs.get(key)) !== undefined) return false;
    throw error;
  }
}

export const release = (key: string): Promise<void> => kvs.delete(key);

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
