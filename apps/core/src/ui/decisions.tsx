import { useState } from "react";
import { Change, type BuildAsk, type Part, type ReviewCard } from "@lucius/domain";
import { invoke, useAction } from "./api.ts";
import { Button, IssueLink, Outcome } from "./bits.tsx";
import { askText, describeChange, how, reason } from "./words.ts";

/** Kinds a buyer can correct by typing a value; the rest are accepted or dismissed. */
const EDITABLE = new Set(["ship_date", "quantity", "price"]);

function Correction({ card, onSave }: { card: ReviewCard; onSave: (change: Change) => void }) {
  const { change } = card;
  const initial =
    change.kind === "price"
      ? String(change.value.amountMinor / 100)
      : change.kind === "ship_date" || change.kind === "quantity"
        ? String(change.value)
        : "";
  const [value, setValue] = useState(initial);
  const parsed = Change.safeParse({
    ...change,
    value:
      change.kind === "price"
        ? { ...change.value, amountMinor: Math.round(Number(value) * 100) }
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
        step={change.kind === "price" ? "0.01" : "1"}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        required
      />
      <button type="submit" className="button primary" disabled={!parsed.success}>
        Save correction
      </button>
    </form>
  );
}

function Card({
  card,
  part,
  canEdit,
  onDone,
}: {
  card: ReviewCard;
  part: Part | undefined;
  canEdit: boolean;
  onDone: () => void;
}) {
  const { busy, result, run } = useAction(onDone);
  const [correcting, setCorrecting] = useState(false);
  const decide = (input: Parameters<typeof invoke<"decideReviewCard">>[1], done: string) =>
    run(input.decision, async () => {
      await invoke("decideReviewCard", input);
      return done;
    });
  const again = () =>
    run("again", async () => {
      if (!part) throw new Error("This line is no longer on the order.");
      await invoke("chaseSupplier", {
        poKey: card.poKey,
        lineKeys: [card.change.lineKey],
        reason: `please confirm: ${describeChange(card.change, part).toLowerCase()}`,
      });
      await invoke("decideReviewCard", { id: card.id, decision: "dismissed" });
      return "Emailed the supplier. The card is closed; their answer comes back as a new reply.";
    });
  return (
    <li className="card">
      <p className="card-title">
        {describeChange(card.change, part)}{" "}
        <span className="subtle">on {part?.line.partNumber ?? card.change.lineKey}</span>
      </p>
      <blockquote>
        “{card.change.evidence}”
        <footer>
          {part?.supplier ?? "The supplier"}, {how(card.channel)}
        </footer>
      </blockquote>
      <p className="subtle">{card.reasons.map(reason).join(". ")}.</p>
      {canEdit && !correcting && (
        <div className="actions">
          <Button
            primary
            busy={busy === "confirmed"}
            onClick={() => decide({ id: card.id, decision: "confirmed" }, "Accepted and applied.")}
          >
            Accept
          </Button>
          {EDITABLE.has(card.change.kind) && (
            <Button onClick={() => setCorrecting(true)}>Correct</Button>
          )}
          <Button busy={busy === "again"} onClick={again}>
            Ask the supplier again
          </Button>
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
            void decide({ id: card.id, decision: "corrected", change }, "Corrected and applied.")
          }
        />
      )}
      <Outcome result={result} />
    </li>
  );
}

function Ask({
  ask,
  supplier,
  canEdit,
  onDone,
}: {
  ask: BuildAsk;
  supplier: string;
  canEdit: boolean;
  onDone: () => void;
}) {
  const { busy, result, run } = useAction(onDone);
  const decide = (decision: "send" | "dismiss") =>
    run(decision, async () => {
      await invoke("decideAsk", { lineKey: ask.lineKey, decision });
      return decision === "send" ? `Emailed ${supplier}.` : "Dismissed. Nothing was sent.";
    });
  return (
    <li className="card">
      <p className="card-title">{askText(ask, supplier)}</p>
      <p className="subtle">
        The build moved, not the supplier: <IssueLink issueKey={ask.because.key} /> changed date.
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
      <Outcome result={result} />
    </li>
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
  if (cards.length + asks.length === 0) return null;
  const partOf = (lineKey: string) => parts.find(({ line }) => line.key === lineKey);
  return (
    <section aria-labelledby="decide">
      <h3 id="decide">
        {cards.length + asks.length === 1
          ? "One thing needs your decision"
          : `${cards.length + asks.length} things need your decision`}
      </h3>
      <ul className="cards">
        {cards.map((card) => (
          <div key={card.id}>
            {showOrder && (
              <p className="subtle order">
                <IssueLink issueKey={card.poKey} />
              </p>
            )}
            <Card
              card={card}
              part={partOf(card.change.lineKey)}
              canEdit={canEdit}
              onDone={onDone}
            />
          </div>
        ))}
        {asks.map((ask) => (
          <div key={ask.lineKey}>
            {showOrder && (
              <p className="subtle order">
                <IssueLink issueKey={ask.poKey} />
              </p>
            )}
            <Ask
              ask={ask}
              supplier={partOf(ask.lineKey)?.supplier ?? "the supplier"}
              canEdit={canEdit}
              onDone={onDone}
            />
          </div>
        ))}
      </ul>
    </section>
  );
}
