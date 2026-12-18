import { expect, test } from "vite-plus/test";
import { IsoDate, IssueKey, lineSlip } from "../../src/index.ts";

const d = (s: string) => IsoDate.parse(s);
const key = IssueKey.parse("PRC-2");
const task = {
  key: "K2-7",
  kind: "task" as const,
  summary: "Assemble EVT unit",
  ownerAccountId: "acc-1",
  due: d("2027-01-10"),
};

test("a late line shifts each blocked item by the days it slipped", () => {
  const slip = lineSlip({ key, promised: d("2026-12-22"), predicted: d("2026-12-29") }, [task]);
  expect(slip).toEqual({
    lineKey: "PRC-2",
    from: "2026-12-22",
    to: "2026-12-29",
    affected: [
      {
        key: "K2-7",
        kind: "task",
        summary: "Assemble EVT unit",
        ownerAccountId: "acc-1",
        via: "PRC-2",
        oldDue: "2027-01-10",
        newDue: "2027-01-17",
      },
    ],
  });
});

test("on time, early or undated lines are no slip", () => {
  const promised = d("2026-12-22");
  expect(lineSlip({ key, promised, predicted: promised }, [task])).toBeNull();
  expect(lineSlip({ key, promised, predicted: d("2026-12-20") }, [task])).toBeNull();
  expect(lineSlip({ key, promised: null, predicted: promised }, [task])).toBeNull();
  expect(lineSlip({ key, promised, predicted: null }, [task])).toBeNull();
});

test("blocked items without a due date are left out, not guessed", () => {
  const slip = lineSlip({ key, promised: d("2026-12-22"), predicted: d("2026-12-29") }, [
    { ...task, due: null },
  ]);
  expect(slip?.affected).toEqual([]);
});
