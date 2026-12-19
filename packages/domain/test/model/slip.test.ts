import { expect, test } from "vite-plus/test";
import { IsoDate, IssueKey, lineSlip, type BlockedItem } from "../../src/index.ts";

const d = (s: string) => IsoDate.parse(s);
const key = IssueKey.parse("PRC-2");
const item = (k: string, due: string | null, blocks: string[] = []): BlockedItem => ({
  key: k,
  kind: "task",
  summary: k,
  ownerAccountId: "acc-1",
  due: due === null ? null : d(due),
  blocks,
});
const late = { key, from: d("2026-12-22"), to: d("2026-12-29"), blocks: ["K2-7"] };

test("a late line shifts each blocked item by the days it slipped", () => {
  expect(lineSlip(late, [item("K2-7", "2027-01-10")])).toEqual({
    lineKey: "PRC-2",
    from: "2026-12-22",
    to: "2026-12-29",
    affected: [
      {
        key: "K2-7",
        kind: "task",
        summary: "K2-7",
        ownerAccountId: "acc-1",
        via: "PRC-2",
        oldDue: "2027-01-10",
        newDue: "2027-01-17",
      },
    ],
  });
});

test("the slip walks blocks links past the first hop, each item once", () => {
  const items = [
    item("K2-7", "2027-01-10", ["K2-8", "K2-9"]),
    item("K2-8", "2027-01-12", ["K2-9"]),
    item("K2-9", "2027-01-20", ["K2-7"]),
  ];
  const slip = lineSlip(late, items);
  expect(slip?.affected.map((a) => [a.key, a.via, a.newDue])).toEqual([
    ["K2-7", "PRC-2", "2027-01-17"],
    ["K2-8", "K2-7", "2027-01-19"],
    ["K2-9", "K2-7", "2027-01-27"],
  ]);
});

test("on time, early or undated lines are no slip", () => {
  const blocked = [item("K2-7", "2027-01-10")];
  const at = (from: string | null, to: string | null) =>
    lineSlip(
      { ...late, from: from === null ? null : d(from), to: to === null ? null : d(to) },
      blocked,
    );
  expect(at("2026-12-22", "2026-12-22")).toBeNull();
  expect(at("2026-12-22", "2026-12-20")).toBeNull();
  expect(at(null, "2026-12-22")).toBeNull();
  expect(at("2026-12-22", null)).toBeNull();
});

test("undated items are left out but still pass the slip on", () => {
  const slip = lineSlip(late, [item("K2-7", null, ["K2-8"]), item("K2-8", "2027-01-12")]);
  expect(slip?.affected.map((a) => [a.key, a.via])).toEqual([["K2-8", "K2-7"]]);
});

test("items not loaded are skipped", () => {
  expect(lineSlip(late, [])?.affected).toEqual([]);
});
