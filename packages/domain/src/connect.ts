import { z } from "zod";
import { Change } from "./change.ts";
import { IsoDateTime, IssueKey } from "./ids.ts";

const ConnectKind = z.enum(["call", "track", "quote"]);

/** `lucius.request` on the PO request: core asking Connect to do outside work. */
export const ConnectRequest = z.object({
  id: z.string().regex(/^req_[A-Za-z0-9]+$/),
  kind: ConnectKind,
  lineKeys: z.array(IssueKey).min(1),
  reason: z.string().min(1),
  createdAt: IsoDateTime,
});
export type ConnectRequest = z.infer<typeof ConnectRequest>;

/** The machine block at the end of a Connect comment. */
export const ConnectResult = z.object({
  requestId: z.string().nullable(),
  source: z.enum([...ConnectKind.options, "radar"]),
  changes: z.array(Change),
  transcriptUrl: z.url({ protocol: /^https$/ }).nullable(),
});
export type ConnectResult = z.infer<typeof ConnectResult>;

/** `lucius.connect` on the Procurement project, written by Connect on install. */
export const ConnectMarker = z.object({
  installedAt: IsoDateTime,
  capabilities: z.array(z.enum([...ConnectKind.options, "radar"])),
});
export type ConnectMarker = z.infer<typeof ConnectMarker>;

const FENCE = /```lucius[^\n]*\n([\s\S]*?)```/g;

/** The last ```lucius block in a comment, or null if there is none or it does not parse. */
export function parseLuciusBlock(text: string): ConnectResult | null {
  const body = [...text.matchAll(FENCE)].at(-1)?.[1];
  if (body === undefined) return null;
  try {
    return ConnectResult.safeParse(JSON.parse(body)).data ?? null;
  } catch {
    return null;
  }
}
