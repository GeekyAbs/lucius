import { useState } from "react";
import type { IsoDate, Part, ResolverOutput, SupplierRow, WorkItem } from "@lucius/domain";
import { useLoad } from "./api.ts";
import { Gap, IssueLink, Loading } from "./bits.tsx";
import { Decisions } from "./decisions.tsx";
import { Legend, Ruler, Track } from "./track.tsx";
import { day, plural, scaleFor, todayIso } from "./words.ts";

interface Group {
  milestone: WorkItem | null;
  parts: Part[];
}

/** Parts by the milestone they end at, soonest first; the rest after. */
function byMilestone(parts: readonly Part[]): Group[] {
  const groups = new Map<string, Group>();
  for (const part of parts) {
    const milestone = part.chain.findLast(({ kind }) => kind === "milestone") ?? null;
    const key = milestone?.key ?? "";
    const group = groups.get(key) ?? { milestone, parts: [] };
    group.parts.push(part);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) =>
    (a.milestone?.due ?? "9999").localeCompare(b.milestone?.due ?? "9999"),
  );
}

function groupTitle({ milestone, parts }: Group): string {
  const late = parts.filter(({ risk }) => risk.level === "late").length;
  const undated = parts.filter(({ risk }) => risk.expected === null).length;
  const count =
    late > 0
      ? `${late} of ${parts.length} parts late`
      : undated > 0
        ? `none late, ${undated} without a ship date`
        : `all ${parts.length} parts in time`;
  if (!milestone) return `Not tied to a milestone: ${count}`;
  return `${milestone.summary}${milestone.due ? `, ${day(milestone.due)}` : ""}: ${count}`;
}

function Parts({ groups }: { groups: Group[] }) {
  return (
    <>
      <Legend />
      {groups.map((group) => (
        <GroupTable key={group.milestone?.key ?? "none"} group={group} />
      ))}
    </>
  );
}

// Each group gets its own axis: one shared across months squeezes a near build into a sliver.
function GroupTable({ group }: { group: Group }) {
  const scale = scaleFor(group.parts, todayIso(), [group.milestone?.due ?? null]);
  return (
    <section key={group.milestone?.key ?? "none"} className="group">
      <h3>
        {group.milestone ? (
          <IssueLink issueKey={group.milestone.key}>{groupTitle(group)}</IssueLink>
        ) : (
          groupTitle(group)
        )}
      </h3>
      <table className="board">
        <thead>
          <tr>
            <th scope="col">Part</th>
            <th scope="col">Supplier</th>
            <th scope="col" className="track-col">
              <Ruler scale={scale} />
            </th>
            <th scope="col">Margin</th>
          </tr>
        </thead>
        <tbody>
          {group.parts.map((part) => (
            <tr key={part.line.key}>
              <td>
                <IssueLink issueKey={part.poKey}>
                  <strong className="part">{part.line.partNumber}</strong>
                </IssueLink>
                <span className="subtle block">{part.line.description}</span>
              </td>
              <td>
                {part.supplier}
                <span className="subtle block">{part.poNumber}</span>
              </td>
              <td className="track-col">
                <Track
                  part={part}
                  scale={scale}
                  marker={group.milestone?.due as IsoDate | null}
                  measured={false}
                />
              </td>
              <td>
                <Gap part={part} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const WHO = { lead: "Lucius", assist: "A buyer, from the digest", off: "Nobody" };

function Suppliers({ rows }: { rows: SupplierRow[] }) {
  return (
    <table className="board">
      <thead>
        <tr>
          <th scope="col">Supplier</th>
          <th scope="col">Open lines</th>
          <th scope="col">Usually delivers</th>
          <th scope="col">Answers within</th>
          <th scope="col">Chased by</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <td>
              {row.name}
              <span className="subtle block">{row.country}</span>
            </td>
            <td>
              {row.openLines}
              {row.lateLines > 0 && <span className="gap late block">{row.lateLines} late</span>}
            </td>
            <td>
              {row.drift
                ? row.drift.days === 0
                  ? "On the promised day"
                  : `${plural(Math.abs(row.drift.days), "day")} ${row.drift.days > 0 ? "after" : "before"} the promise`
                : "Too few deliveries to tell"}
              {row.drift && (
                <span className="subtle block">from {row.drift.samples} deliveries</span>
              )}
            </td>
            <td>{Math.round(row.typicalReplyHours)} hours</td>
            <td>{WHO[row.autonomy]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Tab = "parts" | "decide" | "suppliers";

export function Board({ projectKey }: { projectKey: string | null }) {
  const { data, error, reload } = useLoad("getBoard", { projectKey: projectKey as never });
  const [tab, setTab] = useState<Tab>("parts");
  if (!data) return <Loading error={error} />;
  const board: ResolverOutput<"getBoard"> = data;
  const groups = byMilestone(board.parts);
  const pending = board.cards.length + board.asks.length;
  const next = groups.find(({ milestone }) => milestone?.due && milestone.due >= todayIso());
  const lateNext = next?.parts.filter(({ risk }) => risk.level === "late").length ?? 0;
  const tabs: [Tab, string][] = [
    ["parts", `Parts (${board.parts.length})`],
    ["decide", `Your decisions (${pending})`],
    ["suppliers", `Suppliers (${board.suppliers.length})`],
  ];
  return (
    <main className="board-page">
      <p className="headline">
        {board.parts.length === 0
          ? "No open purchase order lines."
          : next?.milestone?.due
            ? `${next.milestone.summary} is ${Math.max(0, Math.round((Date.parse(next.milestone.due) - Date.parse(todayIso())) / 86_400_000))} days away. ${lateNext === 0 ? "Every part it waits on is due in time." : `${lateNext} of its ${next.parts.length} parts land late.`}`
            : `${board.parts.filter(({ risk }) => risk.level === "late").length} of ${board.parts.length} open lines land after the build needs them.`}
      </p>
      {board.parts.length === 0 && (
        <p className="subtle">
          Load the demo data from Jira settings, Apps, Lucius, or add orders to your procurement
          space.
        </p>
      )}
      <div role="tablist" className="tabs">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={tab === id}
            tabIndex={tab === id ? 0 : -1}
            className="tab"
            onClick={() => setTab(id)}
            onKeyDown={(event) => {
              const at = tabs.findIndex(([key]) => key === id);
              const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
              if (!step) return;
              const next = tabs[(at + step + tabs.length) % tabs.length]![0];
              setTab(next);
              (
                event.currentTarget.parentElement?.children[
                  tabs.findIndex(([key]) => key === next)
                ] as HTMLElement | undefined
              )?.focus();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {error && (
        <p className="outcome bad" role="alert">
          {error}
        </p>
      )}
      <div role="tabpanel">
        {tab === "parts" && <Parts groups={groups} />}
        {tab === "decide" &&
          (pending === 0 ? (
            <p className="subtle">
              Nothing waits for you. Lucius applies clear answers itself and asks here about the
              rest.
            </p>
          ) : (
            <Decisions
              cards={board.cards}
              asks={board.asks}
              parts={board.parts}
              canEdit={!error}
              onDone={reload}
              showOrder
            />
          ))}
        {tab === "suppliers" && <Suppliers rows={board.suppliers} />}
      </div>
      {board.truncated && (
        <p className="subtle">
          There are more parts or linked work than Lucius reads at once, so some parts or dates may
          be missing.
        </p>
      )}
    </main>
  );
}
