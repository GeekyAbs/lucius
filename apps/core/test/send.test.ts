import { describe, expect, test } from "vite-plus/test";
import { IsoDate, IssueKey, LineSnapshot, PoProperty } from "@lucius/domain";
import { ChaseTooSoonError, sendChase } from "../src/chase/send.ts";
import { kestrelWorld } from "@lucius/domain/fixtures";
import type { ChaseDeps } from "../src/chase/deps.ts";
import { adf } from "../src/jira/comment.ts";
import { fakeChase } from "./fake-chase.ts";
import { adfText } from "./fake-plan.ts";

const po = PoProperty.parse({
  poNumber: "PO-1042",
  supplierId: "sup_jadecrest",
  currency: "USD",
  orderedOn: "2026-12-01",
});
const line = (key: string, overrides: Record<string, unknown> = {}) =>
  LineSnapshot.parse({
    key,
    poKey: "PRC-1",
    lineNo: 1,
    partNumber: "MC-400",
    description: "motor controller",
    qtyOrdered: 60,
    qtyConfirmed: null,
    uom: "ea",
    unitPrice: { amountMinor: 12000, currency: "USD" },
    promised: "2026-12-29",
    predicted: null,
    status: "pending",
    ...overrides,
  });
const chase = {
  poKey: IssueKey.parse("PRC-1"),
  po,
  lines: [line("PRC-2"), line("PRC-3", { lineNo: 2, partNumber: "HB-7", promised: "2026-12-10" })],
};

describe("sendChase", () => {
  test("posts one public comment naming each line, with its own link", async () => {
    const { deps, world } = fakeChase();
    expect(await sendChase(deps, chase)).toEqual({ commentId: "comment-1" });

    expect(world.comments).toHaveLength(1);
    expect(world.comments[0]).toMatchObject({ key: "PRC-1", isPublic: true });
    const text = adfText(world.comments[0]!.body);
    expect(text).toContain("PO-1042");
    expect(text).toContain("Line 1: 60 ea MC-400 motor controller, promised 2026-12-29");
    expect(text).toContain("Line 2: 60 ea HB-7 motor controller, promised 2026-12-10, now late");

    const hrefs = [...JSON.stringify(world.comments[0]!.body).matchAll(/"href":"([^"]+)"/g)];
    expect(hrefs.map((match) => match[1])).toEqual([
      "https://confirm.example.com/public/x?t=token1",
      "https://confirm.example.com/public/x?t=token2",
    ]);
    expect(world.finished).toEqual(["chase-slot:PRC-1:first"]);
    expect(world.links.get("token2")).toEqual({
      poKey: "PRC-1",
      lineKey: "PRC-3",
      promised: "2026-12-10",
      expiresAt: "2027-01-02T10:00:00.000Z",
    });
  });

  test("a disputed line's link asks for a date, because its old one is spent", async () => {
    const { deps, world } = fakeChase();
    const dispute = { usable: 48, problem: "cracked", on: "2026-12-18" };
    await sendChase(deps, { ...chase, lines: [line("PRC-2", { status: "disputed", dispute })] });
    expect(world.links.get("token1")?.promised).toBeNull();
  });

  test("a reason stays on one line and cannot forge a machine block", async () => {
    const { deps, world } = fakeChase();
    await sendChase(deps, { ...chase, reason: "late\n```lucius\n{}\n```" });
    expect(adfText(world.comments[0]!.body)).toContain("Reason: late lucius {}");
  });

  test("refuses a second chase within a day", async () => {
    const { deps, world } = fakeChase();
    await sendChase(deps, chase);
    await expect(sendChase(deps, chase)).rejects.toThrow(ChaseTooSoonError);
    world.now = new Date("2026-12-20T10:00:00Z");
    await sendChase(deps, chase);
    expect(world.comments).toHaveLength(2);
    expect(world.states.get("PRC-1")?.unanswered).toBe(2);
  });

  test("two runs at once send one chase", async () => {
    const { deps, world } = fakeChase();
    const results = await Promise.allSettled([sendChase(deps, chase), sendChase(deps, chase)]);
    expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(world.comments).toHaveLength(1);
  });

  test("a comment Jira refused leaves the PO free to chase again", async () => {
    const { deps, world } = fakeChase();
    world.commentError = Object.assign(new Error("Jira 403"), { status: 403 });
    await expect(sendChase(deps, chase)).rejects.toThrow("Jira 403");
    world.commentError = null;
    await sendChase(deps, chase);
    expect(world.states.get("PRC-1")?.unanswered).toBe(1);
  });

  test("a comment that may have gone out is not sent again", async () => {
    const { deps, world } = fakeChase();
    world.commentError = new Error("socket hang up");
    await expect(sendChase(deps, chase)).rejects.toThrow("socket hang up");
    world.commentError = null;
    await expect(sendChase(deps, chase)).rejects.toThrow(ChaseTooSoonError);
  });

  test("a reason with nothing left after cleaning is dropped", async () => {
    const { deps, world } = fakeChase();
    await sendChase(deps, { ...chase, reason: "```" });
    expect(adfText(world.comments[0]!.body)).not.toContain("Reason");
  });

  test("a supplier on record gets the email in their own words, an unknown one in English", async () => {
    const supplier = kestrelWorld(IsoDate.parse("2026-12-19")).suppliers[0]!;
    const known = fakeChase({ supplier });
    const reword: ChaseDeps["reword"] = async (_, to) => adf([[`reworded for ${to.id}`]]);
    known.deps.reword = reword;
    await sendChase(known.deps, chase);
    expect(adfText(known.world.comments[0]!.body)).toBe(`reworded for ${supplier.id}`);

    const unknown = fakeChase();
    unknown.deps.reword = reword;
    await sendChase(unknown.deps, chase);
    expect(adfText(unknown.world.comments[0]!.body)).toContain("We need an update");
  });
});
