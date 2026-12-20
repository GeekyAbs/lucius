import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

vi.mock("@forge/kvs", () => import("./fake-kvs.ts"));

import { store } from "./fake-kvs.ts";
import { releaseContactCall, reserveContactCall } from "../src/calls/contact.ts";

const PHONE = "+13125550142";
const KEY = "contact-calls:13125550142";
const NOW = new Date("2026-12-18T12:00:00Z");

beforeEach(() => {
  store.clear();
});

describe("reserveContactCall", () => {
  test("stores an E.164 contact under a key Forge accepts", async () => {
    expect(await reserveContactCall(PHONE, NOW, 1)).toBe("ok");
    expect(store.get(KEY)).toEqual([NOW.toISOString()]);
  });

  test("reserves until the cap is reached", async () => {
    expect(await reserveContactCall(PHONE, NOW, 1)).toBe("ok");
    expect(await reserveContactCall(PHONE, NOW, 1)).toBe("capped");
  });

  test("forgets calls older than a day", async () => {
    store.set(KEY, ["2026-12-17T10:00:00Z"]);
    expect(await reserveContactCall(PHONE, NOW, 1)).toBe("ok");
  });

  test("is busy while another invocation holds the contact", async () => {
    store.set(`${KEY}:lock`, new Date().toISOString());
    expect(await reserveContactCall(PHONE, NOW, 1)).toBe("busy");
  });

  test("takes over a lock that is older than any invocation", async () => {
    store.set(`${KEY}:lock`, new Date(Date.now() - 5 * 60 * 1000).toISOString());
    expect(await reserveContactCall(PHONE, NOW, 1)).toBe("ok");
  });
});

describe("releaseContactCall", () => {
  test("gives the slot back", async () => {
    await reserveContactCall(PHONE, NOW, 1);
    await releaseContactCall(PHONE, NOW);
    expect(store.get(KEY)).toEqual([]);
    expect(await reserveContactCall(PHONE, NOW, 1)).toBe("ok");
  });
});
