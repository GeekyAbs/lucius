import { z } from "zod";
import { Change } from "../reader/change.ts";
import { IsoDateTime, IssueKey } from "../primitives/ids.ts";
import { TrackingCarrier } from "./tracking.ts";

const ConnectKind = z.enum(["call", "track", "quote"]);

/** What Connect can do: the three request kinds plus the scheduled radar. */
export const ConnectCapability = z.enum([...ConnectKind.options, "radar"]);
export type ConnectCapability = z.infer<typeof ConnectCapability>;

/** `lucius.request` on the PO request: core asking Connect to do outside work. */
const RequestId = z.string().regex(/^req_[A-Za-z0-9]+$/);

export const ConnectRequest = z.object({
  id: RequestId,
  kind: ConnectKind,
  lineKeys: z.array(IssueKey).min(1),
  reason: z.string().min(1),
  createdAt: IsoDateTime,
  /** Who the call is for, when core knows. The assistant introduces itself on their behalf. */
  buyer: z.object({ name: z.string().min(1) }).optional(),
  /** Who to call, when core knows it. Optional so requests written before this field still parse. */
  supplier: z
    .object({
      name: z.string().min(1),
      timezone: z.string().min(1).nullable(),
      contactName: z.string().min(1),
      phone: z.string().min(6),
    })
    .optional(),
  /** Which tracking numbers to check, when core knows them. */
  tracking: z
    .array(
      z.object({
        lineKey: IssueKey,
        carrier: TrackingCarrier.nullable(),
        number: z.string().min(1),
      }),
    )
    .optional(),
  /** Alternate suppliers to ask for a quote, when core knows them. */
  alternates: z
    .array(
      z.object({
        name: z.string().min(1),
        timezone: z.string().min(1).nullable(),
        contactName: z.string().min(1),
        phone: z.string().min(6),
      }),
    )
    .optional(),
});
export type ConnectRequest = z.infer<typeof ConnectRequest>;

/** The machine block at the end of a Connect comment. */
export const ConnectResult = z.object({
  requestId: RequestId.nullable(),
  source: ConnectCapability,
  changes: z.array(Change),
  transcriptUrl: z.url({ protocol: /^https$/ }).nullable(),
});
export type ConnectResult = z.infer<typeof ConnectResult>;

/** `lucius.connect` on the Procurement project, written by Connect on install. */
export const ConnectMarker = z.object({
  /** Connect's app user. Core trusts a ```lucius block only from this account. */
  accountId: z.string().min(1),
  installedAt: IsoDateTime,
  capabilities: z.array(ConnectCapability),
});
export type ConnectMarker = z.infer<typeof ConnectMarker>;

const FENCE = /^```lucius[ \t]*\n([\s\S]*?)\n```[ \t]*$/gm;

/**
 * The last ```lucius block in a comment, or null if there is none or it does not parse.
 * Anyone can write a block; callers must first check the comment author is `ConnectMarker.accountId`.
 */
export function parseLuciusBlock(text: string): ConnectResult | null {
  const body = [...text.matchAll(FENCE)].at(-1)?.[1];
  if (body === undefined) return null;
  try {
    return ConnectResult.safeParse(JSON.parse(body)).data ?? null;
  } catch {
    return null;
  }
}
