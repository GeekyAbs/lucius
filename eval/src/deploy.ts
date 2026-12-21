// Puts the eval into core's development build for one run. The files are restored either way;
// `just deploy core` afterwards takes it off the site.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const core = new URL("../../apps/core/", import.meta.url);
const manifest = new URL("manifest.yml", core);
const index = new URL("src/index.ts", core);
const before = [manifest, index].map((file) => [file, readFileSync(file, "utf8")] as const);
const runId = new Date().toISOString().slice(0, 19);

const insert = (text: string, anchor: string, addition: string) => {
  if (!text.includes(anchor)) throw new Error(`manifest.yml has no "${anchor.trim()}"`);
  return text.replace(anchor, `${anchor}${addition}`);
};

// Ctrl-C stops the deploy below, which throws; staying alive lets the files be put back.
process.on("SIGINT", () => {});
process.on("SIGTERM", () => {});

try {
  for (const [file, text] of before) {
    if (file === index) {
      writeFileSync(
        file,
        `${text}import { runEval } from "../../../eval/src/run.ts";\nexport const onEval = (_: unknown, context: { installContext?: string }) => runEval("${runId}", context);\n`,
      );
      continue;
    }
    // Forge allows one five-minute trigger, and only that starts soon enough to wait for.
    const trigger = insert(
      text,
      "\n  scheduledTrigger:\n",
      "    - key: eval\n      function: on-eval\n      interval: fiveMinute\n",
    );
    const fn = "    - key: on-eval\n      handler: index.onEval\n      timeoutSeconds: 900\n";
    writeFileSync(file, insert(trigger, "\n  function:\n", fn));
  }
  execFileSync("just", ["deploy", "core"], { stdio: "inherit" });
  console.log(`Run ${runId} starts within about five minutes.`);
} finally {
  for (const [file, text] of before) writeFileSync(file, text);
}
