import { expect, test, vi } from "vite-plus/test";

const { requestJira } = vi.hoisted(() => ({ requestJira: vi.fn() }));
vi.mock("@forge/api", () => ({
  default: { asApp: () => ({ requestJira }), asUser: () => ({ requestJira }) },
  assumeTrustedRoute: (path: string) => path,
  authorize: () => ({ onJiraIssue: () => ({}) }),
}));

const { request } = await import("../src/jira/client.ts");

const reply = (status: number, body: string) => ({
  ok: status < 400,
  status,
  text: async () => body,
});

test("a write that succeeds with an empty body returns undefined", async () => {
  requestJira.mockResolvedValueOnce(reply(200, ""));
  await expect(
    request("/rest/api/3/issue/PRC-2/properties/lucius.line", {
      method: "PUT",
      body: {},
      asApp: true,
    }),
  ).resolves.toBeUndefined();
});

test("a JSON body is parsed", async () => {
  requestJira.mockResolvedValueOnce(reply(201, '{"id":"10007"}'));
  await expect(
    request("/rest/api/3/issue/PRC-1/comment", { method: "POST", body: {} }),
  ).resolves.toEqual({ id: "10007" });
});
