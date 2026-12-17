# Connect protocol (draft)

Lucius Connect and the core app are separate Forge apps and never call each other. They share a Jira site and talk through it. Final field names live in `packages/domain`; this page is the shape.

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

Evidence quotes the transcript or source exactly, as with email replies. Radar alerts use `source: "radar"` and may arrive with no `requestId`.

## Installed marker

On install, Connect writes an app-level marker (exact storage to be confirmed in the spike) that core reads to show call, tracking and radar controls. No marker: core shows "Install Lucius Connect to enable calls".
