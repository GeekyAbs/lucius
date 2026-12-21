import { claim, finish } from "../../apps/core/src/chase/store.ts";
import { readReply } from "../../apps/core/src/reader/extract.ts";
import { cases, type Case } from "./cases.ts";
import { TODAY, orders } from "./orders.ts";
import type { Run } from "./score.ts";

/** Forge LLM takes 100 requests a minute from an app on one site. */
const AT_ONCE = 2;

async function runCase({ id, order, email }: Case): Promise<Run> {
  const { checked, model } = await readReply(email, orders[order], TODAY);
  return {
    id,
    model: checked && model,
    changes: checked?.result.changes ?? [],
    unclear: checked?.result.unclear ?? [],
    dropped: checked?.dropped.map(({ change, reason }) => `${change.kind}: ${reason}`) ?? [],
  };
}

/** Reads every case once with core's own reader and logs the answers for `collect.ts`. */
export async function runEval(
  runId: string,
  { installContext }: { installContext?: string },
): Promise<void> {
  // Forge runs schedules once per install, and each install has its own storage to claim in.
  if (!installContext?.startsWith("ari:cloud:jira::")) return;
  if (!(await claim(`eval:${runId}`))) return;
  const queue = [...cases];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { id } = next;
      await runCase(next).then(
        (run) => console.log(JSON.stringify({ event: "eval.case", runId, run })),
        (error: unknown) =>
          console.error(JSON.stringify({ event: "eval.failed", runId, id, error: String(error) })),
      );
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  await finish(`eval:${runId}`, 30);
  console.log(JSON.stringify({ event: "eval.done", runId, cases: cases.length }));
}
