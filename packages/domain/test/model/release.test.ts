import { expect, test } from "vite-plus/test";
import { IsoDate, releaseMoves, type Release } from "../../src/index.ts";

const day = (date: string) => IsoDate.parse(date);
const v1: Release = { id: "10001", name: "1.0", date: day("2027-02-20") };

test("a release moves to the last day of the work that now ends after it", () => {
  const moves = releaseMoves([
    { due: day("2027-02-22"), releases: [v1] },
    { due: day("2027-02-25"), releases: [v1] },
    { due: day("2027-01-05"), releases: [v1] },
  ]);
  expect(moves).toEqual([{ id: "10001", name: "1.0", from: "2027-02-20", to: "2027-02-25" }]);
});

test("work that still fits leaves the release alone, the same day included", () => {
  expect(releaseMoves([{ due: day("2027-02-20"), releases: [v1] }])).toEqual([]);
});

test("each release an item belongs to is judged on its own date", () => {
  const v2: Release = { id: "10002", name: "2.0", date: day("2027-06-01") };
  const moves = releaseMoves([{ due: day("2027-03-01"), releases: [v1, v2] }]);
  expect(moves.map(({ id }) => id)).toEqual(["10001"]);
});
