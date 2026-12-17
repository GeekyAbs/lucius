import { evidenceHolds } from "@lucius/domain";

// Spike: dynamic web trigger for provider webhooks (Retell). Real handling lands with the calls feature.
export async function onCallback(): Promise<{
  statusCode: number;
  headers: Record<string, string[]>;
  body: string;
}> {
  return {
    statusCode: 200,
    headers: { "Content-Type": ["application/json"] },
    body: JSON.stringify({ ok: true, domainBundled: evidenceHolds("ok", "ok") }),
  };
}
