import { z } from "zod";
import { IsoDate, IssueKey, Money } from "../primitives/ids.ts";

function changeUnion<Target extends z.ZodRawShape>(target: Target) {
  const base = {
    ...target,
    evidence: z.string().min(1),
    confidence: z.number().min(0).max(1),
  };
  return z.discriminatedUnion("kind", [
    z.object({ ...base, kind: z.literal("ship_date"), value: IsoDate }),
    z.object({ ...base, kind: z.literal("quantity"), value: z.int().nonnegative() }),
    z.object({ ...base, kind: z.literal("price"), value: Money }),
    z.object({
      ...base,
      kind: z.literal("substitution"),
      value: z.object({ partNumber: z.string().min(1), description: z.string() }),
    }),
    // Models often leave out a value that would be null, so null is the default wherever it is allowed.
    z.object({
      ...base,
      kind: z.literal("backorder"),
      value: z.object({ qty: z.int().nonnegative(), until: IsoDate.nullable().default(null) }),
    }),
    z.object({ ...base, kind: z.literal("confirmation"), value: z.null().default(null) }),
    z.object({ ...base, kind: z.literal("check_back"), value: IsoDate }),
    z.object({
      ...base,
      kind: z.literal("tracking_number"),
      value: z.object({ carrier: z.string().nullable().default(null), number: z.string().min(1) }),
    }),
    /** Calendar days from order to shipment. */
    z.object({ ...base, kind: z.literal("lead_time"), value: z.int().nonnegative() }),
    z.object({ ...base, kind: z.literal("unit"), value: z.string().min(1) }),
    z.object({ ...base, kind: z.literal("payment_terms"), value: z.string().min(1) }),
  ]);
}

export const Change = changeUnion({
  lineKey: IssueKey,
  /** Set when the supplier named no line: the other lines it could be about. Only a buyer can say which. */
  orLines: z.array(IssueKey).optional(),
});
export type Change = z.infer<typeof Change>;

/** Every line a change is about, or could be when the supplier did not say. */
export const linesOf = ({ lineKey, orLines = [] }: Change): IssueKey[] => [lineKey, ...orLines];
export type ChangeKind = Change["kind"];

export const Unclear = z.object({
  question: z.string().min(1),
  evidence: z.string().nullable(),
});
export type Unclear = z.infer<typeof Unclear>;

/** What the extraction model returns. `lineRef` is however the supplier named the line; code maps it to a key. */
export const ReaderOutput = z.object({
  changes: z.array(changeUnion({ lineRef: z.string().nullable().default(null) })),
  unclear: z.array(Unclear),
});
export type ReaderOutput = z.infer<typeof ReaderOutput>;

const unsupportedByClaude = ["minimum", "maximum", "minLength", "maxLength", "pattern"] as const;

// FIXME(zod-llm-target): drop the override if z.toJSONSchema gains a Claude/strict structured-output target.
/** Claude structured outputs take `anyOf` but not `oneOf` or numeric and length bounds; Zod still checks them on parse. */
export const toolSchema = (schema: z.ZodType) =>
  z.toJSONSchema(schema, {
    override: ({ jsonSchema }) => {
      if (jsonSchema.oneOf) {
        jsonSchema.anyOf = jsonSchema.oneOf;
        delete jsonSchema.oneOf;
      }
      for (const key of unsupportedByClaude) delete jsonSchema[key];
    },
  });

export const readerJsonSchema = toolSchema(ReaderOutput);

/** A reply after code has mapped lines and dropped changes whose evidence does not hold. */
export const ReaderResult = z.object({
  changes: z.array(Change),
  unclear: z.array(Unclear),
});
export type ReaderResult = z.infer<typeof ReaderResult>;
