import { describe, expect, test } from "vite-plus/test";
import { evidenceHolds } from "../../src/index.ts";

const reply =
  "Apologies, the motor controllers are held at customs,\nearliest ship is Friday the 30th, and we can only send 40 of the 60 this week.";

describe("evidenceHolds", () => {
  test("accepts a verbatim quote", () => {
    expect(evidenceHolds(reply, "we can only send 40 of the 60")).toBe(true);
  });

  test("ignores line breaks and repeated spaces", () => {
    expect(evidenceHolds(reply, "held at customs, earliest  ship")).toBe(true);
  });

  test("rejects a paraphrase", () => {
    expect(evidenceHolds(reply, "they will ship 40 units")).toBe(false);
  });

  test("rejects an empty quote", () => {
    expect(evidenceHolds(reply, "   ")).toBe(false);
  });
});
