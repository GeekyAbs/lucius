import { logFailure } from "../log.ts";
import { request, searchIssues } from "./client.ts";
import { issuesByKeysJql } from "./links.ts";

export interface Owner {
  accountId: string;
  name: string | null;
}

interface JiraUser {
  accountId?: string;
  displayName?: string;
}

const toOwner = (user: JiraUser | null | undefined): Owner | null =>
  user?.accountId ? { accountId: user.accountId, name: user.displayName ?? null } : null;

/** The buyer behind each PO: its assignee, or the project lead when nobody is assigned. */
export async function owners(poKeys: readonly string[]): Promise<Map<string, Owner>> {
  const found = new Map<string, Owner>();
  if (poKeys.length === 0) return found;
  const leads = new Map<string, Owner | null>();
  const { issues } = await searchIssues(issuesByKeysJql(poKeys), poKeys.length, { asApp: true });
  for (const { key, fields } of issues) {
    let owner = toOwner(fields.assignee);
    if (!owner) {
      const project = key.split("-")[0] ?? "";
      if (!leads.has(project)) {
        const details = await request<{ lead?: JiraUser }>(
          `/rest/api/3/project/${encodeURIComponent(project)}`,
          { asApp: true },
        ).catch((error: unknown) => logFailure("owners.lead_failed", project, error));
        leads.set(project, toOwner(details?.lead));
      }
      owner = leads.get(project) ?? null;
    }
    if (owner) found.set(key, owner);
  }
  return found;
}
