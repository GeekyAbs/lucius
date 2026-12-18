import { z } from "zod";
import { IssueKey } from "../primitives/ids.ts";
import { SlipResult } from "../model/plan.ts";
import { LineSnapshot } from "../model/po.ts";
import { PoView } from "./resolvers.ts";

/**
 * Rovo actions, also exposed as `rovo:mcp` tools. Keys are the manifest action keys (30 chars max).
 * Rovo passes inputs as flat strings, integers, numbers and booleans.
 */
export const actions = {
  "get-po-status": { verb: "GET", input: z.object({ poKey: IssueKey }), output: PoView },
  "explain-slip": {
    verb: "GET",
    input: z.object({ lineKey: IssueKey }),
    output: SlipResult.nullable(),
  },
  "list-late-lines": {
    verb: "GET",
    input: z.object({ withinDays: z.int().positive().optional() }),
    output: z.array(LineSnapshot),
  },
  "chase-supplier": {
    verb: "TRIGGER",
    input: z.object({ poKey: IssueKey, note: z.string().max(2000).optional() }),
    output: z.object({ commentId: z.string() }),
  },
} as const;

export type ActionKey = keyof typeof actions;
export type ActionInput<K extends ActionKey> = z.input<(typeof actions)[K]["input"]>;
export type ActionOutput<K extends ActionKey> = z.infer<(typeof actions)[K]["output"]>;
