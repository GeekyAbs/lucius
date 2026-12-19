import { z } from "zod";

const API = "https://api.exa.ai";

const ExaResult = z.object({
  title: z.string().nullish(),
  url: z.string(),
  text: z.string().nullish(),
  highlights: z.array(z.string()).nullish(),
});
export type ExaResult = z.infer<typeof ExaResult>;

const ExaResponse = z.object({ results: z.array(ExaResult).default([]) });

/** Web search that reads like a question, localized to the supplier's country when known. */
export async function searchExa(
  query: string,
  country?: string,
  since?: string,
): Promise<ExaResult[]> {
  const key = process.env.EXA_API_KEY;
  if (!key) throw new Error("EXA_API_KEY is not set");

  const res = await fetch(`${API}/search`, {
    method: "POST",
    headers: { "x-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      query,
      type: "auto",
      numResults: 5,
      contents: { highlights: true },
      ...(country ? { userLocation: country } : {}),
      ...(since ? { startPublishedDate: since } : {}),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`exa search: ${res.status} ${await res.text()}`);
  return ExaResponse.parse(await res.json()).results;
}
