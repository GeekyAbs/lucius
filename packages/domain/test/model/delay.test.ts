import { expect, test } from "vite-plus/test";
import { IsoDate, IssueKey, delayItem, type ItemDelay } from "../../src/index.ts";

const day = (value: string) => IsoDate.parse(value);
const slip = (key: string, from: string, to: string) => ({
  key: IssueKey.parse(key),
  from: day(from),
  to: day(to),
});
const run = (due: string, ...slips: ReturnType<typeof slip>[]) =>
  slips.reduce<ItemDelay | null>((seen, next) => delayItem(seen, seen?.due ?? day(due), next), null)
    ?.due;

test("one late part moves the item by its days", () => {
  expect(run("2027-01-05", slip("PRC-2", "2026-12-22", "2026-12-29"))).toBe("2027-01-12");
});

test("parts late side by side move it by the longest delay", () => {
  const short = slip("PRC-2", "2026-12-22", "2026-12-29");
  const long = slip("PRC-3", "2026-12-20", "2027-01-01");
  expect(run("2027-01-05", short, long)).toBe("2027-01-17");
  expect(run("2027-01-05", long, short)).toBe("2027-01-17");
});

test("one part slipping twice adds up", () => {
  const first = slip("PRC-2", "2026-12-22", "2026-12-29");
  const again = slip("PRC-2", "2026-12-29", "2027-01-02");
  expect(run("2027-01-05", first, again)).toBe("2027-01-16");
});

test("a part that recovered and slips back is not counted twice", () => {
  const first = slip("PRC-2", "2026-12-22", "2026-12-29");
  const back = slip("PRC-2", "2026-12-24", "2026-12-29");
  expect(run("2027-01-05", first, back)).toBe("2027-01-12");
});

test("an item somebody re-planned starts over from their date", () => {
  const seen = delayItem(null, day("2027-01-05"), slip("PRC-2", "2026-12-22", "2026-12-29"));
  const next = delayItem(seen, day("2027-02-01"), slip("PRC-3", "2026-12-22", "2026-12-25"));
  expect(next.due).toBe("2027-02-04");
});
