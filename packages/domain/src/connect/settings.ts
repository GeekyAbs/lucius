import { z } from "zod";
import { ConnectCapability } from "./protocol.ts";

/** A Jira project key, not an issue key. */
export const ProjectKey = z.string().regex(/^[A-Z][A-Z0-9_]+$/);
export type ProjectKey = z.infer<typeof ProjectKey>;

/** Hours of the day during which Connect may call a supplier, in the supplier's own time zone. */
export const CallWindow = z
  .object({ startHour: z.int().min(0).max(23), endHour: z.int().min(1).max(24) })
  .refine((w) => w.startHour < w.endHour, {
    message: "call window must start before it ends",
    path: ["endHour"],
  });
export type CallWindow = z.infer<typeof CallWindow>;

/** Connect's own settings, in Forge storage. The installed marker only mirrors `capabilities`. */
export const ConnectSettings = z.object({
  procurementProjectKey: ProjectKey.nullable(),
  features: z.object({
    call: z.boolean(),
    track: z.boolean(),
    quote: z.boolean(),
    radar: z.boolean(),
  }),
  callWindow: CallWindow,
  perContactDailyCap: z.int().positive(),
  /** Only for the admin page's test call; never stands in for a supplier. */
  testPhone: z.string().nullable().default(null),
});
export type ConnectSettings = z.infer<typeof ConnectSettings>;

export const DEFAULT_CONNECT_SETTINGS: ConnectSettings = {
  procurementProjectKey: null,
  features: { call: true, track: true, quote: false, radar: true },
  callWindow: { startHour: 9, endHour: 17 },
  perContactDailyCap: 1,
  testPhone: null,
};

/** The marker's capability list for these settings. */
export function capabilitiesFor(settings: ConnectSettings): ConnectCapability[] {
  return ConnectCapability.options.filter((capability) => settings.features[capability]);
}
