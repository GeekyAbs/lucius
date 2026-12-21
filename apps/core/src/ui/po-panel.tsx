import { useState } from "react";
import { normalizePhone, type IssueKey, type Part, type ResolverOutput } from "@lucius/domain";
import { invoke, useAction, useLoad } from "./api.ts";
import { Button, IssueLink, Loading, Outcome, Status } from "./bits.tsx";
import { Decisions } from "./decisions.tsx";
import { ChangeForm, DeliveryForm } from "./requests.tsx";
import { Legend, Ruler, Track } from "./track.tsx";
import {
  chaseText,
  day,
  how,
  orderHeadline,
  quantity,
  scaleFor,
  todayIso,
  type Scale,
} from "./words.ts";

function Line({ part, scale }: { part: Part; scale: Scale }) {
  const { line, risk, chain } = part;
  return (
    <li className="line">
      <div className="line-head">
        <p>
          <strong className="part">{line.partNumber}</strong> {line.description}
        </p>
        <Status status={line.status} />
      </div>
      <dl className="facts">
        <div>
          <dt>Quantity</dt>
          <dd>{quantity(part)}</dd>
        </div>
        <div>
          <dt>Promised</dt>
          <dd>{line.promised ? day(line.promised) : "No date"}</dd>
        </div>
        <div>
          <dt>Likely</dt>
          <dd>{risk.expected ? day(risk.expected) : "Unknown"}</dd>
        </div>
        <div>
          <dt>Needed</dt>
          <dd>{risk.need?.due ? day(risk.need.due) : "Not linked"}</dd>
        </div>
      </dl>
      {line.status !== "received" && (
        <div>
          <Ruler scale={scale} />
          <Track part={part} scale={scale} />
        </div>
      )}
      {line.said && (
        <blockquote>
          {line.said.quote ? `“${line.said.quote}”` : "Answered without a message."}
          <footer>
            {part.supplier}, {how(line.said.channel)}, {day(line.said.on)}
          </footer>
        </blockquote>
      )}
      {line.dispute && line.status !== "received" && (
        <p className="subtle">
          {day(line.dispute.on)}: {line.dispute.usable} of {line.qtyOrdered} arrived usable.{" "}
          {line.dispute.problem}
        </p>
      )}
      {chain.length > 0 && (
        <p className="chain subtle">
          Holds up{" "}
          {chain.map((item, n) => (
            <span key={item.key}>
              {n > 0 && ", then "}
              <IssueLink issueKey={item.key}>{item.summary}</IssueLink>
            </span>
          ))}
        </p>
      )}
    </li>
  );
}

const Requests = ({
  kind,
  poKey,
  ...form
}: Parameters<typeof ChangeForm>[0] & { kind: "change" | "delivery" }) =>
  kind === "change" ? <ChangeForm poKey={poKey} {...form} /> : <DeliveryForm {...form} />;

type Panel = ResolverOutput<"getPoPanel">;

