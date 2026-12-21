import { IssueKey } from "@lucius/domain";
import { searchIssues } from "../jira/client.ts";
import { unreceivedLinesJql } from "../jira/links.ts";
import { owners } from "../jira/owners.ts";
import { loadPo } from "../jira/po.ts";
import { forgePlanDeps } from "../plan/deps.ts";
import { refreshLines } from "../plan/refresh.ts";
import { forgeChaseDeps } from "./deps.ts";
import type { SurveyDeps } from "./survey.ts";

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
