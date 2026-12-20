import { describe, expect, test } from "vite-plus/test";
import {
  adfToText,
  connectComment,
  IsoDate,
  IssueKey,
  parseLuciusBlock,
  type ConnectResult,
} from "../../src/index.ts";

const result: ConnectResult = {
  requestId: "req_01",
  source: "call",
  changes: [
    {
      lineKey: IssueKey.parse("PRC-12"),
      kind: "ship_date",
      value: IsoDate.parse("2026-12-30"),
      evidence: "we can ship forty on the thirtieth",
      confidence: 0.92,
    },
  ],
  transcriptUrl: "https://retell.example.com/call/1",
};

describe("connectComment", () => {
  test("the machine block survives as text", () => {
    const adf = connectComment("Called the supplier, 40 of 60 ship 30 Dec.", result);
    expect(adfToText(adf)).toContain("Called the supplier");
    expect(parseLuciusBlock(adfToText(adf))).toEqual(result);
  });

  test("one paragraph per line, blank lines dropped", () => {
    const adf = connectComment("Risk radar\n\nport strike", result);
    expect(adf.content.map((node) => node.type)).toEqual(["paragraph", "paragraph", "codeBlock"]);
    expect(parseLuciusBlock(adfToText(adf))).toEqual(result);
  });

  test("the block is a lucius code block", () => {
    const adf = connectComment("summary", result) as {
      content: { type: string; attrs?: { language?: string } }[];
    };
    expect(adf.content[1]?.type).toBe("codeBlock");
    expect(adf.content[1]?.attrs?.language).toBe("lucius");
  });
});
