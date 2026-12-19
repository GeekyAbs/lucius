import { z } from "zod";
import { IsoDate, IsoDateTime, IssueKey, daysBetween } from "../primitives/ids.ts";
import type { Change } from "../reader/change.ts";
import type { LineSnapshot } from "./po.ts";
import type { Supplier } from "./supplier.ts";

const HOUR_MS = 3_600_000;
const MAX_UNANSWERED = 3;
/** Reply time assumed for a supplier with no record. */
const DEFAULT_REPLY_HOURS = 48;

/** What Lucius remembers about chasing one PO. */
export const ChaseState = z.object({
  lastChasedAt: IsoDateTime.nullable(),
  /** Chases sent since the supplier last replied. */
  unanswered: z.int().nonnegative(),
  /** Lines the supplier asked to be left alone until a date. */
  checkBack: z.record(IssueKey, IsoDate),
  /** The buyer has been told the supplier went quiet. */
  gaveUp: z.boolean(),
});
export type ChaseState = z.infer<typeof ChaseState>;

export const NEW_CHASE: ChaseState = {
  lastChasedAt: null,
  unanswered: 0,
  checkBack: {},
  gaveUp: false,
};

/** What a confirm link stands for. Storage expiry is lazy, so the link carries its own. */
export const ConfirmLink = z.object({
  poKey: IssueKey,
  lineKey: IssueKey,
  /** The date the email showed, so an old link cannot confirm a newer one. */
  promised: IsoDate.nullable(),
  expiresAt: IsoDateTime,
});
export type ConfirmLink = z.infer<typeof ConfirmLink>;

export interface DueLine {
  line: LineSnapshot;
  reason: "past_due" | "unconfirmed" | "check_back";
}

/** Lines worth asking the supplier about today. */
export function dueLines(
  lines: readonly LineSnapshot[],
  checkBack: ChaseState["checkBack"],
  today: IsoDate,
): DueLine[] {
  return lines.flatMap((line): DueLine[] => {
    if (line.status === "received") return [];
    const back = checkBack[line.key];
    if (back) return daysBetween(today, back) > 0 ? [] : [{ line, reason: "check_back" }];
    if (line.promised && daysBetween(line.promised, today) > 0) {
      return [{ line, reason: "past_due" }];
    }
    return line.status === "pending" ? [{ line, reason: "unconfirmed" }] : [];
  });
}

const hoursSince = (from: string, now: Date) => (now.getTime() - Date.parse(from)) / HOUR_MS;

/** At most one chase per PO in 24 hours, whoever asks for it. */
export const tooSoon = (state: ChaseState, now: Date) =>
  state.lastChasedAt !== null && hoursSince(state.lastChasedAt, now) < 24;

export interface ChaseDecision {
  /** `list` means a person decides: the supplier is on `assist` or has no record. */
  action: "send" | "list" | "give_up" | "wait" | "none";
  due: DueLine[];
}

/** What the watch does about one PO now. */
export function chaseDecision(input: {
  lines: readonly LineSnapshot[];
  state: ChaseState;
  supplier: Supplier | null;
  orderedOn: IsoDate;
  /** Lines with an open review card: the buyer owes the next move, not the supplier. */
  heldLines: ReadonlySet<string>;
  now: Date;
}): ChaseDecision {
  const { state, supplier, now } = input;
  const today = IsoDate.parse(now.toISOString().slice(0, 10));
  const due = dueLines(input.lines, state.checkBack, today).filter(
    ({ line }) => !input.heldLines.has(line.key),
  );
  if (due.length === 0 || supplier?.autonomy === "off") return { action: "none", due: [] };

  const replyHours = supplier?.typicalReplyHours ?? DEFAULT_REPLY_HOURS;
  // Before the first chase only an order nobody could have confirmed yet has to wait.
  const waiting = state.lastChasedAt
    ? tooSoon(state, now) || hoursSince(state.lastChasedAt, now) < replyHours
    : due.every(({ reason }) => reason === "unconfirmed") &&
      hoursSince(input.orderedOn, now) < replyHours;
  if (waiting) return { action: "wait", due };
  if (supplier?.autonomy !== "lead") return { action: "list", due };
  return { action: state.unanswered >= MAX_UNANSWERED ? "give_up" : "send", due };
}

const omit = (checkBack: ChaseState["checkBack"], keys: ReadonlySet<string>) =>
  Object.fromEntries(Object.entries(checkBack).filter(([key]) => !keys.has(key)));

export const afterChase = (
  state: ChaseState,
  lineKeys: readonly string[],
  now: Date,
): ChaseState => ({
  ...state,
  lastChasedAt: IsoDateTime.parse(now.toISOString()),
  unanswered: state.unanswered + 1,
  checkBack: omit(state.checkBack, new Set(lineKeys)),
});

/** A reply ends the silence. A new date or a confirmation replaces an older check-back on that line. */
export function afterReply(state: ChaseState, changes: readonly Change[]): ChaseState {
  const settled = changes.filter(({ kind }) => kind === "ship_date" || kind === "confirmation");
  const checkBack = omit(state.checkBack, new Set(settled.map(({ lineKey }) => lineKey)));
  for (const change of changes) {
    if (change.kind === "check_back") checkBack[change.lineKey] = change.value;
  }
  return { ...state, unanswered: 0, gaveUp: false, checkBack };
}
