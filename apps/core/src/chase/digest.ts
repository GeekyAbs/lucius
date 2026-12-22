import {
  linesOf,
  storageKey,
  tooSoon,
  type IssueKey,
  type DueLine,
  type BuildAsk,
} from "@lucius/domain";
import { inBatches } from "../batch.ts";
import { logFailure } from "../log.ts";
import { verb } from "../plan/notes.ts";
import { surveyPo, type SurveyDeps, type SurveyedPo } from "./survey.ts";

export interface Email {
  subject: string;
  text: string;
  html: string;
}

export interface DigestDeps extends SurveyDeps {
  notify(issueKey: string, accountId: string, email: Email): Promise<void>;
}

const REASON: Record<DueLine["reason"], string> = {
  past_due: "past due",
  unconfirmed: "not confirmed",
  check_back: "asked us to check back",
  due_soon: "due soon",
  disputed: "came wrong or short",
};

const dueText = ({ line, reason }: DueLine) =>
  `line ${line.lineNo} ${line.partNumber}, ${line.promised ? `promised ${line.promised}` : "no date"}, ${REASON[reason]}`;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A PO with the requests its buyer still has to send or dismiss. */
type DigestPo = SurveyedPo & { asks: BuildAsk[] };

async function openAsks(deps: SurveyDeps, { poKey, lines }: SurveyedPo): Promise<BuildAsk[]> {
  const arrived = new Set(lines.flatMap(({ key, status }) => (status === "received" ? [key] : [])));
  const asks = await deps.chase.getAsks(poKey);
  return asks.filter(({ status, lineKey }) => status === "open" && !arrived.has(lineKey));
}

export interface DigestSection {
  title: string;
  rows: string[];
}

/** One buyer's day across their POs, without the empty sections. */
function digestSections(pos: readonly DigestPo[], now: Date): DigestSection[] {
  const name = ({ poKey, po, supplier }: DigestPo) =>
    `${poKey} (${[po.poNumber, supplier?.name].filter(Boolean).join(", ")})`;
  const sections: [string, string[]][] = [
    [
      "Review cards waiting for you",
      pos.flatMap((found) =>
        found.cards.map(
          ({ change, reasons, channel }) =>
            `${name(found)}: ${change.kind.replaceAll("_", " ")} on ${linesOf(change).join(" or ")}, ${reasons.join("; ")}. Supplier ${verb(channel)}: "${oneLine(change.evidence)}"`,
        ),
      ),
    ],
    [
      "The build moved: send these requests?",
      pos.flatMap((found) =>
        found.asks.map(
          ({ lineKey, playbook, askFor, because }) =>
            `${name(found)}: ${lineKey}, ${playbook === "expedite" ? `ship by ${askFor} instead` : `may ship as late as ${askFor}`}, because ${because.key} moved to ${because.to}`,
        ),
      ),
    ],
    [
      "Suppliers gone quiet",
      pos
        .filter(({ decision }) => decision.action === "give_up")
        .map((found) => `${name(found)}: ${found.state.unanswered} chases, no reply`),
    ],
    [
      "Waiting for you to chase",
      pos
        .filter(({ decision }) => decision.action !== "wait")
        .flatMap((found) =>
          found.decision.forBuyer.map((due) => `${name(found)}: ${dueText(due)}`),
        ),
    ],
    [
      "Chased in the last day",
      pos
        .filter(({ state }) => tooSoon(state, now))
        .map(
          (found) =>
            `${name(found)}: ${found.state.unanswered > 0 ? `chase ${found.state.unanswered}, no reply yet` : "answered"}`,
        ),
    ],
  ];
  return sections.flatMap(([title, rows]) => (rows.length > 0 ? [{ title, rows }] : []));
}

/** What waits for one buyer right now, as the daily email would say it. Changes nothing. */
export async function whatNeedsMe(
  deps: SurveyDeps,
  accountId: string,
  /** Those of the orders this person can open. The survey reads as the app, which sees more. */
  visible: (keys: IssueKey[]) => Promise<ReadonlySet<string>>,
): Promise<{ orders: number; sections: DigestSection[] }> {
  const open = await deps.openPoKeys();
  const owners = await deps.owners(open);
  const mine = open.filter((key) => owners.get(key)?.accountId === accountId);
  const seen = await visible(mine);
  const allowed = mine.filter((key) => seen.has(key));
  const found = await inBatches(allowed, async (poKey) => {
    try {
      const po = await surveyPo(deps, poKey);
      return po ? [{ ...po, asks: await openAsks(deps, po) }] : [];
    } catch (error) {
      logFailure("needs_me.po_failed", poKey, error);
      return [];
    }
  });
  const pos = found.flat();
  return { orders: pos.length, sections: digestSections(pos, deps.chase.now()) };
}

function compose(pos: readonly DigestPo[], now: Date): Email | null {
  const filled = digestSections(pos, now);
  if (filled.length === 0) return null;
  return {
    subject: `Lucius: suppliers on ${now.toISOString().slice(0, 10)}`,
    text: filled
      .map(({ title, rows }) => [title, ...rows.map((row) => `- ${row}`)].join("\n"))
      .join("\n\n"),
    html: filled
      .map(({ title, rows }) => {
        const items = rows.map((row) => `<li>${escapeHtml(row)}</li>`).join("");
        return `<h3>${title}</h3><ul>${items}</ul>`;
      })
      .join(""),
  };
}

/** The daily run: one email per buyer, at most once a day. */
export async function digest(deps: DigestDeps): Promise<{ emailed: string[]; failed: string[] }> {
  const now = deps.chase.now();
  const result = { emailed: [] as string[], failed: [] as string[] };
  const surveyed: DigestPo[] = [];
  for (const poKey of await deps.openPoKeys()) {
    try {
      const found = await surveyPo(deps, poKey);
      if (found) surveyed.push({ ...found, asks: await openAsks(deps, found) });
    } catch (error) {
      result.failed.push(poKey);
      logFailure("digest.po_failed", poKey, error);
    }
  }

  const owners = await deps.owners(surveyed.map(({ poKey }) => poKey));
  const byBuyer = Map.groupBy(surveyed, ({ poKey }) => owners.get(poKey)?.accountId);
  for (const [accountId, pos] of byBuyer) {
    const email = compose(pos, now);
    const anchor = pos[0]?.poKey;
    if (!accountId || !anchor || !email) continue;
    const key = storageKey.digest(now.toISOString().slice(0, 10), accountId);
    let claimed = false;
    try {
      claimed = await deps.chase.claim(key);
      if (!claimed) continue;
      await deps.notify(anchor, accountId, email);
      result.emailed.push(accountId);
      await deps.chase.finish(key, 1);
    } catch (error) {
      if (claimed) await deps.chase.release(key);
      result.failed.push(accountId);
      logFailure("digest.email_failed", anchor, error);
    }
  }
  return result;
}
