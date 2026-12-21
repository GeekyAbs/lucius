import { loadPo, type LoadedPo } from "../jira/po.ts";
import {
  addComment,
  blockedBuildKeys,
  canAddComments,
  canEditIssue,
  getIssue,
  searchIssues,
  type CommentResult,
  type JiraIssue,
  type SearchResult,
} from "../jira/client.ts";
import { forgeChaseDeps, type ChaseDeps } from "../chase/deps.ts";
import type { SurveyDeps } from "../chase/survey.ts";
import { surveyDeps } from "../triggers/schedule.ts";
import type { AdfDoc } from "../jira/comment.ts";
import type { PlanDeps } from "../plan/apply.ts";
import { forgePlanDeps } from "../plan/deps.ts";
import { expediterStore, type ExpediterStore } from "./storage.ts";

/**
 * The outside world for the Expediter actions.
 *
 * Actions take this as an argument, so the whole surface is tested against an
 * in-memory Jira and store with no Forge runtime.
 */
export interface ExpediterDeps {
  loadPo(issueKey: string): Promise<Pick<LoadedPo, "po" | "lines"> | null>;
  getIssue(key: string): Promise<JiraIssue>;
  searchIssues(jql: string, maxResults?: number): Promise<SearchResult>;
  addComment(key: string, body: string | AdfDoc, isPublic?: boolean): Promise<CommentResult>;
  blockedBuildKeys(lineKey: string): Promise<string[]>;
  canAddComments(issueId: string): Promise<boolean>;
  canEditIssue(issueId: string): Promise<boolean>;
  store: ExpediterStore;
  /** Which orders are open and whose they are, read as the app. */
  survey: Pick<SurveyDeps, "openPoKeys" | "owners">;
  /** Applies a confirmed card as the app, after the user's edit permission is checked. */
  plan: PlanDeps;
  chase: ChaseDeps;
  now(): Date;
}

/** The production wiring: core's reader, Jira REST, Forge storage and the clock. */
export const forgeDeps: ExpediterDeps = {
  // loadPo reads as the app, so first make sure the user can see the issue; a hidden one is no PO.
  loadPo: async (issueKey) => {
    try {
      await getIssue(issueKey, ["summary"]);
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (status === 403 || status === 404) return null;
      throw error;
    }
    return loadPo(issueKey);
  },
  getIssue,
  searchIssues,
  addComment,
  blockedBuildKeys,
  canAddComments,
  canEditIssue,
  store: expediterStore,
  survey: surveyDeps,
  plan: forgePlanDeps,
  chase: forgeChaseDeps,
  now: () => new Date(),
};
