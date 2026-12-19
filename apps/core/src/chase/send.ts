import {
  IsoDate,
  IsoDateTime,
  afterChase,
  storageKey,
  tooSoon,
  type IssueKey,
  type LineSnapshot,
  type PoProperty,
} from "@lucius/domain";
import type { ChaseDeps } from "./deps.ts";
import { chaseText } from "./text.ts";

const LINK_DAYS = 14;
const DAY_MS = 86_400_000;

export class ChaseTooSoonError extends Error {
  constructor(poKey: string) {
    super(`${poKey} was already chased in the last 24 hours.`);
    this.name = "ChaseTooSoonError";
  }
}

/** One public comment on the PO, which JSM emails to the supplier. */
export async function sendChase(
  deps: ChaseDeps,
  chase: { poKey: IssueKey; po: PoProperty; lines: readonly LineSnapshot[]; reason?: string },
): Promise<{ commentId: string }> {
  const { poKey, po, reason } = chase;
  const now = deps.now();
  const state = await deps.getState(poKey);
  const slot = storageKey.chaseSlot(poKey, state.lastChasedAt);
  if (tooSoon(state, now) || !(await deps.claim(slot, 2))) throw new ChaseTooSoonError(poKey);

  try {
    const [url, supplier] = await Promise.all([deps.confirmUrl(), deps.getSupplier(po.supplierId)]);
    const expiresAt = IsoDateTime.parse(new Date(now.getTime() + LINK_DAYS * DAY_MS).toISOString());
    const lines = await Promise.all(
      chase.lines.map(async (line) => {
        const token = deps.newToken();
        const link = { poKey, lineKey: line.key, promised: line.promised, expiresAt };
        await deps.saveLink(token, link, LINK_DAYS);
        return { line, url: `${url}?t=${token}` };
      }),
    );
    const contactName = supplier?.contacts[0]?.name;
    const body = chaseText({
      po,
      lines,
      today: IsoDate.parse(now.toISOString().slice(0, 10)),
      ...(contactName ? { contactName } : {}),
      ...(reason ? { reason } : {}),
    });

    // Counted before it is posted: a crash in between costs a day, not a second email.
    const keys = lines.map(({ line }) => line.key);
    await deps.saveState(poKey, afterChase(state, keys, now));
    const { id } = await deps.comment(poKey, body, true);
    return { commentId: id };
  } catch (error) {
    await deps.saveState(poKey, state);
    await deps.release(slot);
    throw error;
  }
}
