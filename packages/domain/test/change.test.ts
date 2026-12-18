import { describe, expect, test } from "vite-plus/test";
import { ReaderOutput, readerJsonSchema } from "../src/index.ts";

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
  test("uses only keywords Claude structured outputs accept", () => {
    const problems: string[] = [];
    walk(readerJsonSchema, (obj) => {
      for (const key of Object.keys(obj)) if (claudeUnsupported.has(key)) problems.push(key);
      if (obj.type === "object" && obj.additionalProperties !== false) problems.push("open object");
    });
    expect(problems).toEqual([]);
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
      ],
      unclear: [{ question: "Which week?", evidence: null }],
    });
    expect(parsed.success).toBe(true);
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
