import { expect, test } from "vite-plus/test";
import { IsoDate } from "@lucius/domain";
import { chaseText } from "../src/chase/text.ts";
import { adfText } from "./fake-plan.ts";
import { line, po } from "./fake-watch.ts";

test("a push-out offer says how late they may ship and asks for a date", () => {
  const body = chaseText({
    po,
    lines: [
      { line: line("PRC-1", "PRC-2", { promised: "2026-12-24" }), url: "https://x.test/?t=1" },
    ],
    today: IsoDate.parse("2026-12-19"),
    request: { playbook: "push_out", askFor: IsoDate.parse("2026-12-31") },
  });
  const text = adfText(body);
  expect(text).toContain("you may ship as late as 2026-12-31 if that helps you");
  expect(text).toContain("Give a ship date");
  expect(text).not.toContain("Confirm or change this date");
});
