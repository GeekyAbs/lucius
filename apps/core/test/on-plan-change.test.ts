import { expect, test, vi } from "vite-plus/test";

vi.mock("../src/chase/survey-deps.ts", () => ({ surveyDeps: {} }));
vi.mock("../src/plan/deps.ts", () => ({ forgePlanDeps: {} }));
const { planMove } = await import("../src/triggers/plan.ts");

const event = (item: object, extra: object = {}) => ({
  issue: { key: "K2-3" },
  changelog: { id: "10154", items: [{ fieldId: "summary", from: "a", to: "b" }, item] },
  ...extra,
});
const due = { fieldId: "duedate", from: "2026-12-28", to: "2026-12-21" };

test("reads a due date a person changed", () => {
  expect(planMove(event(due))).toEqual({
    key: "K2-3",
    from: "2026-12-28",
    to: "2026-12-21",
    changelogId: "10154",
  });
  expect(planMove(event({ ...due, from: null }))?.from).toBeNull();
});

test("skips other fields, cleared dates and Lucius's own edits", () => {
  expect(planMove(event({ fieldId: "status", from: "1", to: "2" }))).toBeNull();
  expect(planMove(event({ ...due, to: null }))).toBeNull();
  expect(planMove(event(due, { selfGenerated: true }))).toBeNull();
});
