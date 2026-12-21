import { z } from "zod";
import { SupplierId } from "../primitives/ids.ts";

const AREA_LOCATION = /^[A-Z][A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+$/;

/** An IANA Area/Location name as written; rejects offsets, legacy aliases like EST and wrong case. */
const isTimeZone = (tz: string) => {
  if (tz !== "UTC" && !AREA_LOCATION.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const isLanguageTag = (tag: string) => {
  try {
    return Intl.getCanonicalLocales(tag).length === 1;
  } catch {
    return false;
  }
};

export const Contact = z.object({
  name: z.string().min(1),
  email: z.email(),
  phone: z
    .string()
    .regex(/^\+[1-9][\d -]{5,18}\d$/)
    .nullable(),
  role: z.string(),
});
export type Contact = z.infer<typeof Contact>;

export const Autonomy = z.enum(["lead", "assist", "off"]);
export type Autonomy = z.infer<typeof Autonomy>;

/** What a chase is for. A supplier can give each its own autonomy. */
export const Playbook = z.enum([
  "confirm",
  "check_date",
  "late",
  "expedite",
  "push_out",
  "resolve",
]);
export type Playbook = z.infer<typeof Playbook>;

export const Supplier = z.object({
  id: SupplierId,
  name: z.string().min(1),
  country: z.string().regex(/^[A-Z]{2}$/),
  timezone: z.string().refine(isTimeZone, "not an IANA time zone"),
  language: z.string().refine(isLanguageTag, "not a BCP 47 language tag"),
  contacts: z.array(Contact).min(1),
  toneNotes: z.string(),
  autonomy: Autonomy,
  /** Exceptions to `autonomy`, by playbook. */
  playbooks: z.partialRecord(Playbook, Autonomy).default({}),
  /** Suppliers who could make the same parts, best first. Connect can ask them for a quote. */
  alternates: z.array(SupplierId).default([]),
  planOn: z.enum(["promised", "predicted"]),
  typicalReplyHours: z.number().positive(),
});
export type Supplier = z.infer<typeof Supplier>;

/** Asking for parts sooner, later or split changes the deal, so a buyer approves it unless told otherwise. */
const ASK_FIRST = new Set<Playbook>(["expedite", "push_out"]);

/** Who runs this playbook with this supplier: `lead` Lucius, `assist` a buyer, `off` nobody. */
export function autonomyFor(supplier: Supplier | null, playbook: Playbook): Autonomy {
  const base = supplier?.autonomy ?? "assist";
  return (
    supplier?.playbooks[playbook] ?? (base === "lead" && ASK_FIRST.has(playbook) ? "assist" : base)
  );
}
