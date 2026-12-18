import { describe, expect, test } from "vite-plus/test";
import {
  classifyRisk,
  isJiraKey,
  isJiraProjectKey,
  rankAtRisk,
  totalDaysLost,
  worstHop,
  type AtRiskBuild,
  type SlipHop,
} from "../src/index.ts";

const build = (key: string, daysLate: number): AtRiskBuild => ({
  key,
  summary: key,
  dueDate: "2026-12-20",
  daysLate,
  blockedBy: [],
});

describe("classifyRisk", () => {
  test("a slip inside the buffer is low", () => {
    expect(classifyRisk(3, 5)).toBe("low");
    expect(classifyRisk(0)).toBe("low");
  });

  test("up to two days over the buffer is medium", () => {
    expect(classifyRisk(1, 0)).toBe("medium");
    expect(classifyRisk(7, 5)).toBe("medium");
  });

  test("up to a week over is high", () => {
    expect(classifyRisk(3)).toBe("high");
    expect(classifyRisk(7)).toBe("high");
  });

  test("more than a week over is critical", () => {
    expect(classifyRisk(8)).toBe("critical");
    expect(classifyRisk(30, 2)).toBe("critical");
  });

  test("negative days late and negative buffers do not flip the result", () => {
    expect(classifyRisk(-4, -2)).toBe("low");
    expect(classifyRisk(1, -3)).toBe("medium");
  });
});

describe("rankAtRisk", () => {
  test("most days late first", () => {
    const ranked = rankAtRisk([build("K2-1", 2), build("K2-2", 9), build("K2-3", 4)]);
    expect(ranked.map((b) => b.key)).toEqual(["K2-2", "K2-3", "K2-1"]);
  });

  test("ties break on key so the order is stable", () => {
    const ranked = rankAtRisk([build("K2-9", 3), build("K2-2", 3)]);
    expect(ranked.map((b) => b.key)).toEqual(["K2-2", "K2-9"]);
  });

  test("does not mutate the input", () => {
    const input = [build("K2-1", 1), build("K2-2", 5)];
    rankAtRisk(input);
    expect(input.map((b) => b.key)).toEqual(["K2-1", "K2-2"]);
  });

  test("empty stays empty", () => {
    expect(rankAtRisk([])).toEqual([]);
  });
});

describe("slip chain helpers", () => {
  const chain: SlipHop[] = [
    { key: "PRC-12", kind: "line", daysLost: 4 },
    { key: "K2-7", kind: "build-task", daysLost: 9 },
    { key: "1.0", kind: "release", daysLost: 9 },
  ];

  test("total days is the deepest hop, not the sum", () => {
    expect(totalDaysLost(chain)).toBe(9);
  });

  test("worst hop is the first of the deepest", () => {
    expect(worstHop(chain)?.key).toBe("K2-7");
  });

  test("empty chain has no worst hop and no days lost", () => {
    expect(worstHop([])).toBeNull();
    expect(totalDaysLost([])).toBe(0);
  });
});

describe("isJiraKey", () => {
  test("accepts real keys", () => {
    expect(isJiraKey("K2-12")).toBe(true);
    expect(isJiraKey("PRC-104")).toBe(true);
    expect(isJiraKey("MY_PROJ-7")).toBe(true);
  });

  test("rejects anything else", () => {
    expect(isJiraKey("k2-12")).toBe(false);
    expect(isJiraKey("K2")).toBe(false);
    expect(isJiraKey("K2-")).toBe(false);
    expect(isJiraKey("K2-12 OR 1=1")).toBe(false);
    expect(isJiraKey("")).toBe(false);
  });
});

describe("isJiraProjectKey", () => {
  test("accepts project keys", () => {
    expect(isJiraProjectKey("K2")).toBe(true);
    expect(isJiraProjectKey("PRC")).toBe(true);
    expect(isJiraProjectKey("MY_PROJ")).toBe(true);
  });

  test("rejects issue keys and injection attempts", () => {
    expect(isJiraProjectKey("K2-12")).toBe(false);
    expect(isJiraProjectKey("k2")).toBe(false);
    expect(isJiraProjectKey('K2" OR project = "X')).toBe(false);
    expect(isJiraProjectKey("")).toBe(false);
  });
});
