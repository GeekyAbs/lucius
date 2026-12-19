import { beforeEach, expect, test, vi } from "vite-plus/test";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../src/jira/client.ts", () => ({
  request,
  searchIssues: async () => ({
    issues: [
      { key: "PRC-1", fields: { assignee: { accountId: "acc-1", displayName: "Priya" } } },
      { key: "PRC-2", fields: { assignee: null } },
      { key: "PRC-3", fields: { assignee: null } },
    ],
  }),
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
});

test("a project whose lead cannot be read leaves only its unassigned POs without an owner", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  request.mockRejectedValue(new Error("Jira 403"));
  expect([...(await owners(["PRC-1", "PRC-2", "PRC-3"])).keys()]).toEqual(["PRC-1"]);
  log.mockRestore();
});
