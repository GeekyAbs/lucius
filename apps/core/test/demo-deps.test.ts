import { beforeEach, expect, test, vi } from "vite-plus/test";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../src/jira/client.ts", () => ({ request }));

const { forgeSeedDeps } = await import("../src/demo/deps.ts");

const deps = forgeSeedDeps("admin");
const K2 = { key: "K2", name: "Kestrel Robotics K2" };
const sent = () => request.mock.calls.map(([, { body }]) => body.projectTypeKey);

beforeEach(() => request.mockReset());

test("the build space is a software space when the site has Jira", async () => {
  request.mockResolvedValueOnce({ id: 10_001 });
  await expect(deps.createProject(K2)).resolves.toEqual({ id: "10001" });
  expect(sent()).toEqual(["software"]);
});

test("a site with only Jira Service Management gets a business space", async () => {
  request
    .mockRejectedValueOnce(
      new Error('Jira 400: {"projectType":"An invalid project type was specified."}'),
    )
    .mockResolvedValueOnce({ id: 10_002 });
  await expect(deps.createProject(K2)).resolves.toEqual({ id: "10002" });
  expect(sent()).toEqual(["software", "business"]);
});

test("a key held by the trash is explained, also for a business space", async () => {
  request
    .mockRejectedValueOnce(new Error("An invalid project type was specified."))
    .mockRejectedValueOnce(new Error("Project 'x' uses this project key."));
  await expect(deps.createProject(K2)).rejects.toThrow("Spaces > Trash");
});

test("any other refusal is not retried", async () => {
  request.mockRejectedValueOnce(new Error("Jira 403"));
  await expect(deps.createProject(K2)).rejects.toThrow("403");
  expect(sent()).toEqual(["software"]);
});
