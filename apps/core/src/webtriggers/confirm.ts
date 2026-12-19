import type { WebTriggerRequest } from "@forge/api";
import { answerLink, type ConfirmPage } from "../chase/confirm.ts";
import { forgeChaseDeps } from "../chase/deps.ts";
import { loadPo } from "../jira/po.ts";
import { forgePlanDeps } from "../plan/deps.ts";

export async function onConfirm(
  request: Pick<WebTriggerRequest, "method"> & Partial<WebTriggerRequest>,
): Promise<{ outputKey: ConfirmPage }> {
  const outputKey: ConfirmPage = await answerLink(
    { chase: forgeChaseDeps, plan: forgePlanDeps, loadPo },
    {
      method: request.method,
      token: request.queryParameters?.["t"]?.[0] ?? "",
      body: request.body ?? "",
    },
  ).catch((error: unknown) => {
    console.error(JSON.stringify({ event: "confirm.failed", message: String(error) }));
    return "failed" as const;
  });
  return { outputKey };
}
