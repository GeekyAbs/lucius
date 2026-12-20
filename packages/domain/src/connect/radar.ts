import { z } from "zod";
import { toolSchema } from "../reader/change.ts";
import { evidenceHolds } from "../reader/evidence.ts";

/** One news result, as the model and the quote check both see it. */
export interface Article {
  url: string;
  text: string;
}

/** What the radar model returns. `article` is the 1-based number of the article it read. */
export const RadarOutput = z.object({
  alerts: z.array(
    z.object({
      article: z.int(),
      event: z.string().min(1),
      place: z.string().min(1),
      quote: z.string().min(1),
    }),
  ),
});
export type RadarOutput = z.infer<typeof RadarOutput>;

export const radarJsonSchema = toolSchema(RadarOutput);

export interface RadarAlert {
  event: string;
  place: string;
  quote: string;
  url: string;
}

/** Keeps alerts whose quote is in the article they name, one per article. No quote, no alert. */
export function checkRadar(output: RadarOutput, articles: readonly Article[]): RadarAlert[] {
  const byUrl = new Map<string, RadarAlert>();
  for (const { article, event, place, quote } of output.alerts) {
    const source = articles[article - 1];
    if (!source || !evidenceHolds(source.text, quote) || byUrl.has(source.url)) continue;
    byUrl.set(source.url, { event, place, quote, url: source.url });
  }
  return [...byUrl.values()];
}
