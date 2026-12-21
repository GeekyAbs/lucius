import { beforeEach, expect, test, vi } from "vite-plus/test";

const { asApp, asUser } = vi.hoisted(() => ({ asApp: vi.fn(), asUser: vi.fn() }));
vi.mock("@forge/api", () => ({
  default: { asApp: () => ({ requestJira: asApp }), asUser: () => ({ requestJira: asUser }) },
  assumeTrustedRoute: (path: string) => path,
  authorize: () => ({ onJiraIssue: () => ({}) }),
}));

const { getIssues, request } = await import("../src/jira/client.ts");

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

test("known issues are read by key, not searched for, and come back in the order asked", async () => {
  const issue = (key: string) => ({ id: key, key, fields: {} });
  asApp.mockResolvedValueOnce(
    reply(200, JSON.stringify({ issues: [issue("K2-4"), issue("PRC-2")], issueErrors: [] })),
  );
  const found = await getIssues(["PRC-2", "K2-9", "K2-4", "PRC-2"], {
    asApp: true,
    properties: ["lucius.line"],
  });
  expect(found.map(({ key }) => key)).toEqual(["PRC-2", "K2-4"]);
  const [path, init] = asApp.mock.calls[0] as [string, { body: string }];
  expect(path).toBe("/rest/api/3/issue/bulkfetch");
  expect(JSON.parse(init.body)).toMatchObject({
    issueIdsOrKeys: ["PRC-2", "K2-9", "K2-4"],
    properties: ["lucius.line"],
  });
});

test("more than a hundred keys go in several reads, none in no read at all", async () => {
  asUser.mockResolvedValue(reply(200, '{"issues":[]}'));
  await getIssues(Array.from({ length: 101 }, (_, n) => `K2-${n + 1}`));
  expect(asUser).toHaveBeenCalledTimes(2);
  await getIssues([]);
  expect(asUser).toHaveBeenCalledTimes(2);
});
