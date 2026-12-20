import { vi } from "vite-plus/test";

// https://developer.atlassian.com/platform/forge/limits-kvs-ce/
const FORGE_KEY = /^(?!\s+$)[a-zA-Z0-9:._\s-#]+$/;

/** What storage holds. Clear it before each test. */
export const store = new Map<string, unknown>();
/** Keys whose next write fails without landing. */
export const failSet = new Set<string>();
/** Keys whose next write lands and then fails. */
export const failAfterSet = new Set<string>();

/** In-memory Forge storage that refuses what Forge refuses. Use: vi.mock("@forge/kvs", () => import("./fake-kvs.ts")) */
export const kvs = {
  get: vi.fn(async (key: string) => store.get(key)),
  set: vi.fn(async (key: string, value: unknown, options?: { keyPolicy?: string }) => {
    if (!FORGE_KEY.test(key)) throw new Error(`invalid Forge storage key: ${key}`);
    if (options?.keyPolicy === "FAIL_IF_EXISTS" && store.has(key)) {
      throw new Error("key already exists");
    }
    if (failSet.delete(key)) throw new Error(`kvs is down for ${key}`);
    store.set(key, value);
    if (failAfterSet.delete(key)) throw new Error("network died after commit");
  }),
  delete: vi.fn(async (key: string) => {
    store.delete(key);
  }),
};
