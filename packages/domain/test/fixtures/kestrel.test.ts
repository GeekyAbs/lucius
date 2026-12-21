import { describe, expect, test } from "vite-plus/test";
import { kestrelWorld } from "../../fixtures/kestrel.ts";
import { IsoDate, daysBetween, evidenceHolds } from "../../src/index.ts";

const today = IsoDate.parse("2026-12-18");
const world = kestrelWorld(today);

describe("kestrelWorld", () => {
  test("dates follow the seed day, EVT nine days out", () => {
    for (const seed of [today, IsoDate.parse("2028-02-27")]) {
      const evt = kestrelWorld(seed).plan.find((item) => item.ref === "evt");
      expect(evt && daysBetween(seed, evt.due)).toBe(9);
    }
  });

  test("every reference resolves", () => {
    const planRefs = new Set(world.plan.map((item) => item.ref));
    const suppliers = new Map(world.suppliers.map((s) => [s.id, s]));
    const pos = new Map(world.pos.map((po) => [po.ref, po]));
    const problems: string[] = [];

    for (const item of world.plan)
      for (const ref of item.blocks) if (!planRefs.has(ref)) problems.push(ref);
    for (const po of world.pos) {
      if (!suppliers.has(po.property.supplierId)) problems.push(po.property.supplierId);
      for (const line of po.lines) {
        for (const ref of line.blocks) if (!planRefs.has(ref)) problems.push(ref);
        if (line.unitPrice.currency !== po.property.currency) problems.push(`${line.ref} currency`);
      }
    }
    for (const { id, alternates } of world.suppliers)
      for (const other of alternates)
        if (other === id || !suppliers.has(other)) problems.push(`${id} alternate ${other}`);
    for (const event of world.history)
      if (!suppliers.has(event.supplierId)) problems.push(event.supplierId);
    for (const reply of world.replies) {
      const po = pos.get(reply.poRef);
      const supplier = po && suppliers.get(po.property.supplierId);
      if (!supplier?.contacts.some((c) => c.email === reply.from))
        problems.push(`${reply.beat} sender`);
    }
    expect(problems).toEqual([]);
  });

  test("each simulator reply's expected reading is backed by its own text", () => {
    const problems: string[] = [];
    for (const reply of world.replies) {
      const parts = new Set(
        world.pos.find((po) => po.ref === reply.poRef)?.lines.map((l) => l.partNumber),
      );
      for (const change of reply.expected.changes) {
        if (!evidenceHolds(reply.text, change.evidence))
          problems.push(`${reply.beat}: ${change.evidence}`);
        if (change.lineRef === null || !parts.has(change.lineRef))
          problems.push(`${reply.beat}: ${change.lineRef}`);
      }
      for (const { evidence } of reply.expected.unclear) {
        if (evidence !== null && !evidenceHolds(reply.text, evidence))
          problems.push(`${reply.beat}: ${evidence}`);
      }
    }
    expect(problems).toEqual([]);
  });
});

test("the milestones block each other in order, and release 1.0 is two days after PVT", () => {
  const blocks = new Map(world.plan.map((item) => [item.ref, item.blocks]));
  expect(["evt", "dvt", "pvt"].map((ref) => blocks.get(ref))).toEqual([["dvt"], ["pvt"], []]);
  const pvt = world.plan.find(({ ref }) => ref === "pvt")!;
  expect(daysBetween(pvt.due, world.release.releaseDate)).toBe(2);
});

test("a plan item comes after everything it blocks, so its links can be made with it", () => {
  const seen = new Set<string>();
  for (const { ref, blocks } of world.plan) {
    expect(blocks.filter((target) => !seen.has(target))).toEqual([]);
    seen.add(ref);
  }
});
