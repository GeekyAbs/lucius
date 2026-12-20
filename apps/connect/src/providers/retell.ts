import { createHmac, timingSafeEqual } from "node:crypto";

const API = "https://api.retellai.com";
const REPLAY_MS = 5 * 60 * 1000;

export interface CallInput {
  toNumber: string;
  /** This install's web trigger, so Retell posts call events back to us. */
  webhookUrl: string;
  /** Also the Retell idempotency key: the same request never places two calls. */
  requestId: string;
  metadata: Record<string, string>;
  variables: Record<string, string>;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** Which provider variables the admin has configured. Never the values. */
export function retellConfig(): { apiKey: boolean; agentId: boolean; fromNumber: boolean } {
  return {
    apiKey: Boolean(process.env.RETELL_API_KEY),
    agentId: Boolean(process.env.RETELL_AGENT_ID),
    fromNumber: Boolean(process.env.RETELL_FROM_NUMBER),
  };
}

function isTimeout(err: unknown): boolean {
  return err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
}

/** Places one outbound call and returns its id. */
export async function createPhoneCall(input: CallInput): Promise<{ callId: string }> {
  const body = JSON.stringify({
    from_number: required("RETELL_FROM_NUMBER"),
    to_number: input.toNumber,
    override_agent_id: required("RETELL_AGENT_ID"),
    idempotency_key: input.requestId,
    metadata: input.metadata,
    retell_llm_dynamic_variables: input.variables,
    agent_override: {
      agent: {
        webhook_url: input.webhookUrl,
        // Only call_analyzed is handled; the other events just cost invocations.
        webhook_events: ["call_analyzed"],
      },
      retell_llm: {
        // The opening line comes from code, not from whoever edited the dashboard.
        begin_message: `Hi, this is Lucius, an AI assistant calling for {{buyer_name}} about purchase order {{po_number}}.`,
      },
    },
    honor_internal_dnc: true,
  });
  const send = () =>
    fetch(`${API}/v2/create-phone-call`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${required("RETELL_API_KEY")}`,
        "Content-Type": "application/json",
      },
      body,
      signal: AbortSignal.timeout(15_000),
    });

  let res: Response;
  try {
    res = await send();
  } catch (err) {
    // The call may exist even though we aborted; the idempotency key makes one retry safe.
    if (!isTimeout(err)) throw err;
    res = await send();
  }
  if (!res.ok) throw new Error(`retell create call: ${res.status} ${await res.text()}`);
  const created = (await res.json()) as { call_id?: string };
  if (!created.call_id) throw new Error("retell create call: no call_id");
  return { callId: created.call_id };
}

/**
 * Checks `x-retell-signature` (`v=<ms>,d=<hex>`): HMAC-SHA256 of the raw body
 * followed by the timestamp, keyed with the API key, and no older than five minutes.
 */
export function verifyWebhook(
  rawBody: string,
  signature: string | undefined,
  now: number = Date.now(),
): boolean {
  const apiKey = process.env.RETELL_API_KEY;
  if (!apiKey || !signature) return false;

  const match = /^v=(\d+),d=([0-9a-f]+)$/i.exec(signature);
  const timestamp = match?.[1];
  const digest = match?.[2];
  if (!timestamp || !digest) return false;
  if (Math.abs(now - Number(timestamp)) > REPLAY_MS) return false;

  const expected = createHmac("sha256", apiKey)
    .update(rawBody + timestamp)
    .digest();
  const given = Buffer.from(digest, "hex");
  return expected.length === given.length && timingSafeEqual(expected, given);
}
