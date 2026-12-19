import { z } from "zod";
import { IsoDate, IssueKey } from "../primitives/ids.ts";
import { DemoTeam } from "./team.ts";

/** What the one-click demo loader remembers so a retry can finish without duplicating issues. */
export const SeedState = z.object({
  complete: z.boolean(),
  seededOn: IsoDate,
  projectKey: z.string().min(1),
  projectId: z.string().min(1),
  serviceDeskId: z.string().min(1),
  requestTypeId: z.string().min(1),
  planKeys: z.record(z.string(), IssueKey),
  poKeys: z.record(z.string(), IssueKey),
  lineKeys: z.record(z.string(), IssueKey),
  versionId: z.string().nullable(),
  teams: z.array(DemoTeam),
});
export type SeedState = z.infer<typeof SeedState>;

export const PO_PROJECT_KEY = "K2";
export const PROCUREMENT_SERVICE_DESK_KEY = "PRC";

/** One simulator reply as the admin page offers it, with the PO it belongs to if the demo world is loaded. */
export const SimulatorReplyView = z.object({
  beat: z.string().min(1),
  poRef: z.string().min(1),
  poKey: IssueKey.nullable(),
  from: z.email(),
  text: z.string().min(1),
});
export type SimulatorReplyView = z.infer<typeof SimulatorReplyView>;
