import { expect, test, vi } from "vite-plus/test";

const { answerLink } = vi.hoisted(() => ({ answerLink: vi.fn() }));
vi.mock("../src/chase/confirm.ts", () => ({ answerLink }));
vi.mock("../src/chase/deps.ts", () => ({ forgeChaseDeps: {} }));
vi.mock("../src/plan/deps.ts", () => ({ forgePlanDeps: {} }));
vi.mock("../src/jira/po.ts", () => ({ loadPo: async () => null }));
const { onConfirm } = await import("../src/webtriggers/confirm.ts");

test("a failure shows the supplier a page, not a Forge error", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  answerLink.mockRejectedValueOnce(new Error("Jira 500"));
  expect(await onConfirm({ method: "POST", queryParameters: { t: ["abc"] } })).toEqual({
    outputKey: "failed",
  });
  expect(log).toHaveBeenCalledWith(expect.stringContaining("confirm.failed"));
  log.mockRestore();
});
