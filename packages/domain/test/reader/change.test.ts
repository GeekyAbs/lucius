import { describe, expect, test } from "vite-plus/test";
import { ReaderOutput, radarJsonSchema, readerJsonSchema } from "../../src/index.ts";

const claudeUnsupported = new Set([
  "oneOf",
  "minimum",
  "maximum",
  "minLength",
  "maxLength",
  "pattern",
]);

function walk(node: unknown, visit: (obj: Record<string, unknown>) => void) {
  if (Array.isArray(node)) node.forEach((child) => walk(child, visit));
  else if (node && typeof node === "object") {
    visit(node as Record<string, unknown>);
    Object.values(node).forEach((child) => walk(child, visit));
  }
}

describe("readerJsonSchema", () => {
  test.each([
    ["reader", readerJsonSchema],
    ["radar", radarJsonSchema],
  ])("the %s schema uses only keywords Claude structured outputs accept", (_name, schema) => {
    const problems: string[] = [];
    walk(schema, (obj) => {
      for (const key of Object.keys(obj)) if (claudeUnsupported.has(key)) problems.push(key);
      if (obj.type === "object" && obj.additionalProperties !== false) problems.push("open object");
    });
    expect(problems).toEqual([]);
  });

  test("offers every change kind as a branch", () => {
    const schema = readerJsonSchema as unknown as {
      properties: { changes: { items: { anyOf: { properties: { kind: { const: string } } }[] } } };
    };
    const kinds = schema.properties.changes.items.anyOf.map((b) => b.properties.kind.const);
    expect(kinds.sort()).toEqual([
      "backorder",
      "check_back",
      "confirmation",
      "lead_time",
      "payment_terms",
      "price",
      "quantity",
      "ship_date",
      "substitution",
      "tracking_number",
      "unit",
    ]);
  });
});

describe("ReaderOutput", () => {
  const change = { lineRef: "MC-400", evidence: "earliest ship is the 30th", confidence: 0.9 };

  test("accepts each kind with its own value shape", () => {
    const parsed = ReaderOutput.safeParse({
      changes: [
        { ...change, kind: "ship_date", value: "2026-12-30" },
        { ...change, kind: "confirmation", value: null },
        { ...change, kind: "backorder", value: { qty: 20, until: null } },
        { ...change, kind: "quantity", value: 40 },
        { ...change, kind: "price", value: { amountMinor: 18500, currency: "USD" } },
        { ...change, kind: "substitution", value: { partNumber: "MC-410", description: "" } },
        { ...change, kind: "check_back", value: "2026-12-24" },
        { ...change, kind: "tracking_number", value: { carrier: "UPS", number: "1Z999" } },
        { ...change, kind: "lead_time", value: 42 },
        { ...change, kind: "unit", value: "box of 100" },
        { ...change, kind: "payment_terms", value: "net 45" },
      ],
      unclear: [{ question: "Which week?", evidence: null }],
    });
    expect(parsed.success).toBe(true);
  });

  test("reads a missing line ref as null", () => {
    const { lineRef: _, ...noRef } = change;
    const parsed = ReaderOutput.parse({
      changes: [{ ...noRef, kind: "confirmation", value: null }],
      unclear: [],
    });
    expect(parsed.changes[0]?.lineRef).toBeNull();
  });

  test("reads a confirmation with no value as null", () => {
    const { value: _, ...noValue } = { ...change, kind: "confirmation", value: null };
    const parsed = ReaderOutput.parse({ changes: [noValue], unclear: [] });
    expect(parsed.changes[0]).toMatchObject({ kind: "confirmation", value: null });
  });

  test("rejects a value that belongs to another kind", () => {
    const parsed = ReaderOutput.safeParse({
      changes: [{ ...change, kind: "ship_date", value: 40 }],
      unclear: [],
    });
    expect(parsed.success).toBe(false);
  });

  test("rejects a change with empty evidence or confidence above 1", () => {
    for (const bad of [
      { ...change, evidence: "" },
      { ...change, confidence: 1.2 },
    ]) {
      const parsed = ReaderOutput.safeParse({
        changes: [{ ...bad, kind: "quantity", value: 40 }],
        unclear: [],
      });
      expect(parsed.success).toBe(false);
    }
  });
});
