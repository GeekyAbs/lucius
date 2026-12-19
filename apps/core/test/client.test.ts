import { beforeEach, expect, test, vi } from "vite-plus/test";

const { asApp, asUser } = vi.hoisted(() => ({ asApp: vi.fn(), asUser: vi.fn() }));
vi.mock("@forge/api", () => ({
  default: { asApp: () => ({ requestJira: asApp }), asUser: () => ({ requestJira: asUser }) },
  assumeTrustedRoute: (path: string) => path,
  authorize: () => ({ onJiraIssue: () => ({}) }),
}));

const { request } = await import("../src/jira/client.ts");

beforeEach(() => {
  asApp.mockReset();
  asUser.mockReset();
});

const reply = (status: number, body: string) => ({
  ok: status < 400,
  status,
  text: async () => body,
});

test("an app write that succeeds with an empty body returns undefined", async () => {
  asApp.mockResolvedValueOnce(reply(200, ""));
  const path = "/rest/api/3/issue/PRC-2/properties/lucius.line";
  const result = await request(path, { method: "PUT", body: { status: "delayed" }, asApp: true });
  expect(result).toBeUndefined();
  expect(asApp).toHaveBeenCalledWith(
    path,
    expect.objectContaining({ method: "PUT", body: '{"status":"delayed"}' }),
  );
  expect(asUser).not.toHaveBeenCalled();
});

test("a user request parses its JSON body", async () => {
  asUser.mockResolvedValueOnce(reply(201, '{"id":"10007"}'));
  const path = "/rest/api/3/issue/PRC-1/comment";
  await expect(request(path, { method: "POST", body: { a: 1 } })).resolves.toEqual({ id: "10007" });
  expect(asUser).toHaveBeenCalledWith(
    path,
    expect.objectContaining({ method: "POST", body: '{"a":1}' }),
  );
});
