import { describe, expect, test } from "vite-plus/test";
import { Change, ConnectRequest, IssueKey } from "@lucius/domain";
import { kestrelWorld } from "@lucius/domain/fixtures";
import { IsoDate } from "@lucius/domain";
import { askConnect, requestFromBuyer, trackReply } from "../src/connect/request.ts";
import { fakeConnect } from "./fake-connect.ts";
import { line, po as jadecrestPo } from "./fake-watch.ts";

const { suppliers } = kestrelWorld(IsoDate.parse("2026-12-19"));
const poKey = IssueKey.parse("PRC-1");
const lineKey = IssueKey.parse("PRC-2");
const orderFrom = (supplierId: string) => ({
  ...jadecrestPo,
  supplierId: suppliers.find(({ id }) => id === supplierId)!.id,
});
const quillbridge = orderFrom("sup_quillbridge");
const call = {
  id: "req_1",
  poKey,
  po: quillbridge,
  kind: "call" as const,
  lineKeys: [lineKey],
  reason: "no reply after 3 chases",
};

describe("askConnect", () => {
  test("a call names the buyer and the contact with a phone", async () => {
    const { deps, requests } = fakeConnect({ suppliers });
    const asked = await askConnect(deps, call);
    expect(asked).toEqual({ request: requests[0]!.request });
    expect(ConnectRequest.parse(requests[0]!.request)).toEqual({
      id: "req_1",
      kind: "call",
      lineKeys: ["PRC-2"],
      reason: "no reply after 3 chases",
      createdAt: "2026-12-19T10:00:00.000Z",
      buyer: { name: "Priya" },
      supplier: {
        name: "Quillbridge Components",
        timezone: "America/New_York",
        contactName: "Rita Vance",
        phone: "+1-212-555-0163",
      },
    });
  });

  test("writes nothing when Connect is missing or has the feature switched off", async () => {
    for (const capabilities of [null, ["track", "radar"]]) {
      const { deps, requests } = fakeConnect({ suppliers, capabilities });
      expect(await askConnect(deps, call)).toHaveProperty("refused");
      expect(requests).toEqual([]);
    }
  });

  test("does not ask for a call nobody can answer", async () => {
    const { deps, requests } = fakeConnect({ suppliers });
    const asked = await askConnect(deps, { ...call, po: orderFrom("sup_jadecrest") });
    expect(asked).toEqual({ refused: "Jadecrest Motion Co. has no phone number on record." });
    expect(requests).toEqual([]);
  });

  test("a quote carries the supplier's alternates that have a phone", async () => {
    const { deps, requests } = fakeConnect({ suppliers });
    await askConnect(deps, { ...call, kind: "quote", po: orderFrom("sup_jadecrest") });
    expect(requests[0]!.request.alternates).toEqual([
      expect.objectContaining({ name: "Quillbridge Components", contactName: "Rita Vance" }),
    ]);
    expect(requests[0]!.request.supplier).toBeUndefined();
  });

  test("never asks a supplier to quote against itself", async () => {
    const { deps, requests } = fakeConnect({
      suppliers: suppliers.map((s) =>
        s.id === "sup_quillbridge" ? { ...s, alternates: ["sup_quillbridge"] } : s,
      ) as typeof suppliers,
    });
    const asked = await askConnect(deps, { ...call, kind: "quote" });
    expect(asked).toHaveProperty("refused");
    expect(requests).toEqual([]);
  });

  test("a quote with no alternate on record is refused", async () => {
    const { deps, requests } = fakeConnect({ suppliers });
    const asked = await askConnect(deps, { ...call, kind: "quote", po: orderFrom("sup_ironpine") });
    expect(asked).toHaveProperty("refused");
    expect(requests).toEqual([]);
  });
});

describe("trackReply", () => {
  const tracking = (carrier: string | null, number: string) =>
    Change.parse({
      lineKey,
      kind: "tracking_number",
      value: { carrier, number },
      evidence: number,
      confidence: 0.9,
    });
  const reply = (changes: Change[]) => ({ poKey, po: quillbridge, commentId: "10001", changes });

  test("asks Connect to check every number, under an id that repeats with the comment", async () => {
    const { deps, requests } = fakeConnect({ suppliers });
    const changes = [
      tracking("FedEx Express", "123456789012"),
      tracking(null, "1Z999AA10123456784"),
    ];
    await trackReply(deps, reply(changes));
    await trackReply(deps, reply(changes));
    expect(requests[0]!.request).toMatchObject({
      kind: "track",
      lineKeys: ["PRC-2"],
      tracking: [
        { lineKey: "PRC-2", carrier: "fedex", number: "123456789012" },
        { lineKey: "PRC-2", carrier: null, number: "1Z999AA10123456784" },
      ],
    });
    expect(requests[1]!.request.id).toBe(requests[0]!.request.id);
  });

  test("leaves out a carrier Connect cannot check, and replies without a number", async () => {
    const { deps, requests } = fakeConnect({ suppliers });
    await trackReply(deps, reply([tracking("Maersk", "1234567890")]));
    await trackReply(deps, reply([]));
    expect(requests).toEqual([]);
  });
});

describe("requestFromBuyer", () => {
  const loaded = { po: quillbridge, lines: [line("PRC-1", "PRC-2")] };
  const input = { poKey, kind: "call" as const, lineKeys: [lineKey], reason: "EVT is close" };
  const buyer = { loadPo: async () => loaded, canEdit: async () => true };

  test("writes the request and gives each press its own id", async () => {
    const { deps, requests } = fakeConnect({ suppliers });
    const first = await requestFromBuyer({ ...deps, ...buyer }, input);
    const second = await requestFromBuyer({ ...deps, ...buyer }, input);
    expect(requests.map(({ request }) => request)).toEqual([first, second]);
    expect(first.id).not.toBe(second.id);
  });

  test("refuses someone who may not edit the order, and lines from another one", async () => {
    const { deps, requests } = fakeConnect({ suppliers });
    await expect(
      requestFromBuyer({ ...deps, ...buyer, canEdit: async () => false }, input),
    ).rejects.toThrow("permission");
    const other = { ...input, lineKeys: [IssueKey.parse("PRC-9")] };
    await expect(requestFromBuyer({ ...deps, ...buyer }, other)).rejects.toThrow("PRC-9");
    expect(requests).toEqual([]);
  });
});
