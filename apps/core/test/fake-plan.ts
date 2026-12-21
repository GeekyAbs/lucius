import {
  IsoDate,
  type HistoryEvent,
  type ItemDelay,
  type LineSnapshot,
  type ReviewCard,
} from "@lucius/domain";
import { kestrelWorld } from "@lucius/domain/fixtures";
import type { JiraIssue } from "../src/jira/client.ts";
import type { AdfDoc } from "../src/jira/comment.ts";
import type { PlanDeps } from "../src/plan/apply.ts";

const JADECREST = {
  ...kestrelWorld(IsoDate.parse("2026-12-19")).suppliers[0]!,
  name: "Jadecrest",
  planOn: "promised" as const,
};

/** An in-memory Jira for the plan step: issues by key, and a log of every write. */
export function fakePlan(
  issues: JiraIssue[],
  now = "2026-12-19T10:00:00.000Z",
  past: readonly HistoryEvent[] = [],
) {
  const byKey = new Map(issues.map((issue) => [issue.key, issue]));
  const delays = new Map<string, ItemDelay>();
  const writes = {
    lines: [] as LineSnapshot[],
    due: new Map<string, IsoDate>(),
    releases: new Map<string, IsoDate>(),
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
      const issue = byKey.get(key);
      if (!issue) throw new Error(`Jira 404 on ${key}`);
      byKey.set(key, { ...issue, fields: { ...issue.fields, duedate: due } });
      writes.due.set(key, due);
    },
    setReleaseDate: async (id, date) => {
      writes.releases.set(id, date);
    },
    comment: async (key, body, internal) => {
      writes.comments.push({ key, body, ...(internal === undefined ? {} : { internal }) });
    },
    saveCard: async (card) => {
      writes.cards.push(card);
    },
    getDelay: async (key) => delays.get(key) ?? null,
    saveDelay: async (key, delay) => {
      delays.set(key, delay);
    },
    pushOut: async (_poKey, lineKey) => writes.pushOuts.get(lineKey) ?? null,
    getHistory: async () => [...writes.history],
    updateHistory: async (_supplier, change) => {
      writes.history = change([...writes.history]);
    },
    getSupplier: async () => JADECREST,
    now: () => new Date(now),
  };
  return { deps, writes };
}

/** The text of an ADF doc, mentions as @id. */
export const adfText = (doc: AdfDoc) =>
  doc.content
    .map((p) => p.content.map((n) => (n.type === "text" ? n.text : `@${n.attrs.id}`)).join(""))
    .join("\n");
