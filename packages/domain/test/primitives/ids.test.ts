import { describe, expect, test } from "vite-plus/test";
import { IsoDate, IssueKey, addDays, daysBetween } from "../../src/index.ts";

const d = (s: string) => IsoDate.parse(s);

describe("dates", () => {
  test("addDays crosses month, year and leap day", () => {
    expect(addDays(d("2026-12-30"), 3)).toBe("2027-01-02");
    expect(addDays(d("2028-02-28"), 1)).toBe("2028-02-29");
    expect(addDays(d("2027-01-02"), -3)).toBe("2026-12-30");
  });

  test("addDays refuses part days", () => {
    expect(() => addDays(d("2026-03-01"), 0.5)).toThrow(RangeError);
  });

  test("daysBetween is signed and inverts addDays", () => {
    expect(daysBetween(d("2026-12-19"), d("2026-12-30"))).toBe(11);
    expect(daysBetween(d("2026-12-30"), d("2026-12-19"))).toBe(-11);
    expect(daysBetween(d("2026-03-01"), addDays(d("2026-03-01"), 40))).toBe(40);
  });

  test("IsoDate rejects impossible and non-ISO dates", () => {
    expect(IsoDate.safeParse("2026-02-30").success).toBe(false);
    expect(IsoDate.safeParse("30/12/2026").success).toBe(false);
  });
});

test("IssueKey accepts Jira keys only", () => {
  expect(IssueKey.safeParse("PRC-12").success).toBe(true);
  expect(IssueKey.safeParse("prc-12").success).toBe(false);
  expect(IssueKey.safeParse("PRC12").success).toBe(false);
});
