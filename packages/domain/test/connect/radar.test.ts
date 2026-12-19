import { describe, expect, test } from "vite-plus/test";
import { looksRisky } from "../../src/index.ts";

describe("looksRisky", () => {
  test("flags supply-chain trouble", () => {
    expect(looksRisky(["Port workers strike halts shipments"])).toBe(true);
    expect(looksRisky(["Severe port congestion in Shenzhen"])).toBe(true);
    expect(looksRisky(["Factory shutdown after typhoon"])).toBe(true);
    expect(looksRisky(["New customs rules delay electronics"])).toBe(true);
  });

  test("ignores ordinary news", () => {
    expect(looksRisky(["Company announces a new product line"])).toBe(false);
    expect(looksRisky(["Quarterly earnings beat expectations"])).toBe(false);
  });

  test("matches whole words, not fragments", () => {
    expect(looksRisky(["New warehouse software for award-winning teams"])).toBe(false);
    expect(looksRisky(["Upgraded firewall and forward logistics"])).toBe(false);
  });
});
