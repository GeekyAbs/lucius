import { expect, test } from "vite-plus/test";
import type { JiraIssue } from "../src/jira/client.ts";
import { loadBlockedItems } from "../src/plan/graph.ts";

const chain = (n: number): Map<string, JiraIssue> =>
  new Map(
    Array.from({ length: n }, (_, i) => [
      `K2-${i}`,
      {
        id: `${i}`,
        key: `K2-${i}`,
        fields: {
          issuelinks: [
            { id: `l${i}`, type: { name: "Blocks" }, outwardIssue: { key: `K2-${i + 1}` } },
          ],
        },
      },
    ]),
  );

test("stops at the cap, says so, and asks for each key once", async () => {
  const issues = chain(10);
  const asked: string[] = [];
  const result = await loadBlockedItems(
    ["K2-0"],
    async (keys) => {
      asked.push(...keys);
      return keys.flatMap((key) => issues.get(key) ?? []);
    },
    4,
  );
  expect(result.items.map((item) => item.key)).toEqual(["K2-0", "K2-1", "K2-2", "K2-3"]);
  expect(result.truncated).toBe(true);
  expect(asked).toEqual(["K2-0", "K2-1", "K2-2", "K2-3"]);
});

test("a chain that ends inside the cap is complete", async () => {
  const issues = chain(3);
  const result = await loadBlockedItems(["K2-0"], async (keys) =>
    keys.flatMap((key) => issues.get(key) ?? []),
  );
  expect(result).toMatchObject({ truncated: false });
  expect(result.items).toHaveLength(3);
});
