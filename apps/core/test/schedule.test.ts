import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

const watch = vi.fn();
const digest = vi.fn();
vi.mock("../src/chase/watch.ts", () => ({ watch }));
vi.mock("../src/chase/digest.ts", () => ({ digest }));
vi.mock("@forge/llm", () => ({ chat: vi.fn() }));
vi.mock("../src/scorecard/deps.ts", () => ({
  weeklyScorecardDeps: { getPage: async () => undefined },
}));
vi.mock("../src/graph/deps.ts", () => ({ syncQuietly: vi.fn() }));

const { onDigest, onWatch } = await import("../src/triggers/schedule.ts");

const jira = { installContext: "ari:cloud:jira::site/abc" };
const confluence = { installContext: "ari:cloud:confluence::site/abc" };

describe("scheduled jobs", () => {
  beforeEach(() => {
    watch.mockReset().mockResolvedValue({ sent: [], gaveUp: [], failed: [] });
    digest.mockReset().mockResolvedValue({ emailed: [], failed: [] });
  });

  // The Confluence install has its own empty storage: run there, it would wipe every prediction.
  test("run only for the Jira install", async () => {
    await onWatch({}, confluence);
    await onDigest({}, confluence);
    expect(watch).not.toHaveBeenCalled();
    expect(digest).not.toHaveBeenCalled();

    await onWatch({}, jira);
    await onDigest({}, jira);
    expect(watch).toHaveBeenCalledOnce();
    expect(digest).toHaveBeenCalledOnce();
  });
});
