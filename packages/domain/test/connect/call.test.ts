import { describe, expect, test } from "vite-plus/test";
import { capAllows, normalizePhone, withinCallWindow } from "../../src/index.ts";

describe("normalizePhone", () => {
  test("strips spaces and dashes", () => {
    expect(normalizePhone(" +1-312-555-0142 ")).toBe("+13125550142");
  });

  test("rejects text and numbers without a country code", () => {
    expect(normalizePhone("call me")).toBeNull();
    expect(normalizePhone("0312 555 0142")).toBeNull();
    expect(normalizePhone("+1")).toBeNull();
  });
});

describe("withinCallWindow", () => {
  const window = { startHour: 9, endHour: 17 };

  test("is measured in the supplier's time zone", () => {
    const at = new Date("2026-12-18T16:30:00Z");
    expect(withinCallWindow(at, "America/New_York", window)).toBe(true); // 11:30
    expect(withinCallWindow(at, "Europe/Berlin", window)).toBe(false); // 17:30
    expect(withinCallWindow(at, "Asia/Shanghai", window)).toBe(false); // 00:30 next day
  });

  test("start is inclusive and end exclusive", () => {
    expect(withinCallWindow(new Date("2026-12-18T08:00:00Z"), "Europe/Berlin", window)).toBe(true); // 09:00
    expect(withinCallWindow(new Date("2026-12-18T15:59:00Z"), "Europe/Berlin", window)).toBe(true); // 16:59
    expect(withinCallWindow(new Date("2026-12-18T16:00:00Z"), "Europe/Berlin", window)).toBe(false); // 17:00
  });

  test("never on a weekend in the supplier's zone", () => {
    expect(withinCallWindow(new Date("2026-12-19T12:00:00Z"), "UTC", window)).toBe(false); // Saturday
    expect(withinCallWindow(new Date("2026-12-20T12:00:00Z"), "UTC", window)).toBe(false); // Sunday
    expect(withinCallWindow(new Date("2026-12-21T12:00:00Z"), "UTC", window)).toBe(true); // Monday
  });
});

describe("capAllows", () => {
  const now = new Date("2026-12-18T12:00:00Z");

  test("allows when under the cap", () => {
    expect(capAllows([], now, 1)).toBe(true);
    expect(capAllows(["2026-12-18T11:00:00Z"], now, 2)).toBe(true);
  });

  test("blocks at the cap", () => {
    expect(capAllows(["2026-12-18T11:00:00Z"], now, 1)).toBe(false);
    expect(capAllows(["2026-12-18T11:00:00Z", "2026-12-18T10:00:00Z"], now, 2)).toBe(false);
  });

  test("forgets calls older than 24 hours and ignores junk", () => {
    expect(capAllows(["2026-12-17T11:00:00Z"], now, 1)).toBe(true);
    expect(capAllows(["not a date"], now, 1)).toBe(true);
  });
});
