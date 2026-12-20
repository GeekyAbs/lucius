import { router } from "@forge/bridge";
import type { ReactNode } from "react";
import type { LineStatus, Part } from "@lucius/domain";
import { STATUS, gap } from "./words.ts";

/** A Jira link that moves the host page, not the iframe. */
export const IssueLink = ({ issueKey, children }: { issueKey: string; children?: ReactNode }) => (
  <a
    href={`/browse/${issueKey}`}
    onClick={(event) => {
      event.preventDefault();
      void router.navigate(`/browse/${issueKey}`);
    }}
  >
    {children ?? issueKey}
  </a>
);

const TONE: Record<LineStatus, string> = {
  pending: "neutral",
  confirmed: "success",
  partial: "warning",
  delayed: "danger",
  disputed: "danger",
  received: "success",
};

export const Status = ({ status }: { status: LineStatus }) => (
  <span className={`lozenge ${TONE[status]}`}>{STATUS[status]}</span>
);

export const Gap = ({ part }: { part: Part }) => (
  <span className={`gap ${part.risk.level}`}>{gap(part.risk)}</span>
);

export function Button({
  children,
  onClick,
  busy,
  primary,
  danger,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  busy?: boolean;
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  const kind = primary ? "primary" : danger ? "danger" : "default";
  return (
    <button
      type="button"
      className={`button ${kind}`}
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy}
    >
      {busy ? "Working…" : children}
    </button>
  );
}

export const Outcome = ({ result }: { result: { ok: boolean; text: string } | null }) =>
  result && (
    <p className={`outcome ${result.ok ? "ok" : "bad"}`} role="status">
      {result.text}
    </p>
  );

export const Loading = ({ error }: { error: string | null }) =>
  error ? (
    <p className="outcome bad" role="alert">
      {error}
    </p>
  ) : (
    <div className="loading" role="status" aria-label="Loading">
      <span />
      <span />
      <span />
    </div>
  );
