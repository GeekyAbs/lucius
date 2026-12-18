import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { actions, resolvers } from "../../src/index.ts";

test("every action fits a Rovo manifest: short key, flat primitive inputs", () => {
  const problems: string[] = [];
  for (const [key, action] of Object.entries(actions)) {
    if (!/^[a-z0-9-]{1,30}$/.test(key)) problems.push(key);
    const { properties = {} } = z.toJSONSchema(action.input, { io: "input" });
    for (const [name, prop] of Object.entries(properties)) {
      const type = typeof prop === "object" ? prop.type : undefined;
      if (!["string", "integer", "number", "boolean"].includes(String(type)))
        problems.push(`${key}.${name}`);
    }
  }
  expect(problems).toEqual([]);
});

test("a corrected review card must carry the corrected change", () => {
  const input = resolvers.decideReviewCard.input;
  expect(input.safeParse({ id: "card_1", decision: "dismissed" }).success).toBe(true);
  expect(input.safeParse({ id: "card_1", decision: "corrected" }).success).toBe(false);
});