/** Contacting the supplier: email always, a call or a quote when Lucius Connect is there. */
function Contact({ panel, onDone }: { panel: Panel; onDone: () => void }) {
  const { busy, result, run } = useAction(onDone);
  const [open, setOpen] = useState<"email" | "call" | "quote" | "change" | "delivery" | null>(null);
  const waiting = panel.parts.filter(({ line }) => line.status !== "received");
  const worth = waiting.filter(
    ({ risk, line }) =>
      risk.level === "late" || risk.level === "tight" || line.status === "pending",
  );
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set((worth.length > 0 ? worth : waiting).map(({ line }) => line.key)),
  );
  const [note, setNote] = useState("");
  const supplier = panel.supplier;
  const contact = supplier?.contacts[0];
  // Connect dials the first contact with a number, so that is who the buttons name.
  const callee = supplier?.contacts.find((c) => c.phone && normalizePhone(c.phone));
  // A line received since the form opened has no checkbox any more.
  const lineKeys = [...picked].filter((key) =>
    waiting.some(({ line }) => line.key === key),
  ) as IssueKey[];
  const chase = chaseText(panel.chase, new Date());
  const name = supplier?.name ?? "the supplier";
  if (waiting.length === 0 || !panel.canEdit) return null;

  const send = () =>
    run("email", async () => {
      await invoke("chaseSupplier", {
        poKey: panel.key,
        lineKeys,
        ...(note.trim() ? { reason: note.trim() } : {}),
      });
      setOpen(null);
      return `Emailed ${contact?.name ?? name}. Their reply is read as soon as it lands.`;
    });
  const ask = (kind: "call" | "quote") =>
    run(kind, async () => {
      await invoke("requestConnect", {
        poKey: panel.key,
        kind,
        lineKeys,
        reason: note.trim() || "the build needs these parts",
      });
      setOpen(null);
      return kind === "call"
        ? `Lucius Connect will call ${callee?.name ?? name} in their business hours. The call's result lands on this order.`
        : `Lucius Connect will call ${panel.alternates[0]} for a quote. Nothing on this order changes on its own.`;
    });

  return (
    <section aria-labelledby="contact">
      <h3 id="contact">Contact {name}</h3>
      <p className="subtle">{chase.text}</p>
      <div className="actions">
        <Button primary={open === null} disabled={!chase.canChase} onClick={() => setOpen("email")}>
          Email {contact?.name ?? name}
        </Button>
        {panel.connect?.includes("call") && callee && (
          <Button onClick={() => setOpen("call")}>Call {callee.name}</Button>
        )}
        {panel.connect?.includes("quote") && panel.alternates.length > 0 && (
          <Button onClick={() => setOpen("quote")}>Ask {panel.alternates[0]} for a quote</Button>
        )}
        <Button disabled={!chase.canChase} onClick={() => setOpen("change")}>
          Ask for a change
        </Button>
        <Button onClick={() => setOpen("delivery")}>Report a delivery</Button>
      </div>
      {!chase.canChase && (
        <p className="subtle">One email a day per order, so the supplier is not flooded.</p>
      )}
      {panel.connect === null && (
        <p className="subtle">
          Phone calls, tracking checks and risk alerts come with Lucius Connect.
        </p>
      )}
      {(open === "change" || open === "delivery") && (
        <Requests
          key={open}
          kind={open}
          poKey={panel.key}
          lines={waiting}
          supplier={contact?.name ?? name}
          busy={busy !== null}
          run={(action) =>
            void run(open, async () => {
              const text = await action();
              setOpen(null);
              return text;
            })
          }
          onClose={() => setOpen(null)}
        />
      )}
      {(open === "email" || open === "call" || open === "quote") && (
        <form
          className="confirm"
          onSubmit={(event) => {
            event.preventDefault();
            void (open === "email" ? send() : ask(open));
          }}
        >
          <fieldset>
            <legend>Lines to ask about</legend>
            {waiting.map(({ line }) => (
              <label key={line.key} className="check">
                <input
                  type="checkbox"
                  checked={picked.has(line.key)}
                  onChange={(event) => {
                    const next = new Set(picked);
                    if (event.target.checked) next.add(line.key);
                    else next.delete(line.key);
                    setPicked(next);
                  }}
                />
                {line.partNumber} {line.description}
              </label>
            ))}
          </fieldset>
          <label htmlFor="why">What you need from them (optional)</label>
          <input
            id="why"
            maxLength={200}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="EVT build needs these by Friday"
          />
          <p className="subtle">
            {open === "email"
              ? `${contact?.name ?? name} gets this as an email from your service desk, with a link to confirm or change each date.`
              : open === "call"
                ? `Lucius Connect calls ${callee?.name ?? name} only in their business hours and says it is an AI calling for you.`
                : `${panel.alternates[0]} is asked for a price and lead time. ${name} is not told.`}
          </p>
          <div className="actions">
            <button
              type="submit"
              className="button primary"
              disabled={lineKeys.length === 0 || busy !== null}
              aria-busy={busy !== null}
            >
              {busy
                ? "Working…"
                : open === "email"
                  ? "Send email"
                  : open === "call"
                    ? "Ask for the call"
                    : "Ask for a quote"}
            </button>
            <Button onClick={() => setOpen(null)}>Cancel</Button>
          </div>
        </form>
      )}
      <Outcome result={result} />
    </section>
  );
}

export function PoPanel({ poKey, version }: { poKey: IssueKey; version: number }) {
  const { data, error, reload } = useLoad("getPoPanel", { poKey }, version);
  if (!data) return <Loading error={error} />;
  const scale = scaleFor(data.parts, todayIso());
  return (
    <main className="panel">
      <p className="headline">{orderHeadline(data.parts)}</p>
      <p className="subtle">
        {data.po.poNumber} from {data.supplier?.name ?? data.po.supplierId}, ordered{" "}
        {day(data.po.orderedOn)}
      </p>
      <Decisions
        cards={data.cards}
        asks={data.asks}
        parts={data.parts}
        canEdit={data.canEdit && !error}
        onDone={reload}
      />
      <section aria-labelledby="lines">
        <h3 id="lines">Lines</h3>
        <Legend />
        <ul className="lines">
          {data.parts.map((part) => (
            <Line key={part.line.key} part={part} scale={scale} />
          ))}
        </ul>
      </section>
      <Contact panel={data} onDone={reload} />
      {error && <Outcome result={{ ok: false, text: error }} />}
    </main>
  );
}
