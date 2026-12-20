import { randomUUID } from "node:crypto";
import {
  ConnectRequest,
  carrierNamed,
  normalizePhone,
  type Change,
  type ConnectMarker,
  type IssueKey,
  type LineSnapshot,
  type PoProperty,
  type Supplier,
  type SupplierId,
} from "@lucius/domain";
import type { Owner } from "../jira/owners.ts";

export interface ConnectDeps {
  /** What Connect wrote on the Procurement project, or null when it is not installed. */
  marker(projectKey: string): Promise<ConnectMarker | null>;
  /** Writes `lucius.request`. A PO holds one request, so this replaces an unanswered one. */
  save(poKey: IssueKey, request: ConnectRequest): Promise<void>;
  getSupplier(id: SupplierId): Promise<Supplier | undefined>;
  owners(poKeys: readonly string[]): Promise<Map<string, Owner>>;
  now(): Date;
}

interface Ask {
  /** Connect answers an id once, so work that can run twice must come with the same one. */
  id: string;
  poKey: IssueKey;
  po: PoProperty;
  kind: ConnectRequest["kind"];
  lineKeys: IssueKey[];
  reason: string;
  tracking?: ConnectRequest["tracking"];
}

const projectOf = (poKey: string) => poKey.split("-")[0] ?? "";

/** Who to phone at a supplier: the first contact with a number we can dial. */
function callee(supplier: Supplier | undefined) {
  const contact = supplier?.contacts.find(({ phone }) => phone && normalizePhone(phone));
  if (!supplier || !contact?.phone) return null;
  const { name, timezone } = supplier;
  return { name, timezone, contactName: contact.name, phone: contact.phone };
}

async function alternatesOf(deps: ConnectDeps, supplier: Supplier | undefined) {
  // Asking the same supplier for a quote would tell it we are looking elsewhere.
  const ids = (supplier?.alternates ?? []).filter((id) => id !== supplier?.id);
  const found = await Promise.all(ids.map((id) => deps.getSupplier(id)));
  return found.flatMap((other) => callee(other) ?? []);
}

/** Flags a PO for Connect, or says in a sentence for the buyer why it did not. */
export async function askConnect(
  deps: ConnectDeps,
  { id, poKey, po, kind, lineKeys, reason, tracking }: Ask,
): Promise<{ request: ConnectRequest } | { refused: string }> {
  const marker = await deps.marker(projectOf(poKey));
  if (!marker) return { refused: "Lucius Connect is not installed." };
  if (!marker.capabilities.includes(kind)) {
    return { refused: `Lucius Connect has ${kind} requests switched off.` };
  }

  const supplier = await deps.getSupplier(po.supplierId);
  const name = supplier?.name ?? po.supplierId;
  const about: Partial<ConnectRequest> = {};
  if (kind === "call") {
    const contact = callee(supplier);
    if (!contact) return { refused: `${name} has no phone number on record.` };
    about.supplier = contact;
  } else if (kind === "quote") {
    about.alternates = await alternatesOf(deps, supplier);
    if (about.alternates.length === 0) {
      return { refused: `${name} has no alternate supplier with a phone number on record.` };
    }
  } else {
    if (!tracking?.length) return { refused: "No tracking number to check." };
    about.tracking = tracking;
  }

  const buyer = (await deps.owners([poKey])).get(poKey)?.name;
  const request = ConnectRequest.parse({
    id,
    kind,
    lineKeys,
    reason,
    createdAt: deps.now().toISOString(),
    ...(buyer ? { buyer: { name: buyer } } : {}),
    ...about,
  });
  await deps.save(poKey, request);
  return { request };
}

/** Has the tracking numbers in a supplier's reply checked with the carrier. */
export async function trackReply(
  deps: ConnectDeps,
  reply: { poKey: IssueKey; po: PoProperty; commentId: string; changes: readonly Change[] },
): Promise<void> {
  const tracking = reply.changes.flatMap((change) => {
    if (change.kind !== "tracking_number") return [];
    const { carrier: named, number } = change.value;
    const carrier = named ? carrierNamed(named) : null;
    // A carrier we cannot check must not be looked up as another one.
    return named && !carrier ? [] : [{ lineKey: change.lineKey, carrier, number }];
  });
  if (tracking.length === 0) return;
  await askConnect(deps, {
    id: `req_track${reply.commentId}`,
    poKey: reply.poKey,
    po: reply.po,
    kind: "track",
    lineKeys: [...new Set(tracking.map(({ lineKey }) => lineKey))],
    reason: "the supplier sent a tracking number",
    tracking,
  });
}

export interface BuyerDeps extends ConnectDeps {
  loadPo(poKey: string): Promise<{ po: PoProperty; lines: LineSnapshot[] } | null>;
  /** Whether the person pressing the button may edit the PO. */
  canEdit(poKey: string): Promise<boolean>;
}

/** The `requestConnect` resolver. TODO(#2): wire it to the PO panel's buttons. */
export async function requestFromBuyer(
  deps: BuyerDeps,
  {
    poKey,
    kind,
    lineKeys,
    reason,
  }: Pick<Ask, "poKey" | "lineKeys" | "reason"> & {
    kind: "call" | "quote";
  },
): Promise<ConnectRequest> {
  if (!(await deps.canEdit(poKey))) {
    throw new Error("You do not have permission to contact suppliers about this order.");
  }
  const loaded = await deps.loadPo(poKey);
  if (!loaded) throw new Error(`${poKey} is not a Lucius purchase order.`);
  const unknown = lineKeys.filter((key) => !loaded.lines.some((line) => line.key === key));
  if (unknown.length > 0) throw new Error(`${unknown.join(", ")} is not on ${poKey}.`);

  const id = `req_${randomUUID().replaceAll("-", "")}`;
  const asked = await askConnect(deps, { id, poKey, po: loaded.po, kind, lineKeys, reason });
  if ("refused" in asked) throw new Error(asked.refused);
  return asked.request;
}
