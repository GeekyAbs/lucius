import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({ store: new Map<string, unknown>() }));

// Forge storage keys: /^(?!\s+$)[a-zA-Z0-9:._\s-#]+$/ - no "+", so this mock must refuse one.
const FORGE_KEY = /^(?!\s+$)[a-zA-Z0-9:._\s-#]+$/;

vi.mock("@forge/kvs", () => ({
  kvs: {
    get: async (key: string) => state.store.get(key),
    set: async (key: string, value: unknown, options?: { keyPolicy?: string }) => {
      if (!FORGE_KEY.test(key)) throw new Error(`invalid Forge storage key: ${key}`);
      if (options?.keyPolicy === "FAIL_IF_EXISTS" && state.store.has(key)) {
        throw new Error("key already exists");
      }
      state.store.set(key, value);
    },
    delete: async (key: string) => {
      state.store.delete(key);
    },
  },
}));

import { releaseContactCall, reserveContactCall } from "../src/calls/contact.ts";

const PHONE = "+13125550142";
const KEY = "contact-calls:13125550142";
const NOW = new Date("2026-12-18T12:00:00Z");

beforeEach(() => {
  state.store.clear();
});

describe("reserveContactCall", () => {
  test("stores an E.164 contact under a key Forge accepts", async () => {
    expect(await reserveContactCall(PHONE, NOW, 1)).toBe("ok");
    expect(state.store.get(KEY)).toEqual([NOW.toISOString()]);
  });

  test("reserves until the cap is reached", async () => {
    expect(await reserveContactCall(PHONE, NOW, 1)).toBe("ok");
    expect(await reserveContactCall(PHONE, NOW, 1)).toBe("capped");
  });

  test("forgets calls older than a day", async () => {
    state.store.set(KEY, ["2026-12-17T10:00:00Z"]);
    expect(await reserveContactCall(PHONE, NOW, 1)).toBe("ok");
  });

  test("is busy while another invocation holds the contact", async () => {
    state.store.set(`${KEY}:lock`, new Date().toISOString());
    expect(await reserveContactCall(PHONE, NOW, 1)).toBe("busy");
  });

  test("takes over a lock that is older than any invocation", async () => {
    state.store.set(`${KEY}:lock`, new Date(Date.now() - 5 * 60 * 1000).toISOString());
    expect(await reserveContactCall(PHONE, NOW, 1)).toBe("ok");
  });
});

describe("releaseContactCall", () => {
  test("gives the slot back", async () => {
    await reserveContactCall(PHONE, NOW, 1);
    await releaseContactCall(PHONE, NOW);
    expect(state.store.get(KEY)).toEqual([]);
    expect(await reserveContactCall(PHONE, NOW, 1)).toBe("ok");
  });
});
