import { IssueKey } from "@lucius/domain";
import { forgeChaseDeps } from "../chase/deps.ts";
import { digest, type DigestDeps } from "../chase/digest.ts";
import type { SurveyDeps } from "../chase/survey.ts";
import { watch } from "../chase/watch.ts";
import { forgeConnectDeps } from "../connect/deps.ts";
import { syncQuietly } from "../graph/deps.ts";
import { request, searchIssues } from "../jira/client.ts";
import { unreceivedLinesJql } from "../jira/links.ts";
import { owners } from "../jira/owners.ts";
import { loadPo } from "../jira/po.ts";
import { forgePlanDeps } from "../plan/deps.ts";
import { refreshLines } from "../plan/refresh.ts";

const MAX_LINES = 1000;

export const surveyDeps: SurveyDeps = {
  chase: forgeChaseDeps,
  async loadPo(poKey) {
    const loaded = await loadPo(poKey);
    return loaded && { po: loaded.po, lines: await refreshLines(forgePlanDeps, loaded) };
  },
  owners,
  async openPoKeys() {
    const found = await searchIssues(unreceivedLinesJql(), MAX_LINES, { asApp: true });
    if (found.truncated) console.warn(JSON.stringify({ event: "survey.truncated", MAX_LINES }));
    const keys = found.issues.flatMap(
      ({ fields }) => IssueKey.safeParse(fields.parent?.key).data ?? [],
    );
    return [...new Set(keys)];
  },
};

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

export async function onDigest(_request?: unknown, context?: TriggerContext): Promise<void> {
  if (!inJira(context)) return;
  const { emailed, failed } = await digest(digestDeps);
  console.log(JSON.stringify({ event: "digest.done", emailed: emailed.length, failed }));
}
