import { expect, test } from "vite-plus/test";
import { Supplier } from "../../src/index.ts";

const supplier = {
  id: "sup_ironpine",
  name: "Ironpine Machine Works",
  country: "US",
  timezone: "America/Chicago",
  language: "en-US",
  contacts: [
    {
      name: "Dana Ruiz",
      email: "dana@ironpine.example.com",
      phone: "+1-312-555-0142",
      role: "sales",
    },
  ],
  toneNotes: "",
  autonomy: "assist",
  planOn: "promised",
  typicalReplyHours: 30,
};

test("Supplier accepts real time zones and language tags only", () => {
  expect(Supplier.safeParse(supplier).success).toBe(true);
  expect(Supplier.safeParse({ ...supplier, timezone: "America/Gotham" }).success).toBe(false);
  expect(Supplier.safeParse({ ...supplier, language: "not a tag" }).success).toBe(false);
});
