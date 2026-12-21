import { createHmac, timingSafeEqual } from "node:crypto";

const API = "https://api.retellai.com";
const REPLAY_MS = 5 * 60 * 1000;

export interface CallInput {
  toNumber: string;
  /** This install's web trigger, so Retell posts call events back to us. */
  webhookUrl: string;
  /** Also the Retell idempotency key: the same request never places two calls. */
  requestId: string;
  metadata: Record<string, unknown>;
  /** The opening line comes from code, not from whoever edited the dashboard. */
  opening: string;
  variables: Record<string, string>;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** Names of the provider variables nobody has set yet. Never the values. */
export const missingRetellVariables = (): string[] =>
  ["RETELL_API_KEY", "RETELL_AGENT_ID", "RETELL_FROM_NUMBER"].filter((name) => !process.env[name]);

/** Every variable the agent's prompt uses. Retell reads a missing one out as `{{name}}`. */
const NO_VARIABLES = {
  call_kind: "",
  po_number: "",
  supplier_name: "",
  contact_name: "",
  buyer_name: "the procurement team",
  reason: "",
  line_details: "",
  tracking_number: "",
  tracking_status: "",
  last_event: "",
  last_location: "",
  last_updated: "",
};

function isTimeout(err: unknown): boolean {
  return err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
}

/** The part of a call that is the same on the phone and in the demo's browser call. */
export function callSettings(input: Omit<CallInput, "toNumber" | "requestId">) {
  return {
    metadata: input.metadata,
    retell_llm_dynamic_variables: { ...NO_VARIABLES, ...input.variables },
    agent_override: {
      agent: {
        webhook_url: input.webhookUrl,
        // Only call_analyzed is handled; the other events just cost invocations.
        webhook_events: ["call_analyzed"],
        // Retell's own limits are an hour of talk and ten minutes of silence, all billed.
        max_call_duration_ms: 5 * 60_000,
        end_call_after_silence_ms: 30_000,
        // Nobody agreed to be recorded. The webhook still brings the transcript, which goes on the PO.
        data_storage_setting: "basic_attributes_only",
      },
      retell_llm: { begin_message: input.opening },
    },
  };
}

/** Places one outbound call and returns its id. */
export async function createPhoneCall(input: CallInput): Promise<{ callId: string }> {
  const body = JSON.stringify({
    ...callSettings(input),
    from_number: required("RETELL_FROM_NUMBER"),
    to_number: input.toNumber,
    override_agent_id: required("RETELL_AGENT_ID"),
    idempotency_key: input.requestId,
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
