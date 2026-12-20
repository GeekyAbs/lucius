import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

const jira = vi.hoisted(() => ({ requestJira: vi.fn() }));
vi.mock("@forge/api", () => ({
  default: { asApp: () => jira, asUser: () => jira },
  route: (strings: TemplateStringsArray, ...values: unknown[]) => String.raw(strings, ...values),
}));

import { deleteMarker, listProjects } from "../src/jira/marker.ts";

const page = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  jira.requestJira.mockReset();
});

describe("deleteMarker", () => {
  test("a marker that is already gone is fine, any other failure is not", async () => {
    jira.requestJira.mockResolvedValueOnce(page({}, 404));
    await deleteMarker("PRC");

    jira.requestJira.mockResolvedValueOnce(page({}, 403));
    await expect(deleteMarker("PRC")).rejects.toThrow("delete marker: 403");
  });
});

test("listProjects reads every page", async () => {
  jira.requestJira
    .mockResolvedValueOnce(page({ values: [{ key: "K2", name: "K2" }], isLast: false }))
    .mockResolvedValueOnce(page({ values: [{ key: "PRC", name: "Procurement" }], isLast: true }));

  expect((await listProjects()).map(({ key }) => key)).toEqual(["K2", "PRC"]);
  expect(jira.requestJira.mock.calls[1]?.[0]).toContain("startAt=1");
});
