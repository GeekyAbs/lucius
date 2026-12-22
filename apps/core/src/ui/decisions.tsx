import { useState } from "react";
import {
  Change,
  linesOf,
  sentAlongWith,
  type BuildAsk,
  type Part,
  type ReviewCard,
} from "@lucius/domain";
import { invoke, useAction } from "./api.ts";
import { Button, IssueLink, Outcome } from "./bits.tsx";
import { askText, describeChange, how, minorPerUnit, reason } from "./words.ts";

/** Kinds a buyer can correct by typing a value; the rest are accepted or dismissed. */
const EDITABLE = new Set(["ship_date", "quantity", "price"]);

function Correction({
  card,
  onSave,
  onCancel,
}: {
  card: ReviewCard;
  onSave: (change: Change) => void;
  onCancel: () => void;
}) {
  const { change } = card;
  const initial =
    change.kind === "price"
      ? String(change.value.amountMinor / minorPerUnit(change.value.currency))
      : change.kind === "ship_date" || change.kind === "quantity"
        ? String(change.value)
        : "";
  const [value, setValue] = useState(initial);
  const parsed = Change.safeParse({
    ...change,
    value:
      change.kind === "price"
        ? {
            ...change.value,
            amountMinor: Math.round(Number(value) * minorPerUnit(change.value.currency)),
          }
        : change.kind === "quantity"
          ? Number(value)
          : value,
  });
  const id = `correct-${card.id}`;
  return (
    <form
      className="correction"
      onSubmit={(event) => {
        event.preventDefault();
        if (parsed.success) onSave(parsed.data);
      }}
    >
      <label htmlFor={id}>
        {change.kind === "ship_date"
          ? "Ship date"
          : change.kind === "quantity"
            ? "Quantity"
            : `Unit price (${change.kind === "price" ? change.value.currency : ""})`}
      </label>
      <input
        id={id}
        type={change.kind === "ship_date" ? "date" : "number"}
        min={change.kind === "ship_date" ? undefined : 0}
        step={change.kind === "price" ? String(1 / minorPerUnit(change.value.currency)) : "1"}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        required
      />
      <div className="actions">
        <button type="submit" className="button primary" disabled={!parsed.success}>
          Save correction
        </button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

const lineName = (key: string, parts: readonly Part[]) => {
  const line = parts.find((part) => part.line.key === key)?.line;
  return line ? `${line.partNumber}, ${line.description}` : key;
};

/** Lucius does not write to the supplier when a buyer accepts, so say so where they wait for a yes. */
function accepted(kind: ReviewCard["change"]["kind"]) {
  if (kind === "price" || kind === "substitution") {
    return "Accepted. The supplier has not been told: reply on this order.";
  }
  if (kind === "unit" || kind === "payment_terms") return "Accepted. The line stays as it is.";
  return "Accepted and applied.";
}

function Card({
  card,
  parts,
  canEdit,
  onDone,
}: {
  card: ReviewCard;
  parts: readonly Part[];
  canEdit: boolean;
  onDone: (text: string) => void;
}) {
  const { busy, result, run } = useAction(onDone);
  const [correcting, setCorrecting] = useState(false);
  const { orLines } = card.change;
  const could = linesOf(card.change);
  const [picked, setPicked] = useState(orLines ? [] : could);
  const about = parts.filter(({ line }) => could.includes(line.key));
  // With no line named, "instead of Dec 24" would be a guess.
  const part = orLines ? undefined : about[0];
  const lineKeys = orLines && could.filter((key) => picked.includes(key));
  const decide = (input: Parameters<typeof invoke<"decideReviewCard">>[1], done: string) =>
    run(input.decision, async () => {
      await invoke("decideReviewCard", input);
      return done;
    });
  const again = () =>
    run("again", async () => {
      await invoke("chaseSupplier", {
        poKey: card.poKey,
        lineKeys: about.map(({ line }) => line.key),
        reason: `Please confirm${orLines ? " which line this is about" : ""}: ${describeChange(card.change, part)}`,
      });
      await invoke("decideReviewCard", { id: card.id, decision: "dismissed" });
      return "Emailed the supplier. The card is closed; their answer comes back as a new reply.";
    });
  return (
    <div className="card">
      <p className="card-title">
        {describeChange(card.change, part)}
        {!orLines && (
          <span className="subtle"> on {part?.line.partNumber ?? card.change.lineKey}</span>
        )}
      </p>
      <blockquote>
        “{card.change.evidence}”
        <footer>
          {about[0]?.supplier ?? "The supplier"}, {how(card.channel)}
        </footer>
      </blockquote>
      <p className="subtle">{card.reasons.map(reason).join(". ")}.</p>
      {canEdit && orLines && (
        <fieldset className="pick">
          <legend>Which lines is this about?</legend>
          {could.map((key) => (
            <label key={key} className="check">
              <input
                type="checkbox"
                checked={picked.includes(key)}
                onChange={({ target }) =>
                  setPicked(target.checked ? [...picked, key] : picked.filter((k) => k !== key))
                }
              />
              {lineName(key, about)}
            </label>
          ))}
          {could.length > 1 && (
            <label className="check">
              <input
                type="checkbox"
                checked={picked.length === could.length}
                onChange={({ target }) => setPicked(target.checked ? could : [])}
              />
              All {could.length} lines
            </label>
          )}
        </fieldset>
      )}
      {canEdit && !correcting && (
        <div className="actions">
          <Button
            primary
            busy={busy === "confirmed"}
            disabled={picked.length === 0}
            onClick={() =>
              decide({ id: card.id, decision: "confirmed", lineKeys }, accepted(card.change.kind))
            }
          >
            Accept
          </Button>
          {EDITABLE.has(card.change.kind) && (
            <Button disabled={picked.length === 0} onClick={() => setCorrecting(true)}>
              Correct
            </Button>
          )}
          {about.length > 0 && (
            <Button busy={busy === "again"} onClick={again}>
              Ask the supplier again
            </Button>
          )}
          <Button
            busy={busy === "dismissed"}
            onClick={() =>
              decide({ id: card.id, decision: "dismissed" }, "Dismissed. Nothing changed.")
            }
          >
            Dismiss
          </Button>
        </div>
      )}
      {correcting && (
        <Correction
          card={card}
          onSave={(change) =>
            void decide(
              { id: card.id, decision: "corrected", change, lineKeys },
              "Corrected and applied.",
            )
          }
          onCancel={() => setCorrecting(false)}
        />
      )}
      {result && !result.ok && <Outcome result={result} />}
    </div>
  );
}

function Ask({
  ask,
  along,
  supplier,
  canEdit,
  onDone,
}: {
  ask: BuildAsk;
  /** Lines the same email covers. */
  along: readonly string[];
  supplier: string;
  canEdit: boolean;
  onDone: (text: string) => void;
}) {
  const { busy, result, run } = useAction(onDone);
  const decide = (decision: "send" | "dismiss") =>
    run(decision, async () => {
      await invoke("decideAsk", { lineKey: ask.lineKey, decision });
      return decision === "send" ? `Emailed ${supplier}.` : "Dismissed. Nothing was sent.";
    });
  return (
    <div className="card">
      <p className="card-title">{askText(ask, supplier)}</p>
      <p className="subtle">
        The build moved, not the supplier: <IssueLink issueKey={ask.because.key} /> changed date.
        {along.length > 0 &&
          ` One email covers ${along.join(", ")} too; dismissing leaves them open.`}
      </p>
      {canEdit && (
        <div className="actions">
          <Button primary busy={busy === "send"} onClick={() => decide("send")}>
            Email {supplier}
          </Button>
          <Button busy={busy === "dismiss"} onClick={() => decide("dismiss")}>
            Dismiss
          </Button>
        </div>
      )}
      {result && !result.ok && <Outcome result={result} />}
    </div>
  );
}

/** Everything that waits for a buyer on one or more orders. */
export function Decisions({
  cards,
  asks,
  parts,
  canEdit,
  onDone,
  showOrder,
}: {
  cards: ReviewCard[];
  asks: BuildAsk[];
  parts: Part[];
  canEdit: boolean;
  onDone: () => void;
  showOrder?: boolean;
}) {
  // The card is gone once the list reloads, so what happened is said here, above the list.
  const [notice, setNotice] = useState<string | null>(null);
  const done = (text: string) => {
    setNotice(text);
    onDone();
  };
  if (cards.length + asks.length === 0) {
    return notice ? <Outcome result={{ ok: true, text: notice }} /> : null;
  }
  const partOf = (lineKey: string) => parts.find(({ line }) => line.key === lineKey);
  return (
    <section aria-labelledby="decide">
      <h3 id="decide">
        {cards.length + asks.length === 1
          ? "One thing needs your decision"
          : `${cards.length + asks.length} things need your decision`}
      </h3>
      {notice && <Outcome result={{ ok: true, text: notice }} />}
      <ul className="cards">
        {cards.map((card) => (
          <li key={card.id}>
            {showOrder && (
              <p className="subtle order">
                <IssueLink issueKey={card.poKey} />
              </p>
            )}
            <Card card={card} parts={parts} canEdit={canEdit} onDone={done} />
          </li>
        ))}
        {asks.map((ask) => (
          <li key={ask.lineKey}>
            {showOrder && (
              <p className="subtle order">
                <IssueLink issueKey={ask.poKey} />
              </p>
            )}
            <Ask
              ask={ask}
              along={sentAlongWith(ask, asks).map(({ lineKey }) => lineKey)}
              supplier={partOf(ask.lineKey)?.supplier ?? "the supplier"}
              canEdit={canEdit}
              onDone={done}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
