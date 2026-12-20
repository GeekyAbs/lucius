import { expect, test } from "vite-plus/test";
import type { ScorecardPage } from "@lucius/domain";
import { kestrelWorld } from "@lucius/domain/fixtures";
import { publishScorecard, type ScorecardDeps } from "../src/scorecard/publish.ts";

const world = kestrelWorld("2026-12-20" as Parameters<typeof kestrelWorld>[0]);

function confluence() {
  const pages: { title: string; version: number }[] = [];
  const saved: ScorecardPage[] = [];
  let now = new Date("2026-12-20T10:00:00Z");
  const deps: ScorecardDeps = {
    now: () => now,
    suppliers: async () => world.suppliers,
    history: async (id) => world.history.filter(({ supplierId }) => supplierId === id),
    lines: async () => [],
    spaceId: async (key) => (key === "OPS" ? "42" : null),
    async findPage(_, title) {
      const at = pages.findIndex((page) => page.title === title);
      return at < 0 ? null : { id: String(at), version: pages[at]!.version };
    },
    async writePage({ title, existing }) {
      if (existing) pages[Number(existing.id)]!.version = existing.version + 1;
      else pages.push({ title, version: 1 });
      return "https://kestrel.example.com/wiki/spaces/OPS/pages/1";
    },
    async savePage(page) {
      saved.push(page);
    },
  };
  return { deps, pages, saved, setNow: (iso: string) => (now = new Date(iso)) };
}

test("one page a week, updated when published again", async () => {
  const { deps, pages, saved, setNow } = confluence();
  await publishScorecard(deps, "OPS");
  await publishScorecard(deps, "OPS");
  setNow("2026-12-21T10:00:00Z");
  await publishScorecard(deps, "OPS");
  expect(pages).toEqual([
    { title: "Supplier scorecard, week of 2026-12-14", version: 2 },
    { title: "Supplier scorecard, week of 2026-12-21", version: 1 },
  ]);
  expect(saved.at(-1)).toMatchObject({ weekOf: "2026-12-21", spaceKey: "OPS" });
});

test("an unknown space is an error, not a page somewhere else", async () => {
  const { deps, pages } = confluence();
  await expect(publishScorecard(deps, "NOPE")).rejects.toThrow("NOPE");
  expect(pages).toEqual([]);
});
