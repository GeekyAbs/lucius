import { describe, expect, test } from "vite-plus/test";
import { IsoDate, buildAsk, earliestDue } from "../../src/index.ts";

const date = (value: string) => IsoDate.parse(value);
const promised = date("2026-12-24");

describe("buildAsk", () => {
  test("a build pulled in front of the promise asks for that day", () => {
    expect(buildAsk(promised, date("2026-12-26"), date("2026-12-21"))).toEqual({
      playbook: "expedite",
      askFor: "2026-12-21",
    });
  });

  test("a build pulled in but still after the promise needs nothing", () => {
    expect(buildAsk(promised, date("2026-12-30"), date("2026-12-26"))).toBeNull();
  });

  test("a build pushed out gives the supplier the same days", () => {
    expect(buildAsk(promised, date("2026-12-26"), date("2027-01-02"))).toEqual({
      playbook: "push_out",
      askFor: "2026-12-31",
    });
  });

  test("a build pushed out for a part that is already late offers only what is left over", () => {
    expect(buildAsk(promised, date("2026-12-20"), date("2026-12-27"))).toEqual({
      playbook: "push_out",
      askFor: "2026-12-27",
    });
  });

  test("still short after moving out a little: asks for the new day", () => {
    expect(buildAsk(promised, date("2026-12-20"), date("2026-12-22"))).toEqual({
      playbook: "expedite",
      askFor: "2026-12-22",
    });
  });

  test("an offer already made grows and shrinks with the build", () => {
    const offered = date("2026-12-31");
    const next = (before: string, after: string) =>
      buildAsk(promised, date(before), date(after), offered);
    expect(next("2027-01-02", "2027-01-03")).toEqual({
      playbook: "push_out",
      askFor: "2027-01-01",
    });
    expect(next("2027-01-02", "2026-12-30")).toEqual({
      playbook: "push_out",
      askFor: "2026-12-28",
    });
    expect(next("2027-01-02", "2026-12-26")).toBeNull();
  });

  test("says nothing when a date is missing or did not move", () => {
    expect(buildAsk(null, date("2026-12-26"), date("2026-12-21"))).toBeNull();
    expect(buildAsk(promised, date("2026-12-26"), null)).toBeNull();
    expect(buildAsk(promised, null, date("2026-12-28"))).toBeNull();
    expect(buildAsk(promised, date("2026-12-26"), date("2026-12-26"))).toBeNull();
  });

  test("work that gets its first date before the promise is asked for too", () => {
    expect(buildAsk(promised, null, date("2026-12-21"))?.playbook).toBe("expedite");
  });
});

test("a part is needed by the first dated thing it blocks", () => {
  expect(earliestDue([date("2026-12-28"), null, date("2026-12-26")])).toBe("2026-12-26");
  expect(earliestDue([null])).toBeNull();
});
