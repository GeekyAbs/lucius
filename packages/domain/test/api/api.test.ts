import { expect, test } from "vite-plus/test";
import { resolvers } from "../../src/index.ts";

test("a corrected review card must carry the corrected change", () => {
  const input = resolvers.decideReviewCard.input;
  expect(input.safeParse({ id: "card_1", decision: "dismissed" }).success).toBe(true);
  expect(input.safeParse({ id: "card_1", decision: "corrected" }).success).toBe(false);
});
