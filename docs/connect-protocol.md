# Connect protocol

Lucius Connect and the core app are separate Forge apps and never call each other. They share a Jira site and talk through it. The schemas live in [`packages/domain/src/connect/protocol.ts`](../packages/domain/src/connect/protocol.ts) (`ConnectRequest`, `ConnectResult`, `ConnectMarker`, `parseLuciusBlock`); this page is the shape.

## Core asks: a flag on the PO

Core sets an entity property on the PO request:

```json
{ "key": "lucius.request", "value": {
  "id": "req_01", "kind": "call" | "track" | "quote",
  "lineKeys": ["PRC-12"], "reason": "no reply after 3 chases",
  "createdAt": "2026-12-19T09:00:00Z" } }
```

Connect picks it up (trigger or schedule), does the work, and answers once per `id`.

## Connect answers: a comment with a machine block

A normal readable comment for people, ending in a fenced block core parses without the LLM:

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

Evidence quotes the transcript or source exactly, as with email replies. Radar alerts use `source: "radar"` and may arrive with no `requestId`.

## Installed marker

On install, Connect writes the project property `lucius.connect` on the Procurement project (`ConnectMarker`: its own `accountId`, `installedAt` and `capabilities`). App properties are invisible to other apps, so it has to be a project property. Writing a project property needs the `write:jira-work` scope and Administer projects on Procurement, so Connect writes it from its admin page as the admin (`asUser()`). Core trusts a ` ```lucius ` block only when the comment author is that `accountId`; anyone else's block is ignored. Core reads it to show call, tracking and radar controls. No marker: core shows "Install Lucius Connect to enable calls".
