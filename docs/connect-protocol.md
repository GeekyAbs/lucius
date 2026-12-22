# Connect protocol

Lucius Connect and the core app are separate Forge apps and never call each other. They share a Jira site and talk through it. The schemas live in [`packages/domain/src/connect/protocol.ts`](../packages/domain/src/connect/protocol.ts) (`ConnectRequest`, `ConnectResult`, `ConnectMarker`, `parseLuciusBlock`); this page is the shape.

![Core puts a request on the order, Connect claims it, calls the supplier and answers with an internal comment that core checks like an email](images/connect-protocol.png)

## Core asks: a flag on the PO

Core sets an entity property on the PO request:

```json
{ "key": "lucius.request", "value": {
  "id": "req_01", "kind": "call" | "track" | "quote",
  "lineKeys": ["PRC-12"], "reason": "no reply after 3 chases",
  "createdAt": "2026-12-19T09:00:00Z" } }
```

Connect picks it up (trigger or schedule), does the work, and answers once per `id`. A PO holds one request, so a new one replaces an unanswered one.

Core writes a request only when Connect’s marker lists that kind:

- **call**: the hourly watch, when a supplier set to `lead` with a phone number on record has left three chases unanswered. One call per silence.
- **track**: when a supplier’s reply or call gives a tracking number.
- **quote**: only when a buyer asks, because it tells another company what you need. Alternates are the `alternates` list on the supplier record.

A buyer asks for a call or a quote from the PO panel.

## Connect answers: a comment with a machine block

An internal comment, so the supplier never sees it: readable text for people, ending in a fenced block core parses without the LLM:

````
Called the motor controller supplier (AI assistant for the Kestrel buyer). They confirmed 40 of 60 ship 30 Dec.

```lucius
{ "requestId": "req_01", "source": "call",
  "changes": [{ "lineKey": "PRC-12", "kind": "ship_date", "value": "2026-12-30",
    "evidence": "we can ship forty on the thirtieth", "confidence": 0.92 }],
  "transcriptUrl": null }
```
````

Post the block as an ADF `codeBlock` with `language: "lucius"`. Core reads the comment with `adfToText` and `parseLuciusBlock`, which takes the last `lucius` block and returns null if it is missing or does not match `ConnectResult`. `transcriptUrl` must be https.

Evidence quotes the supplier exactly, as with email replies; on a call only the supplier’s own turns count, never the assistant’s. Radar alerts use `source: "radar"`, carry `requestId: null` and `changes: []`, and quote the article in the text.

With `source: "call"` core checks the changes against the PO again and treats them like an email reply. A change that no longer fits the PO is dropped and logged; price and part changes, and anything below the confidence threshold, become a review card; the rest applies.

With `source: "quote"` the changes are what an alternate supplier offered, not a change to this PO. Show them, never apply them.

## What core puts in a request

Beyond the common fields, each kind carries what Connect cannot read from Jira (Forge storage is per app):

- **call**: `supplier: { name, timezone, contactName, phone }`, optionally `buyer: { name }`, the company or team it calls for. Never a person’s name, because the request is stored on the PO. Core leaves it out, and the assistant says “the procurement team”.
- **track**: `tracking: [{ lineKey, carrier, number }]` (`carrier` may be null; Connect guesses from the number).
- **quote**: `alternates: [{ name, timezone, contactName, phone }]`; Connect calls the first one.

Every block is optional, so older requests still parse. Without the data Connect answers on the PO explaining what is missing instead of guessing: a call with no supplier phone is reported on the PO (the admin page’s test phone is only for its test button), and a call whose supplier time zone is missing or invalid is skipped rather than dialled at an assumed hour. A quote calls the first alternate that has a usable phone number, not strictly the first entry.

The request property is not signed: Connect trusts Jira’s permission boundary. Anyone who can edit a PO in the Procurement project can write it, so keep Edit issues on that project limited to people who should be able to direct a call.

## Supplier directory

Supplier records live in core’s app storage, which Connect cannot read. Core mirrors them to the Procurement project property `lucius.suppliers` (an array of `Supplier`) so the scheduled risk radar knows each supplier’s country. No directory, no radar alerts.

## Connect providers

Set with `forge variables set --encrypt NAME`, which asks for the value:

- `RETELL_API_KEY`, `RETELL_AGENT_ID`, `RETELL_FROM_NUMBER` for supplier calls.
- `SHIPMENT_TRACKING_API_KEY` for tracking checks (shipmenttrackingapi.com).
- `EXA_API_KEY` for the risk radar.

Egress is allowlisted in `apps/connect/manifest.yml` to those three hosts.

## Installed marker

On install, Connect writes the project property `lucius.connect` on the Procurement project (`ConnectMarker`: its own `accountId`, `installedAt` and `capabilities`). App properties are invisible to other apps, so it has to be a project property. Writing a project property needs the `manage:jira-project` scope and Administer projects on Procurement, so Connect writes it from its admin page as the admin (`asUser()`). Core trusts a ` ```lucius ` block only when the comment author is that `accountId`; anyone else’s block is ignored. Core reads it to show call, tracking and radar controls. No marker: core shows “Install Lucius Connect to enable calls”.
