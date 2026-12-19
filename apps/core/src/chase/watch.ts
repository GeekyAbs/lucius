import { storageKey } from "@lucius/domain";
import { adf } from "../jira/comment.ts";
import { logFailure } from "../log.ts";
import { ChaseTooSoonError, sendChase } from "./send.ts";
import { surveyPo, type SurveyDeps, type SurveyedPo } from "./survey.ts";

/** An internal note to the buyer, once per silence. */
async function reportSilence(deps: SurveyDeps, found: SurveyedPo): Promise<boolean> {
  const { poKey, po, supplier, state } = found;
  const key = storageKey.gaveUp(poKey, state.lastChasedAt);
  if (!(await deps.chase.claim(key))) return false;
  try {
    const owner = (await deps.owners([poKey])).get(poKey);
    const text = `${supplier?.name ?? po.supplierId} has not answered ${state.unanswered} chases. Lucius has stopped writing; a call may work better.`;
    const to = owner ? [{ mention: owner.accountId, name: owner.name }, " "] : [];
    await deps.chase.comment(poKey, adf([[...to, text]]), false);
    await deps.chase.finish(key, 90);
    return true;
  } catch (error) {
    await deps.chase.release(key);
    throw error;
  }
}

/** The hourly run: chase what is due, and tell the buyer when a supplier has gone quiet. */
export async function watch(
  deps: SurveyDeps,
): Promise<{ sent: string[]; gaveUp: string[]; failed: string[] }> {
  const result = { sent: [] as string[], gaveUp: [] as string[], failed: [] as string[] };
  for (const poKey of await deps.openPoKeys()) {
    try {
      const found = await surveyPo(deps, poKey);
      if (found?.decision.action === "send") {
        const lines = found.decision.due.map(({ line }) => line);
        await sendChase(deps.chase, { poKey, po: found.po, lines });
        result.sent.push(poKey);
      } else if (found?.decision.action === "give_up" && (await reportSilence(deps, found))) {
        result.gaveUp.push(poKey);
      }
    } catch (error) {
      // Another run got there first.
      if (error instanceof ChaseTooSoonError) continue;
      result.failed.push(poKey);
      logFailure("watch.po_failed", poKey, error);
    }
  }
  return result;
}
