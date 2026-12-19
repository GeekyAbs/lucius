import { beforeEach, expect, test, vi } from "vite-plus/test";

const { data, set } = vi.hoisted(() => ({ data: new Map<string, unknown>(), set: vi.fn() }));
vi.mock("@forge/kvs", () => ({
  kvs: { get: async (key: string) => data.get(key), set, delete: async () => {} },
}));
const { claim } = await import("../src/chase/store.ts");

beforeEach(() => {
  data.clear();
  set.mockReset();
});

test("claims with a write that fails when the key exists", async () => {
  expect(await claim("k", 7)).toBe(true);
  expect(set.mock.calls[0]?.[2]).toEqual({
    keyPolicy: "FAIL_IF_EXISTS",
    ttl: { unit: "DAYS", value: 7 },
  });
});

test("a taken key is not claimed, any other storage error is thrown", async () => {
  set.mockRejectedValue(new Error("rejected"));
  await expect(claim("k", 7)).rejects.toThrow("rejected");
  data.set("k", "2026-12-19T10:00:00.000Z");
  expect(await claim("k", 7)).toBe(false);
});
