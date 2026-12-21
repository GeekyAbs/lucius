import { expect, test } from "vite-plus/test";
import { IsoDate, type SupplierRequest } from "@lucius/domain";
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
    request: { kind: "push_out", askFor: IsoDate.parse("2026-12-31") },
  });
  const text = adfText(body);
  expect(text).toContain("you may ship as late as 2026-12-31 if that helps you");
  expect(text).toContain("Give a ship date");
  expect(text).not.toContain("Confirm or change this date");
});

const ask = (request: SupplierRequest, over = {}) =>
  adfText(
    chaseText({
      po,
      lines: [
        {
          line: line("PRC-1", "PRC-2", { promised: "2026-12-29", ...over }),
          url: "https://x.test",
        },
      ],
      today: IsoDate.parse("2026-12-19"),
      request,
    }),
  );

test("a split names both parts of the line", () => {
  const text = ask({ kind: "split", askFor: IsoDate.parse("2026-12-24"), qty: 20 });
  expect(text).toContain("Can you ship 20 of the 60 by 2026-12-24");
  expect(text).toContain("the other 40");
});

test("a smaller order says the new quantity", () => {
  expect(ask({ kind: "reduce", qty: 40 })).toContain("We now need 40 of this part instead of 60");
});

test("a wrong or short delivery says what is missing and asks when the rest ships", () => {
  const text = adfText(
    chaseText({
      po,
      lines: [
        {
          line: line("PRC-1", "PRC-2", {
            status: "disputed",
            dispute: { usable: 48, problem: "cracked housings", on: "2026-12-18" },
          }),
          url: "https://x.test",
        },
      ],
      today: IsoDate.parse("2026-12-19"),
    }),
  );
  expect(text).toContain("48 of 60 arrived usable (cracked housings)");
  expect(text).toContain("When will the other 12 ship?");
  expect(text).toContain("Give a ship date");
  expect(text).not.toContain("now late");
});

test("asking for a lead time gives no link that would change the ship date", () => {
  const text = adfText(
    chaseText({
      po,
      lines: [{ line: line("PRC-1", "PRC-2", { promised: "2026-12-29" }) }],
      today: IsoDate.parse("2026-12-19"),
      request: { kind: "lead_time" },
    }),
  );
  expect(text).toContain("current lead time");
  expect(text).toContain("Reply to this email with the answer.");
  expect(text).not.toMatch(/Confirm or change|Give a ship date/);
});
