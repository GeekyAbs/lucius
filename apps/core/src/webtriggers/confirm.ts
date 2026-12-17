import { evidenceHolds } from "@lucius/domain";

interface WebTriggerRequest {
  queryParameters?: Record<string, string[]>;
}

// Spike: static web trigger answers from manifest outputs; the shared domain package is bundled in.
export async function onConfirm(
  request: WebTriggerRequest,
): Promise<{ outputKey: "recorded" | "rejected" }> {
  const token = request.queryParameters?.["t"]?.[0] ?? "";
  console.log(JSON.stringify({ token, domainBundled: evidenceHolds("ok", "ok") }));
  return { outputKey: token ? "recorded" : "rejected" };
}
