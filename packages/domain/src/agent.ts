/**
 * Contracts shared by the Expediter agent, its MCP tools and the core app.
 *
 * The agent only orchestrates: every number and every risk decision here comes
 * from plain functions, so the same answer is produced in Rovo chat, in an MCP
 * client and in a unit test.
 */

export type RiskSeverity = "critical" | "high" | "medium" | "low";

export interface SupplierRef {
  name: string;
  location?: string;
}

/** A PO line that holds up a build task, with both the promise and the forecast. */
export interface BlockingLine {
  poKey: string;
  lineKey: string;
  part: string;
  supplier: SupplierRef;
  /** What the supplier committed to, ISO date. */
  promisedDate: string;
  /** What history says will actually happen, ISO date. */
  predictedDate: string;
}

export interface AtRiskBuild {
  key: string;
  summary: string;
  /** The build task, test slot or milestone date that is now in doubt, ISO date. */
  dueDate: string;
  /** Days between the due date and the latest predicted date behind it. */
  daysLate: number;
  blockedBy: BlockingLine[];
}

export type SlipHopKind = "line" | "build-task" | "test-slot" | "milestone" | "release";

/** One hop of a slip chain: the line, then everything it blocks, up to the release. */
export interface SlipHop {
  key: string;
  kind: SlipHopKind;
  daysLost: number;
}

export interface SlipExplanation {
  poKey: string;
  lineKey: string;
  promisedDate: string;
  predictedDate: string;
  daysLost: number;
  chain: SlipHop[];
  /** Exact sentence from the supplier reply that moved the date, when there is one. */
  evidence?: string;
}

export interface SupplierDeliveryStats {
  onTime: number;
  late: number;
  averageDaysLate: number;
}

export interface SupplierProfile {
  name: string;
  location?: string;
  parts: string[];
  history: SupplierDeliveryStats;
  openLines: number;
}

export type ReviewDecision = "confirm" | "correct" | "chase-again";

export interface ReviewCardDecision {
  lineKey: string;
  decision: ReviewDecision;
  note?: string;
}

/**
 * Severity from how far a date has slipped. Buffer is the slack the plan has
 * before the build itself is late, so a slip inside it is only a warning.
 */
export function classifyRisk(daysLate: number, bufferDays = 0): RiskSeverity {
  const overrun = daysLate - Math.max(bufferDays, 0);
  if (overrun <= 0) return "low";
  if (overrun <= 2) return "medium";
  if (overrun <= 7) return "high";
  return "critical";
}

/** Most urgent first: most days late, then key, so the order is stable. */
export function rankAtRisk(builds: readonly AtRiskBuild[]): AtRiskBuild[] {
  return [...builds].sort((a, b) => {
    if (b.daysLate !== a.daysLate) return b.daysLate - a.daysLate;
    return a.key.localeCompare(b.key);
  });
}

/** Days lost along a chain. Hops repeat the same delay, so this is not a sum. */
export function totalDaysLost(chain: readonly SlipHop[]): number {
  return chain.reduce((max, hop) => Math.max(max, hop.daysLost), 0);
}

/** The hop that costs the most, first one wins on a tie. */
export function worstHop(chain: readonly SlipHop[]): SlipHop | null {
  let worst: SlipHop | null = null;
  for (const hop of chain) {
    if (!worst || hop.daysLost > worst.daysLost) worst = hop;
  }
  return worst;
}

/** Jira issue keys look like K2-12 or PRC-104. */
export function isJiraKey(value: string): boolean {
  return /^[A-Z][A-Z0-9_]*-\d+$/.test(value);
}

/** Jira project keys look like K2 or PRC, without an issue number. */
export function isJiraProjectKey(value: string): boolean {
  return /^[A-Z][A-Z0-9_]*$/.test(value);
}
