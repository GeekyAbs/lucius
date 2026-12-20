import { z } from "zod";
import { IsoDate, IssueKey } from "../primitives/ids.ts";

/** Jira space the demo build plan goes into; the loader creates it. */
export const PLAN_PROJECT_KEY = "K2";
/** Service space the demo purchase orders go into. An admin creates it: Jira's API cannot. */
export const PROCUREMENT_KEY = "PRC";

/** What the demo loader has created so far, so the next call carries on from there. */
export const SeedState = z.object({
  seededOn: IsoDate,
  projectId: z.string().min(1),
  versionId: z.string().min(1),
  /** Issue keys by the fixture's `ref`: plan items, POs and lines. */
  keys: z.record(z.string(), IssueKey),
});
export type SeedState = z.infer<typeof SeedState>;

/** Where a load stands. Call again until `done`: one call stays inside a resolver's time limit. */
export const SeedProgress = z.object({
  done: z.boolean(),
  created: z.int(),
  total: z.int(),
  seededOn: IsoDate,
});
export type SeedProgress = z.infer<typeof SeedProgress>;

/** A reply the supplier simulator can send, with its PO's key once the demo world is loaded. */
export const SimulatorReplyView = z.object({
  beat: z.string().min(1),
  poNumber: z.string().min(1),
  poKey: IssueKey.nullable(),
  from: z.email(),
  text: z.string().min(1),
});
export type SimulatorReplyView = z.infer<typeof SimulatorReplyView>;
