import { expect, test, vi } from "vite-plus/test";
import { kestrelWorld } from "@lucius/domain/fixtures";
import { IsoDate } from "@lucius/domain";
import { reword, sameFacts } from "../src/chase/wording.ts";
import { adf } from "../src/jira/comment.ts";
import { adfText } from "./fake-plan.ts";

vi.mock("@forge/llm", () => ({ chat: vi.fn() }));

const supplier = kestrelWorld(IsoDate.parse("2026-12-21")).suppliers.find(
  ({ id }) => id === "sup_brennwald",
)!;
const email = adf([
  ["Hello Jonas,"],
  [
    "Line 1: 12 ea LD-360 lidar, promised 2026-12-25.",
    " ",
    { link: "https://x.test/?t=1", text: "Confirm" },
  ],
  ["Sent by Lucius, an automated assistant, on behalf of the buyer."],
]);
const german = [
  "Guten Tag Jonas,",
  "Position 1: 12 Stk. LD-360 Lidar, zugesagt 2026-12-25.",
  "Bestätigen",
];
const swap = (at: number, text: string) => german.map((old, i) => (i === at ? text : old));
const answers = (texts: unknown) =>
  vi.fn(async () => ({
    choices: [
      { message: { tool_calls: [{ function: { arguments: JSON.stringify({ texts }) } }] } },
    ],
  })) as unknown as Parameters<typeof reword>[2];

test("the words change, the links and their order do not", async () => {
  const out = await reword(email, supplier, answers(german));
  expect(adfText(out)).toBe(
    `${german[0]}\n${german[1]} ${german[2]}\nSent by Lucius, an automated assistant, on behalf of the buyer.`,
  );
  expect(JSON.stringify(out)).toContain('"href":"https://x.test/?t=1"');
});

test("asks in the supplier's language and with the buyer's tone notes", async () => {
  const ask = answers(german);
  await reword(email, supplier, ask);
  const sent = JSON.stringify(vi.mocked(ask!).mock.calls[0]);
  expect(sent).toContain("de-DE");
  expect(sent).toContain(supplier.toneNotes);
  expect(sent).not.toContain("x.test");
  expect(sent).not.toContain("Sent by Lucius");
});

test.each([
  ["a changed date", swap(1, "Position 1: 12 Stk. LD-360 Lidar, zugesagt 2026-12-26.")],
  ["a lost part number", swap(1, "Position 1: 12 Stk. Lidar, zugesagt 2026-12-25.")],
  ["a missing text", german.slice(1)],
  ["an added link", swap(0, "Guten Tag, siehe www.example.com")],
  ["a sentence of its own", swap(0, "Guten Tag Jonas, rufen Sie uns sonst gerne an. Vielen Dank.")],
  ["a question of its own", swap(2, "Bestätigen Sie?")],
  ["an added sentence after a short word", swap(1, `Bitte Info an PO. DHL holt ab. ${german[1]}`)],
  ["an added Japanese sentence", swap(1, `${german[1]}お電話ください。至急です。`)],
  ["an empty text", swap(2, " ")],
  ["nothing readable", "hello"],
])("%s sends the English email", async (_, texts) => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(await reword(email, supplier, answers(texts))).toBe(email);
  log.mockRestore();
});

test("a model that fails or hangs does not stop the email", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  const down = vi.fn(async () => Promise.reject(new Error("429")));
  expect(await reword(email, supplier, down as never)).toBe(email);
  const hangs = vi.fn(() => new Promise(() => {}));
  expect(await reword(email, supplier, hangs as never, 5)).toBe(email);
  log.mockRestore();
});

test("a broken answer is not quoted in the log", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  const broken = vi.fn(async () => ({
    choices: [{ message: { tool_calls: [{ function: { arguments: "Jonas, hallo" } }] } }],
  }));
  expect(await reword(email, supplier, broken as never)).toBe(email);
  expect(log.mock.calls.flat().join()).toContain("chase.sent_in_english");
  expect(log.mock.calls.flat().join()).not.toContain("Jonas");
  log.mockRestore();
});

test("short forms are not counted as extra sentences", async () => {
  for (const line of [
    german[1]!,
    "Pos. 1: ca. 12 Stk. LD-360 Lidar bzw. z. B. zugesagt 2026-12-25.",
  ]) {
    expect(await reword(email, supplier, answers(swap(1, line)))).not.toBe(email);
  }
});

test("sameFacts compares every token with a digit, whatever the order", () => {
  expect(sameFacts("PO-1042 by 2026-12-25.", "Bis 2026-12-25: PO-1042")).toBe(true);
  expect(sameFacts("40 of 60", "60 von 60")).toBe(false);
  expect(sameFacts("AB-12 is late", "XAB-12 ist spät")).toBe(false);
  expect(sameFacts("AB-12 is late", "AB-12-C ist spät")).toBe(false);
  expect(sameFacts("360 degree lidar", "360-Grad-Lidar")).toBe(true);
  expect(sameFacts("no numbers", "keine 3")).toBe(false);
});
