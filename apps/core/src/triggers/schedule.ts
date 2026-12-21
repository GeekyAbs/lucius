import { storageKey } from "@lucius/domain";
import { digest, type DigestDeps } from "../chase/digest.ts";
import { claim, release } from "../chase/store.ts";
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
}

/** Daily, so a week starts within a day and a page that failed is tried again the next. */
export async function onScorecard(_request?: unknown, context?: TriggerContext): Promise<void> {
  const run = storageKey.scorecardRun();
  if (!inJira(context) || !(await claim(run))) return;
  try {
    const result = await publishWeekly(weeklyScorecardDeps);
    console.log(JSON.stringify({ event: "scorecard.weekly", result }));
  } finally {
    await release(run);
  }
}

export async function onDigest(_request?: unknown, context?: TriggerContext): Promise<void> {
  if (!inJira(context)) return;
  const { emailed, failed } = await digest(digestDeps);
  console.log(JSON.stringify({ event: "digest.done", emailed: emailed.length, failed }));
}
