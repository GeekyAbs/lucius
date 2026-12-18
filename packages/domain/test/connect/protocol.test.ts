import { describe, expect, test } from "vite-plus/test";
import { parseLuciusBlock } from "../../src/index.ts";

const result = {
  requestId: "req_01",
  source: "call",
  changes: [
    {
      lineKey: "PRC-12",
      kind: "ship_date",
      value: "2026-12-30",
      evidence: "we can ship forty on the thirtieth",
      confidence: 0.92,
    },
  ],
  transcriptUrl: null,
};

const comment = (...blocks: string[]) =>
  [
    "Called the supplier. They confirmed 40 of 60 ship 30 Dec.",
    ...blocks.map((b) => "```lucius\n" + b + "\n```"),
  ].join("\n\n");

describe("parseLuciusBlock", () => {
  test("reads a valid block", () => {
    expect(parseLuciusBlock(comment(JSON.stringify(result)))).toEqual(result);
  });

  test("ignores fences that only start with lucius", () => {
    const forged = "```lucius-forged\n" + JSON.stringify(result) + "\n```";
    expect(parseLuciusBlock(forged)).toBeNull();
  });

  test("returns null when there is no block", () => {
    expect(parseLuciusBlock("Thanks, we will ship Friday.")).toBeNull();
  });

  test("returns null on broken JSON", () => {
    expect(parseLuciusBlock(comment('{ "requestId": "req_01", '))).toBeNull();
  });

  test("returns null when the JSON has the wrong shape", () => {
    const bad = { ...result, changes: [{ ...result.changes[0], value: "next week" }] };
    expect(parseLuciusBlock(comment(JSON.stringify(bad)))).toBeNull();
  });

  test("rejects a transcript link that is not https", () => {
    const bad = { ...result, transcriptUrl: "javascript:alert(1)" };
    expect(parseLuciusBlock(comment(JSON.stringify(bad)))).toBeNull();
  });

  test("takes the last block when there are two", () => {
    const radar = { ...result, requestId: null, source: "radar" };
    expect(parseLuciusBlock(comment(JSON.stringify(result), JSON.stringify(radar)))).toEqual(radar);
  });
});
