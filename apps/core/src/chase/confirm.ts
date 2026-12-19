import {
  Change,
  IsoDate,
  afterReply,
  changeProblem,
  daysBetween,
  storageKey,
  type LineSnapshot,
  type PoProperty,
} from "@lucius/domain";
import { applyLinkAnswer, type PlanDeps } from "../plan/apply.ts";
import type { ChaseDeps } from "./deps.ts";

export interface ConfirmDeps {
  chase: ChaseDeps;
  plan: PlanDeps;
  loadPo(poKey: string): Promise<{ po: PoProperty; lines: LineSnapshot[] } | null>;
}

/** Keys of the static pages in the manifest. `form-date` only asks for a date. */
export type ConfirmPage =
  | "form"
  | "form-date"
  | "bad-date"
  | "recorded"
  | "answered"
  | "rejected"
  | "failed";

/** A supplier's confirm link. Mail scanners open links, so only the form's POST records anything. */
export async function answerLink(
  deps: ConfirmDeps,
  request: { method: string; token: string; body: string },
): Promise<ConfirmPage> {
  const { chase, plan } = deps;
  const { token } = request;
  const now = chase.now();
  const link = token ? await chase.getLink(token) : undefined;
  if (!link || now.getTime() >= Date.parse(link.expiresAt)) return "rejected";

  const loaded = await deps.loadPo(link.poKey);
  const line = loaded?.lines.find(({ key }) => key === link.lineKey);
  if (!loaded || !line || line.status === "received") return "rejected";

  const today = IsoDate.parse(now.toISOString().slice(0, 10));
  const canHold =
    line.promised !== null &&
    line.promised === link.promised &&
    daysBetween(today, line.promised) >= 0;
  if (request.method !== "POST") return canHold ? "form" : "form-date";

  const form = new URLSearchParams(request.body);
  const answer = form.get("answer");
  if (answer !== "holds" && answer !== "date") return "rejected";
  if (answer === "holds" && !canHold) return "form-date";
  const change = Change.safeParse({
    lineKey: line.key,
    ...(answer === "holds"
      ? { kind: "confirmation", value: null }
      : { kind: "ship_date", value: form.get("date") }),
    evidence: "Answered on the confirm page",
    confidence: 1,
  }).data;
  if (!change || changeProblem(change, line, today)) return "bad-date";

  const used = storageKey.confirmUsed(token);
  if (!(await chase.claim(used))) return "answered";
  try {
    const heard = afterReply(await chase.getState(link.poKey), [change], now);
    await chase.saveState(link.poKey, heard);
    await applyLinkAnswer(plan, { poKey: link.poKey, ...loaded }, change);
  } catch (error) {
    await chase.release(used);
    throw error;
  }
  await chase.finish(used, 30);
  return "recorded";
}
