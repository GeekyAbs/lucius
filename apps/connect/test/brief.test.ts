import { describe, expect, test } from "vite-plus/test";
import type { ConnectRequest, LineSnapshot } from "@lucius/domain";
import { callBrief } from "../src/calls/brief.ts";

const request = {
  id: "req_01",
  kind: "call",
  lineKeys: ["PRC-24"],
  reason: "Ironpine has not answered three emails",
  createdAt: "2026-12-21T09:00:00Z",
  buyer: { name: "Asha Rao" },
  supplier: {
    name: "Ironpine Machine Works",
    timezone: "America/Chicago",
    contactName: "Dana Ruiz",
    phone: "+13125550142",
  },
} as ConnectRequest;
const lines = [
  {
    key: "PRC-24",
    lineNo: 1,
    partNumber: "CH-BASE",
    description: "Chassis base plate",
    qtyOrdered: 12,
    uom: "ea",
    promised: "2026-12-19",
  },
] as LineSnapshot[];

describe("callBrief", () => {
  test("a chase names the buyer, the order and what was promised", () => {
    const { opening, variables } = callBrief(request, "KR-PO-2046", lines, {}, "call");

    expect(opening).toBe(
      "Hi, this is Lucius, an AI assistant calling for Asha Rao about purchase order KR-PO-2046. Am I speaking with Dana Ruiz?",
    );
    expect(variables).toMatchObject({
      call_kind: "late order",
      po_number: "KR-PO-2046",
      reason: "Ironpine has not answered three emails",
    });
    expect(variables.line_details).toContain("promised 2026-12-19");
  });

  test("the agent counts days in the supplier's time zone", () => {
    expect(callBrief(request, "KR-PO-2046", lines, {}, "call").variables.system_timezone).toBe(
      "America/Chicago",
    );
  });

  test("a quote call tells the other supplier nothing about the late order", () => {
    const tracking = { tracking_number: "1Z999AA10123456784", tracking_status: "exception" };
    const brief = callBrief(request, "KR-PO-2046", lines, tracking, "quote");

    expect(brief.opening).toBe(
      "Hi, this is Lucius, an AI assistant calling for Asha Rao to ask for a quote. Am I speaking with Dana Ruiz?",
    );
    expect(brief.variables.call_kind).toBe("quote");
    expect(brief.variables.line_details).toContain('CH-BASE "Chassis base plate", 12 ea');
    const told = JSON.stringify(brief);
    for (const secret of ["KR-PO-2046", "three emails", "2026-12-19", "promised", "1Z999"]) {
      expect(told).not.toContain(secret);
    }
  });

  test("says something sensible when core sent no names", () => {
    const bare = { ...request, buyer: undefined, supplier: undefined } as ConnectRequest;
    expect(callBrief(bare, "KR-PO-2046", lines, {}, "call").opening).toBe(
      "Hi, this is Lucius, an AI assistant calling for the procurement team about purchase order KR-PO-2046.",
    );
  });
});
