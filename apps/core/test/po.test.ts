import { expect, test, vi } from "vite-plus/test";

const { requestJira } = vi.hoisted(() => ({ requestJira: vi.fn() }));
vi.mock("@forge/api", () => ({
  default: { asApp: () => ({ requestJira }) },
  route: (parts: TemplateStringsArray, ...values: string[]) =>
    String.raw({ raw: parts }, ...values),
}));
const { loadPo } = await import("../src/jira/po.ts");

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const property = {
  poKey: "PRC-1",
  lineNo: 1,
  partNumber: "MC-400",
  description: "",
  qtyOrdered: 60,
  qtyConfirmed: null,
  uom: "ea",
  unitPrice: { amountMinor: 1, currency: "USD" },
  predicted: null,
  status: "pending",
};
const line = (
  key: string,
  category: string,
  resolution: string | null,
  changed = "2026-12-18T09:40:52.981-0500",
) => ({
  key,
  fields: {
    duedate: "2026-12-22",
    status: { statusCategory: { key: category } },
    resolution: resolution && { name: resolution },
    statuscategorychangedate: changed,
  },
  properties: { "lucius.line": property },
});

test("a closed line has arrived, a cancelled one is off the order", async () => {
  requestJira.mockImplementation(async (path: string) =>
    path.includes("/properties/")
      ? ok({
          value: {
            poNumber: "PO-1",
            supplierId: "sup_a",
            currency: "USD",
            orderedOn: "2026-12-01",
          },
        })
      : ok({
          issues: [
            line("PRC-2", "new", null),
            line("PRC-3", "done", "Done"),
            line("PRC-4", "done", null),
            line("PRC-5", "done", "Won't Do"),
            line("PRC-6", "done", "Canceled"),
            line("PRC-7", "done", "Not a Duplicate"),
            // Late evening at the site is already the next day in UTC, which every other date uses.
            line("PRC-8", "done", "Done", "2026-12-18T23:43:08.000-0500"),
            line("PRC-9", "done", "Done", "not a date"),
          ],
        }),
  );
  const loaded = await loadPo("PRC-1");
  expect(loaded?.lines.map(({ key }) => key)).toEqual([
    "PRC-2",
    "PRC-3",
    "PRC-4",
    "PRC-7",
    "PRC-8",
    "PRC-9",
  ]);
  expect(Object.fromEntries(loaded!.closedOn)).toEqual({
    "PRC-3": "2026-12-18",
    "PRC-4": "2026-12-18",
    "PRC-7": "2026-12-18",
    "PRC-8": "2026-12-19",
  });
});
