import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

const watch = vi.fn();
const digest = vi.fn();
vi.mock("../src/chase/watch.ts", () => ({ watch }));
vi.mock("../src/chase/digest.ts", () => ({ digest }));
vi.mock("@forge/llm", () => ({ chat: vi.fn() }));
const publishWeekly = vi.fn();
const [claim, release] = [vi.fn(), vi.fn()];
vi.mock("../src/scorecard/deps.ts", () => ({ weeklyScorecardDeps: {} }));
vi.mock("../src/scorecard/publish.ts", () => ({ publishWeekly }));
vi.mock("../src/chase/store.ts", async (original) => ({
  ...(await original<typeof import("../src/chase/store.ts")>()),
  claim,
  release,
}));
vi.mock("../src/graph/deps.ts", () => ({ syncQuietly: vi.fn() }));

const { onDigest, onScorecard, onWatch } = await import("../src/triggers/schedule.ts");

const jira = { installContext: "ari:cloud:jira::site/abc" };
const confluence = { installContext: "ari:cloud:confluence::site/abc" };

describe("scheduled jobs", () => {
  beforeEach(() => {
    watch.mockReset().mockResolvedValue({ sent: [], gaveUp: [], failed: [] });
    digest.mockReset().mockResolvedValue({ emailed: [], failed: [] });
    publishWeekly.mockReset().mockResolvedValue("published");
    claim.mockReset().mockResolvedValue(true);
    release.mockReset();
  });

  // The Confluence install has its own empty storage: run there, it would wipe every prediction.
  test("run only for the Jira install", async () => {
    await onWatch({}, confluence);
    await onDigest({}, confluence);
    await onScorecard({}, confluence);
    expect(publishWeekly).not.toHaveBeenCalled();
    expect(watch).not.toHaveBeenCalled();
    expect(digest).not.toHaveBeenCalled();

    await onWatch({}, jira);
    await onDigest({}, jira);
    expect(watch).toHaveBeenCalledOnce();
    expect(digest).toHaveBeenCalledOnce();
  });
  test("a scorecard run leaves a held claim alone, and lets go of its own when it fails", async () => {
    claim.mockResolvedValueOnce(false);
    await onScorecard({}, jira);
    expect(publishWeekly).not.toHaveBeenCalled();
    publishWeekly.mockRejectedValueOnce(new Error("storage"));
    await expect(onScorecard({}, jira)).rejects.toThrow("storage");
    expect(release).toHaveBeenCalledOnce();
  });
});
