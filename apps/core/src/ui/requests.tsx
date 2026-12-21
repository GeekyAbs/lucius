import { useState } from "react";
import type { IssueKey, Part, SupplierRequest } from "@lucius/domain";
import { invoke } from "./api.ts";
import { Button } from "./bits.tsx";
import { todayIso } from "./words.ts";

interface FormProps {
  /** Lines still to arrive. */
  lines: readonly Part[];
  supplier: string;
  busy: boolean;
  run: (action: () => Promise<string>) => void;
  onClose: () => void;
}

/** The chosen line, or the first one when it is no longer waiting to arrive. */
const pickedLine = (lines: readonly Part[], picked: string) =>
  (lines.find(({ line }) => line.key === picked) ?? lines[0])?.line;

function LineSelect({
  lines,
  value,
  onChange,
}: {
  lines: readonly Part[];
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <>
      <label htmlFor="request-line">Line</label>
      <select id="request-line" value={value} onChange={(event) => onChange(event.target.value)}>
        {lines.map(({ line }) => (
          <option key={line.key} value={line.key}>
            Line {line.lineNo}: {line.partNumber} {line.description}
          </option>
        ))}
      </select>
    </>
  );
}

const Submit = ({
  label,
  busy,
  disabled,
  onClose,
}: {
  label: string;
  busy: boolean;
  disabled: boolean;
  onClose: () => void;
}) => (
  <div className="actions">
    <button type="submit" className="button primary" disabled={disabled || busy} aria-busy={busy}>
      {busy ? "Working…" : label}
    </button>
    <Button onClick={onClose}>Cancel</Button>
  </div>
);

const KINDS: Record<SupplierRequest["kind"], string> = {
  expedite: "Ship sooner",
  push_out: "Ship later",
  split: "Ship part of it first",
  reduce: "Order fewer",
  lead_time: "Check the lead time",
};

/** Asks the supplier to change one line. What they answer is read like any reply. */
export function ChangeForm({
  poKey,
  lines,
  supplier,
  busy,
  run,
  onClose,
}: FormProps & { poKey: IssueKey }) {
  const [kind, setKind] = useState<SupplierRequest["kind"]>("expedite");
  const [picked, setPicked] = useState<string>("");
  const [askFor, setAskFor] = useState("");
  const [qty, setQty] = useState("");
  const line = pickedLine(lines, picked);
  const lineKey = line?.key ?? "";
  const dated = kind !== "reduce" && kind !== "lead_time";
  const counted = kind === "split" || kind === "reduce";
  const send = () =>
    run(async () => {
      const request = {
        kind,
        ...(dated ? { askFor } : {}),
        ...(counted ? { qty: Number(qty) } : {}),
      } as SupplierRequest;
      await invoke("chaseSupplier", { poKey, lineKeys: [lineKey as IssueKey], request });
      return `Emailed ${supplier}. Nothing on the order changes until they answer.`;
    });
  return (
    <form
      className="confirm"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <label htmlFor="request-kind">What to ask for</label>
      <select
        id="request-kind"
        value={kind}
        onChange={(event) => setKind(event.target.value as SupplierRequest["kind"])}
      >
        {Object.entries(KINDS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <LineSelect lines={lines} value={lineKey} onChange={setPicked} />
      {counted && (
        <>
          <label htmlFor="request-qty">
            {kind === "split" ? "How many you need first" : "How many you need now"}
            {line ? ` (${line.qtyOrdered} ordered)` : ""}
          </label>
          <input
            id="request-qty"
            type="number"
            min={1}
            max={line ? line.qtyOrdered - 1 : undefined}
            step={1}
            required
            value={qty}
            onChange={(event) => setQty(event.target.value)}
          />
        </>
      )}
      {dated && (
        <>
          <label htmlFor="request-date">
            {kind === "push_out" ? "Latest ship date you accept" : "Ship by"}
          </label>
          <input
            id="request-date"
            type="date"
            min={todayIso()}
            required
            value={askFor}
            onChange={(event) => setAskFor(event.target.value)}
          />
        </>
      )}
      <p className="subtle">{supplier} gets this as an email from your service desk.</p>
      <Submit
        label="Send request"
        busy={busy}
        disabled={!lineKey || (dated && !askFor) || (counted && !qty)}
        onClose={onClose}
      />
    </form>
  );
}

/** A delivery that came wrong, broken or short. */
export function DeliveryForm({ lines, supplier, busy, run, onClose }: FormProps) {
  const [picked, setPicked] = useState<string>("");
  const [usable, setUsable] = useState("");
  const [problem, setProblem] = useState("");
  const line = pickedLine(lines, picked);
  const lineKey = line?.key ?? "";
  const report = () =>
    run(async () => {
      const { asked } = await invoke("reportDelivery", {
        lineKey: lineKey as IssueKey,
        usable: Number(usable),
        problem: problem.trim(),
      });
      return {
        now: `Reported. ${supplier} was asked when the rest ships.`,
        later: `Reported. ${supplier} already got an email today, so the question about the rest waits.`,
        unsure: `Reported, but Jira did not confirm the email. Check the comments on this order.`,
      }[asked];
    });
  return (
    <form
      className="confirm"
      onSubmit={(event) => {
        event.preventDefault();
        report();
      }}
    >
      <LineSelect lines={lines} value={lineKey} onChange={setPicked} />
      <label htmlFor="delivery-usable">
        How many you can use{line ? ` (${line.qtyOrdered} ordered)` : ""}
      </label>
      <input
        id="delivery-usable"
        type="number"
        min={0}
        max={line ? line.qtyOrdered - 1 : undefined}
        step={1}
        required
        value={usable}
        onChange={(event) => setUsable(event.target.value)}
      />
      <label htmlFor="delivery-problem">What is wrong</label>
      <input
        id="delivery-problem"
        maxLength={200}
        required
        value={problem}
        onChange={(event) => setProblem(event.target.value)}
        placeholder="12 housings arrived cracked"
      />
      <p className="subtle">{supplier} reads this, and is asked when the rest ships.</p>
      <Submit
        label="Report and ask for the rest"
        busy={busy}
        disabled={!lineKey || !usable || !problem.trim()}
        onClose={onClose}
      />
    </form>
  );
}
