import { describe, expect, test, vi } from "vite-plus/test";

const sent = vi.hoisted(() => ({ bodies: [] as unknown[] }));

vi.mock("@forge/api", () => {
  const requestJira = async (_url: string, init?: { body?: string }) => {
    sent.bodies.push(JSON.parse(init?.body ?? "{}"));
    return {
      ok: true,
      status: 201,
      json: async () => ({ id: "1" }),
      text: async () => "",
    };
  };
  const route = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce(
      (acc, part, i) => acc + part + (typeof values[i] === "string" ? values[i] : ""),
      "",
    );
  return {
    default: { asApp: () => ({ requestJira }), asUser: () => ({ requestJira }) },
    route,
    webTrigger: { getUrl: async () => "https://example.atlassian.net/hook" },
  };
});

import { addComment } from "../src/jira/comment.ts";

describe("addComment", () => {
  test("marks the comment internal so the supplier is not emailed", async () => {
    sent.bodies.length = 0;
    const adf = { type: "doc", version: 1, content: [] };

    await addComment("PRC-1", adf);

    expect(sent.bodies[0]).toEqual({
      body: adf,
      properties: [{ key: "sd.public.comment", value: { internal: true } }],
    });
  });
});
