import { randomUUID } from "node:crypto";
import { kvs } from "@forge/kvs";
import { type ConnectRequest, storageKey } from "@lucius/domain";
import { addComment, textAdf } from "./jira/comment.ts";

type Claim = { state?: string; at?: string; token?: string };

/** A poll runs for at most 5 minutes; a claim twice that old belongs to a run that died. */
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

/** The work is already out by now, and a lost write would repeat it, so one failure is not the end. */
async function settle(id: string, value: object): Promise<void> {
  const write = () =>
    kvs.set(storageKey.connectHandled(id), { ...value, at: new Date().toISOString() });
  await write().catch(write).catch(write);
}

export const markRequestDone = (id: string): Promise<void> => settle(id, { state: "done" });

export async function isDone(id: string): Promise<boolean> {
  return (await kvs.get<Claim>(storageKey.connectHandled(id)))?.state === "done";
}

/** Says on the PO why nothing happened, once, and closes the request. */
export async function refuse(poKey: string, request: ConnectRequest, why: string): Promise<void> {
  if (!(await claimRequest(request.id))) return;
  await closeWith(poKey, request, why);
}

/** Same for a request this run already claimed. */
export async function closeWith(
  poKey: string,
  request: ConnectRequest,
  why: string,
): Promise<void> {
  try {
    await addComment(poKey, textAdf(`I could not ${why}.`));
  } catch (err) {
    await releaseRequest(request.id);
    throw err;
  }
  await markRequestDone(request.id);
}

/** The call is out: keep the claim, but never take it over or repeat it. */
export const markDialled = (id: string, callId: string): Promise<void> =>
  settle(id, { state: "dialled", callId });
