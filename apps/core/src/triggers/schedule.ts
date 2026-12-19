import { IssueKey } from "@lucius/domain";
import { forgeChaseDeps } from "../chase/deps.ts";
import { digest, type DigestDeps } from "../chase/digest.ts";
import { watch } from "../chase/watch.ts";
import { request, searchIssues } from "../jira/client.ts";
import { unreceivedLinesJql } from "../jira/links.ts";
import { owners } from "../jira/owners.ts";
import { loadPo } from "../jira/po.ts";

const MAX_LINES = 1000;

const deps: DigestDeps = {
  chase: forgeChaseDeps,
  loadPo,
  owners,
  async openPoKeys() {
    const found = await searchIssues(unreceivedLinesJql(), MAX_LINES, { asApp: true });
    if (found.truncated) console.warn(JSON.stringify({ event: "survey.truncated", MAX_LINES }));
    const keys = found.issues.flatMap(
      ({ fields }) => IssueKey.safeParse(fields.parent?.key).data ?? [],
    );
    return [...new Set(keys)];
  },
  // https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-notify-post
  notify: (issueKey, accountId, { subject, text, html }) =>
    request(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/notify`, {
      method: "POST",
      body: { subject, textBody: text, htmlBody: html, to: { users: [{ accountId }] } },
      asApp: true,
    }),
};

export async function onWatch(): Promise<void> {
  console.log(JSON.stringify({ event: "watch.done", ...(await watch(deps)) }));
}

export async function onDigest(): Promise<void> {
  const { emailed, failed } = await digest(deps);
  console.log(JSON.stringify({ event: "digest.done", emailed: emailed.length, failed }));
}
