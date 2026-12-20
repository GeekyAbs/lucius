import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Loads the repo-root .env.local into process.env for live tests. Missing file is fine. */
try {
  const file = readFileSync(resolve(import.meta.dirname, "../../../../.env.local"), "utf8");
  for (const raw of file.split("\n")) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(raw.trim());
    const key = match?.[1];
    const value = match?.[2]?.trim();
    if (key && value && !process.env[key]) process.env[key] = value;
  }
} catch {
  // no .env.local: live tests skip themselves
}

/** True when the caller asked for live provider tests. */
export const live = () => process.env.CONNECT_LIVE === "1";
