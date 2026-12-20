import type { IssueKey, Part, WorkItem } from "@lucius/domain";
import { useLoad } from "./api.ts";
import { Gap, IssueLink, Loading } from "./bits.tsx";
import { Ruler, Track } from "./track.tsx";
import { buildHeadline, day, knockOn, scaleFor, todayIso, type Scale } from "./words.ts";

/** Part, then each piece of work it pushes, ending at the one being looked at. */
function Chain({ part, item }: { part: Part; item: WorkItem }) {
  const late = part.risk.level === "late";
  return (
    <ol className="steps" aria-label={`${part.line.partNumber} to ${item.summary}`}>
      <li className={`step part ${part.risk.level}`}>
        <IssueLink issueKey={part.poKey}>{part.line.partNumber}</IssueLink>
        <span className="subtle">
          {part.supplier}, likely {part.risk.expected ? day(part.risk.expected) : "no date"}
        </span>
      </li>
      {part.chain.map((step) => {
        const moved = late ? knockOn(part, step) : null;
        return (
          <li key={step.key} className={`step ${moved ? "late" : ""}`}>
            <IssueLink issueKey={step.key}>{step.summary}</IssueLink>
            <span className="subtle">
              {step.due ? (
                moved ? (
                  <>
                    due {day(step.due)}, could become <strong>{day(moved)}</strong>
                  </>
                ) : (
                  `due ${day(step.due)}`
                )
              ) : (
                "no due date"
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Row({ part, item, scale }: { part: Part; item: WorkItem; scale: Scale }) {
  return (
    <li className="line">
      <div className="line-head">
        <p>
          <strong className="part">{part.line.partNumber}</strong> {part.line.description}{" "}
          <span className="subtle">from {part.supplier}</span>
        </p>
        <Gap part={part} />
      </div>
      <Track part={part} scale={scale} marker={item.due} measured={false} />
      {part.risk.level !== "fits" && <Chain part={part} item={item} />}
    </li>
  );
}

export function BuildPanel({ issueKey, version }: { issueKey: IssueKey; version: number }) {
  const { data, error } = useLoad("getBuildPanel", { issueKey }, version);
  if (!data || error) return <Loading error={error} />;
  const { item, parts } = data;
  if (!item) return <p className="subtle">Lucius cannot read this work item.</p>;
  const scale = scaleFor(parts, todayIso(), [item.due]);
  return (
    <main className="panel">
      <p className="headline">{buildHeadline(item, parts)}</p>
      {parts.length > 0 && (
        <>
          <Ruler scale={scale} />
          <ul className="lines">
            {parts.map((part) => (
              <Row key={part.line.key} part={part} item={item} scale={scale} />
            ))}
          </ul>
          <p className="subtle">
            Worst case: Lucius assumes no slack between steps. Open a part&apos;s order to chase its
            supplier.
          </p>
        </>
      )}
      {data.truncated && (
        <p className="subtle">
          This work has more links than Lucius walks at once; some parts may be missing.
        </p>
      )}
    </main>
  );
}
