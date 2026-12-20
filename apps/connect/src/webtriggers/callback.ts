import type { WebTriggerRequest, WebTriggerResponse } from "@forge/api";
import { queueCallResult } from "../calls/result.ts";
import { verifyWebhook } from "../providers/retell.ts";

const reply = (statusCode: number, body = ""): WebTriggerResponse => ({
  statusCode,
  headers: { "Content-Type": ["application/json"] },
  body,
});

/**
 * Retell call events. The payload is untrusted until the HMAC signature checks out. Retell
 * waits ten seconds, so the reading happens in the queue's consumer.
 */
export async function onCallback(request: WebTriggerRequest): Promise<WebTriggerResponse> {
  if (request.method !== "POST") return reply(405);

  const signature =
    request.headers["x-retell-signature"]?.[0] ?? request.headers["X-Retell-Signature"]?.[0];
  if (!verifyWebhook(request.body, signature)) {
    return reply(401, JSON.stringify({ error: "invalid signature" }));
  }

  try {
    await queueCallResult(request.body);
  } catch (err) {
    console.error(
      JSON.stringify({
        webhook: "retell",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return reply(500, JSON.stringify({ error: "could not process event" }));
  }
  return reply(200);
}
