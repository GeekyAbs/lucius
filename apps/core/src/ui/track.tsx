import type { IsoDate, Part } from "@lucius/domain";
import { day, gap, todayIso, type Scale } from "./words.ts";

const at = (scale: Scale, date: IsoDate) => `${scale.at(date)}%`;

/** The date axis above a column of tracks. */
export function Ruler({ scale }: { scale: Scale }) {
  const today = scale.at(todayIso());
  // A date label right under "Today" would print over it.
  const ticks = scale.ticks.filter((tick) => Math.abs(scale.at(tick) - today) > 9);
  return (
    <div className="ruler" aria-hidden="true">
      {ticks.map((tick) => (
        <span key={tick} className="tick" style={{ left: at(scale, tick) }}>
          {day(tick)}
        </span>
      ))}
      <span className="tick today" style={{ left: at(scale, todayIso()) }}>
        Today
      </span>
    </div>
  );
}

/**
 * One part on the shared axis, drawn like a dimension on an engineering drawing: the open
 * mark is the promise, the solid one when it will really land, the bar the day the build needs
 * it, and the measured line between them is the margin.
 */
export function Track({
  part,
  scale,
  marker,
  measured = true,
}: {
  part: Part;
  scale: Scale;
  /** A milestone or other date every track in a group shares. */
  marker?: IsoDate | null;
  /** Off where the margin is printed beside the track already. */
  measured?: boolean;
}) {
  const { line, risk } = part;
  const need = risk.need?.due ?? null;
  const label = [
    line.promised && `promised ${day(line.promised)}`,
    risk.expected && risk.expected !== line.promised && `likely ${day(risk.expected)}`,
    need && `needed ${day(need)}`,
    gap(risk),
  ]
    .filter(Boolean)
    .join(", ");
  const from = risk.expected && need ? (risk.expected < need ? risk.expected : need) : null;
  const to = risk.expected && need ? (risk.expected < need ? need : risk.expected) : null;
  return (
    <div className={`track ${risk.level}`} role="img" aria-label={label}>
      <span className="axis" />
      <span className="today" style={{ left: at(scale, todayIso()) }} />
      {marker && <span className="marker" style={{ left: at(scale, marker) }} />}
      {from && to && (
        <span
          className="dimension"
          style={{ left: at(scale, from), width: `${scale.at(to) - scale.at(from)}%` }}
        >
          {measured && <span className="measure">{gap(risk)}</span>}
        </span>
      )}
      {need && <span className="need" style={{ left: at(scale, need) }} />}
      {line.promised && line.promised !== risk.expected && (
        <span className="promise" style={{ left: at(scale, line.promised) }} />
      )}
      {risk.expected && <span className="likely" style={{ left: at(scale, risk.expected) }} />}
    </div>
  );
}

export const Legend = () => (
  <p className="legend" aria-hidden="true">
    <span className="key promise" /> promised <span className="key likely" /> likely to land{" "}
    <span className="key need" /> needed by the build
  </p>
);
