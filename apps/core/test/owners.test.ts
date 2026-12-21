import { beforeEach, expect, test, vi } from "vite-plus/test";

const { request, getIssues } = vi.hoisted(() => ({
  request: vi.fn(),
  getIssues: vi.fn(async (keys: string[], _options: { asApp: boolean }) =>
    keys.map((key) => ({
      key,
      fields: {
        assignee: key === "PRC-1" ? { accountId: "acc-1", displayName: "Priya" } : null,
      },
    })),
  ),
}));
vi.mock("../src/jira/client.ts", () => ({
  request,
  getIssues,
}));
const { owners } = await import("../src/jira/owners.ts");

beforeEach(() => {
  request.mockReset();
});

test("a PO belongs to its assignee, else to the project lead", async () => {
  request.mockResolvedValue({ lead: { accountId: "acc-lead", displayName: "Sam" } });
  expect(Object.fromEntries(await owners(["PRC-1", "PRC-2", "PRC-3"]))).toEqual({
    "PRC-1": { accountId: "acc-1", name: "Priya" },
    "PRC-2": { accountId: "acc-lead", name: "Sam" },
    "PRC-3": { accountId: "acc-lead", name: "Sam" },
  });
  expect(request).toHaveBeenCalledTimes(1);
  expect(getIssues).toHaveBeenCalledWith(["PRC-1", "PRC-2", "PRC-3"], { asApp: true });
});

test("a project whose lead cannot be read leaves only its unassigned POs without an owner", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  request.mockRejectedValue(new Error("Jira 403"));
  expect([...(await owners(["PRC-1", "PRC-2", "PRC-3"])).keys()]).toEqual(["PRC-1"]);
  log.mockRestore();
});
