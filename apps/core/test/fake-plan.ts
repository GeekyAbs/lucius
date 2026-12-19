import type { HistoryEvent, IsoDate, LineSnapshot, ReviewCard } from "@lucius/domain";
import type { JiraIssue } from "../src/jira/client.ts";
import type { AdfDoc } from "../src/jira/comment.ts";
import type { PlanDeps } from "../src/plan/apply.ts";

/** An in-memory Jira for the plan step: issues by key, and a log of every write. */
export function fakePlan(
  issues: JiraIssue[],
  now = "2026-12-19T10:00:00.000Z",
  past: readonly HistoryEvent[] = [],
) {
  const byKey = new Map(issues.map((issue) => [issue.key, issue]));
  const writes = {
    lines: [] as LineSnapshot[],
    due: new Map<string, IsoDate>(),
    comments: [] as { key: string; body: AdfDoc; internal?: boolean }[],
    cards: [] as ReviewCard[],
    history: past,
    pushOuts: new Map<string, { until: IsoDate; offered: boolean }>(),
  };
  const deps: PlanDeps = {
    fetchIssues: async (keys) => keys.flatMap((key) => byKey.get(key) ?? []),
    saveLine: async (line) => {
      writes.lines.push(line);
    },
    setDue: async (key, due) => {
      if (!byKey.has(key)) throw new Error(`Jira 404 on ${key}`);
      writes.due.set(key, due);
    },
    comment: async (key, body, internal) => {
      writes.comments.push({ key, body, ...(internal === undefined ? {} : { internal }) });
    },
    saveCard: async (card) => {
      writes.cards.push(card);
    },
    pushOut: async (_poKey, lineKey) => writes.pushOuts.get(lineKey) ?? null,
    getHistory: async () => [...writes.history],
    updateHistory: async (_supplier, change) => {
      writes.history = change([...writes.history]);
    },
    supplierName: async () => "Jadecrest",
    now: () => new Date(now),
  };
  return { deps, writes };
}

/** The text of an ADF doc, mentions as @id. */
export const adfText = (doc: AdfDoc) =>
  doc.content
    .map((p) => p.content.map((n) => (n.type === "text" ? n.text : `@${n.attrs.id}`)).join(""))
    .join("\n");
