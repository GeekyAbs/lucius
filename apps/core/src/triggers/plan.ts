import { IsoDate, IssueKey } from "@lucius/domain";
import { planMoved, type PlanMove } from "../chase/reverse.ts";
import { forgePlanDeps } from "../plan/deps.ts";
import { surveyDeps } from "../chase/survey-deps.ts";

/** https://developer.atlassian.com/platform/forge/events-reference/jira/#issue-updated */
export interface IssueUpdatedEvent {
  issue: { key: string };
  selfGenerated?: boolean;
  changelog?: {
    id?: string;
    items?: { fieldId?: string; from?: string | null; to?: string | null }[];
  };
}

/** The due-date change in an event, unless Lucius made it or the date was cleared. */
export function planMove(event: IssueUpdatedEvent): PlanMove | null {
  const change = event.changelog?.items?.find(({ fieldId }) => fieldId === "duedate");
  const key = IssueKey.safeParse(event.issue.key).data;
  const to = IsoDate.safeParse(change?.to?.slice(0, 10)).data;
  if (event.selfGenerated || !key || !to) return null;
  const from = IsoDate.safeParse(change?.from?.slice(0, 10)).data ?? null;
  return { key, from, to, changelogId: event.changelog?.id ?? `${key}:${from}:${to}` };
}

export async function onPlanChange(event: IssueUpdatedEvent): Promise<void> {
  const move = planMove(event);
  const fetchIssues = (keys: string[]) => forgePlanDeps.fetchIssues(keys);
  if (move) await planMoved({ ...surveyDeps, fetchIssues }, move);
}
