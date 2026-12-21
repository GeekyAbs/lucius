import { digest, type DigestDeps } from "../chase/digest.ts";
import { surveyDeps } from "../chase/survey-deps.ts";
import { watch } from "../chase/watch.ts";
import { forgeConnectDeps } from "../connect/deps.ts";
import { syncQuietly } from "../graph/deps.ts";
import { weeklyScorecardDeps } from "../scorecard/deps.ts";
import { publishWeekly } from "../scorecard/publish.ts";
import { request } from "../jira/client.ts";

const digestDeps: DigestDeps = {
  ...surveyDeps,
  // https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-notify-post
  notify: (issueKey, accountId, { subject, text, html }) =>
    request(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/notify`, {
      method: "POST",
      body: { subject, textBody: text, htmlBody: html, to: { users: [{ accountId }] } },
      asApp: true,
    }),
};

interface TriggerContext {
  installContext?: string;
}

// The app is also installed in Confluence for the supplier scorecard, and Forge runs schedules
// once per install. That install has its own empty storage, so only the Jira one may act.
const inJira = (context?: TriggerContext) =>
  context?.installContext?.startsWith("ari:cloud:jira::") ?? false;

export async function onWatch(_request?: unknown, context?: TriggerContext): Promise<void> {
  if (!inJira(context)) return;
  console.log(
    JSON.stringify({
      event: "watch.done",
      ...(await watch({ ...surveyDeps, connect: forgeConnectDeps })),
    }),
  );
  await syncQuietly();
  console.log(
    JSON.stringify({ event: "scorecard.weekly", result: await publishWeekly(weeklyScorecardDeps) }),
  );
}

export async function onDigest(_request?: unknown, context?: TriggerContext): Promise<void> {
  if (!inJira(context)) return;
  const { emailed, failed } = await digest(digestDeps);
  console.log(JSON.stringify({ event: "digest.done", emailed: emailed.length, failed }));
}
