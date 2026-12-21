import {
  IsoDate,
  IsoDateTime,
  afterChase,
  storageKey,
  tooSoon,
  type IssueKey,
  type LineSnapshot,
  type PoProperty,
  type SupplierRequest,
} from "@lucius/domain";
import type { ChaseDeps } from "./deps.ts";
import { chaseText } from "./text.ts";

const LINK_DAYS = 14;
const DAY_MS = 86_400_000;

export class ChaseTooSoonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChaseTooSoonError";
  }
}

/** One public comment on the PO, which JSM emails to the supplier. */
export async function sendChase(
  deps: ChaseDeps,
  chase: {
    poKey: IssueKey;
    po: PoProperty;
    lines: readonly LineSnapshot[];
    reason?: string;
    request?: SupplierRequest;
  },
): Promise<{ commentId: string }> {
  const { poKey, po, reason, request } = chase;
  const now = deps.now();
  const state = await deps.getState(poKey);
  const slot = storageKey.chaseSlot(poKey, state.lastChasedAt);
  if (tooSoon(state, now)) {
    throw new ChaseTooSoonError(`${poKey} was already chased in the last 24 hours.`);
  }
  if (!(await deps.claim(slot))) {
    throw new ChaseTooSoonError(`${poKey} is being chased right now.`);
  }

  let posting = false;
  try {
    const [url, supplier] = await Promise.all([
      // The confirm page takes a date, and a lead time is a number of days.
      request?.kind === "lead_time" ? null : deps.confirmUrl(),
      deps.getSupplier(po.supplierId),
    ]);
    const expiresAt = IsoDateTime.parse(new Date(now.getTime() + LINK_DAYS * DAY_MS).toISOString());
    const lines = await Promise.all(
      chase.lines.map(async (line) => {
        if (!url) return { line };
        const token = deps.newToken();
        // A request names two dates, and a disputed line needs a new one, so "that date holds" would
        // say nothing: their page asks for a date.
        const promised = request || line.status === "disputed" ? null : line.promised;
        const link = { poKey, lineKey: line.key, promised, expiresAt };
        await deps.saveLink(token, link, LINK_DAYS);
        return { line, url: `${url}?t=${token}` };
      }),
    );
    const contactName = supplier?.contacts[0]?.name;
    const english = chaseText({
      po,
      lines,
      today: IsoDate.parse(now.toISOString().slice(0, 10)),
      ...(contactName ? { contactName } : {}),
      ...(reason ? { reason } : {}),
      ...(request ? { request } : {}),
    });

    const body = supplier ? await deps.reword(english, supplier) : english;

    // Counted before it is posted: a crash in between costs a day, not a second email.
    const keys = lines.map(({ line }) => line.key);
    await deps.saveState(poKey, afterChase(state, keys, now));
    posting = true;
    const { id } = await deps.comment(poKey, body, true);
    await deps.finish(slot, 2);
    return { commentId: id };
  } catch (error) {
    // Undone only when Jira surely has no comment; otherwise the supplier could get two emails.
    const status = (error as { status?: number }).status ?? 0;
    if (!posting || (status >= 400 && status < 500)) {
      await deps.release(slot);
      await deps.saveState(poKey, state);
    }
    throw error;
  }
}
