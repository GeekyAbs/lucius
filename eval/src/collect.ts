// Reads `forge logs` on stdin and saves the newest finished run to results/.
import { writeFileSync } from "node:fs";
import { text } from "node:stream/consumers";
import type { Run } from "./score.ts";

interface Entry {
  event?: string;
  runId?: string;
  run?: Run;
}
const entries = (await text(process.stdin)).split("\n").flatMap((line): Entry[] => {
  const start = line.indexOf('{"event":"eval.');
  return start < 0 ? [] : [JSON.parse(line.slice(start)) as Entry];
});
const runId = entries
  .flatMap(({ event, runId: id }) => (event === "eval.done" && id ? [id] : []))
  .sort()
  .at(-1);
if (!runId) throw new Error("No finished eval run in these logs.");
const runs = new Map(
  entries.flatMap(({ runId: id, run }) => (id === runId && run ? [[run.id, run] as const] : [])),
);
const file = new URL(`../results/${runId.replaceAll(":", "")}.json`, import.meta.url);
writeFileSync(
  file,
  `${JSON.stringify(
    [...runs.values()].sort((a, b) => a.id.localeCompare(b.id)),
    null,
    2,
  )}\n`,
);
console.log(`${runs.size} answers saved to ${file.pathname}`);
