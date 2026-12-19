import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

const { data, kvs } = vi.hoisted(() => {
  const data = new Map<string, unknown>();
  const kvs = {
    get: vi.fn(async (key: string) => data.get(key)),
    set: vi.fn(async (key: string, value: unknown, options?: { keyPolicy?: string }) => {
      if (options?.keyPolicy === "FAIL_IF_EXISTS" && data.has(key)) throw new Error("taken");
      data.set(key, value);
    }),
    delete: vi.fn(async (key: string) => void data.delete(key)),
  };
  return { data, kvs };
});
vi.mock("@forge/kvs", () => ({ kvs }));
const { claim, finish, release } = await import("../src/chase/store.ts");

beforeEach(() => {
  data.clear();
  vi.useFakeTimers({ now: new Date("2026-12-19T10:00:00Z") });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("only one of two runs at once gets the claim", async () => {
  expect(await Promise.all([claim("k"), claim("k")])).toEqual([true, false]);
});

test("a run that died gives its claim up after a while, a finished one never does", async () => {
  await claim("crashed");
  await claim("done");
  await finish("done", 90);
  vi.setSystemTime(new Date("2026-12-19T10:14:00Z"));
  expect(await claim("crashed")).toBe(false);
  vi.setSystemTime(new Date("2026-12-19T10:16:00Z"));
  expect(await claim("crashed")).toBe(true);
  expect(await claim("done")).toBe(false);
});

test("a storage error is not mistaken for a taken key", async () => {
  kvs.set.mockRejectedValueOnce(new Error("storage down"));
  await expect(claim("k")).rejects.toThrow("storage down");
});

test("the work is done either way, so a failed finish or release is logged, not thrown", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  kvs.set.mockRejectedValueOnce(new Error("finish down"));
  kvs.delete.mockRejectedValueOnce(new Error("release down"));
  await finish("confirm-used:secret", 2);
  await release("confirm-used:secret");
  expect(log.mock.calls.map(([message]) => message)).toEqual([
    expect.stringContaining("finish down"),
    expect.stringContaining("release down"),
  ]);
  // A confirm link's token works until it is used, so it stays out of the logs.
  expect(log.mock.calls.join()).not.toContain("secret");
});
