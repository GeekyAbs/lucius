// Scores a saved run: node src/report.ts [results/<run>.json], the newest by default.
import { readFileSync, readdirSync } from "node:fs";
import { cases } from "./cases.ts";
import { KINDS, score, type Run } from "./score.ts";

const results = new URL("../results/", import.meta.url);
const newest = readdirSync(results)
  .filter((name) => name.endsWith(".json"))
  .sort()
  .at(-1);
const file = process.argv[2] ?? (newest && new URL(newest, results));
if (!file) throw new Error("No saved run in results/.");
const { replies, kinds, questions, wrongAndApplied, missed, unanswered } = score(
  cases,
  JSON.parse(readFileSync(file, "utf8")) as Run[],
);

console.log(`| Change | Right | Wrong or extra |\n| --- | --- | --- |`);
for (const kind of KINDS) {
  const { expected, right, extra } = kinds[kind];
  console.log(`| \`${kind}\` | ${right} of ${expected} | ${extra} |`);
}
console.log(`
Replies read fully right: ${replies.right} of ${replies.total}
Vague replies turned into a question: ${questions.asked} of ${questions.expected}
Wrong changes applied without a buyer: ${wrongAndApplied.length}${wrongAndApplied.map((w) => `\n- ${w}`).join("")}
Not fully right: ${missed.join(", ") || "none"}
No answer, see the logs: ${unanswered.join(", ") || "none"}`);
