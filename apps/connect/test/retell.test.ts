import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test } from "vite-plus/test";
import { verifyWebhook } from "../src/providers/retell.ts";

const KEY = "test-api-key";
const NOW = Date.parse("2026-12-18T12:00:00Z");
const sign = (body: string, at: number) =>
  `v=${at},d=${createHmac("sha256", KEY)
    .update(body + at)
    .digest("hex")}`;

describe("verifyWebhook", () => {
  let saved: string | undefined;

  beforeEach(() => {
    saved = process.env.RETELL_API_KEY;
    process.env.RETELL_API_KEY = KEY;
  });

  afterEach(() => {
    if (saved === undefined) delete process.env.RETELL_API_KEY;
    else process.env.RETELL_API_KEY = saved;
  });

  test("accepts a fresh signature over the raw body", () => {
    const body = '{"event":"call_analyzed"}';
    expect(verifyWebhook(body, sign(body, NOW), NOW)).toBe(true);
  });

  test("rejects a body that changed after signing", () => {
    const signature = sign('{"event":"call_ended"}', NOW);
    expect(verifyWebhook('{"event":"call_analyzed"}', signature, NOW)).toBe(false);
  });

  test("rejects a replay older than five minutes", () => {
    const body = "{}";
    expect(verifyWebhook(body, sign(body, NOW - 6 * 60 * 1000), NOW)).toBe(false);
  });

  test("rejects a missing or malformed signature", () => {
    expect(verifyWebhook("{}", undefined, NOW)).toBe(false);
    expect(verifyWebhook("{}", "nonsense", NOW)).toBe(false);
  });

  test("rejects everything when the key is not configured", () => {
    delete process.env.RETELL_API_KEY;
    expect(verifyWebhook("{}", sign("{}", NOW), NOW)).toBe(false);
  });
});
