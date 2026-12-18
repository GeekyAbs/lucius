import type { CommentResult, JiraIssue, SearchResult } from "./jira.ts";
import {
  addComment,
  deleteIssueProperty,
  getIssue,
  getIssueProperty,
  searchIssues,
  setIssueProperty,
} from "./jira.ts";

/**
 * Everything the agent actions are allowed to do to the outside world.
 *
 * Actions take this as an argument instead of importing Forge directly, so the
 * whole action surface can be tested against a fake Jira with no Forge runtime.
 */
export interface ExpediterDeps {
  searchIssues(jql: string, maxResults?: number): Promise<SearchResult>;
  getIssue(key: string): Promise<JiraIssue>;
  addComment(key: string, body: string, isPublic?: boolean): Promise<CommentResult>;
  getIssueProperty(key: string, propertyKey: string): Promise<unknown>;
  setIssueProperty(key: string, propertyKey: string, value: unknown): Promise<void>;
  deleteIssueProperty(key: string, propertyKey: string): Promise<void>;
  now(): Date;
}

export function createForgeDeps(): ExpediterDeps {
  return {
    searchIssues: (jql, maxResults) => searchIssues(jql, undefined, maxResults),
    getIssue: (key) => getIssue(key),
    addComment: (key, body, isPublic) => addComment(key, body, isPublic),
    getIssueProperty: (key, propertyKey) => getIssueProperty(key, propertyKey),
    setIssueProperty: (key, propertyKey, value) => setIssueProperty(key, propertyKey, value),
    deleteIssueProperty: (key, propertyKey) => deleteIssueProperty(key, propertyKey),
    now: () => new Date(),
  };
}
