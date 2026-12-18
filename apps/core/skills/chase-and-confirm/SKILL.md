---
name: chase-and-confirm
description: Chase a late supplier on a purchase order and record the buyer's decision on the review card that follows.
allowed-tools: explain-slip chase-po confirm-review-card
---

# Chase and confirm

Use this skill when a buyer wants a supplier nudged, or wants an unclear supplier
reply resolved. Every tool returns `{ "ok": true, "data": ... }` or
`{ "ok": false, "error": "..." }`.

## 1. Understand the slip first

Call `explain-slip` with the PO, PO line or build task key.

- Read `slips[]`: each entry has `lineKey`, `from` (promised), `to` (predicted)
  and `affected[]` - the build tasks, test slots, milestones and release the line
  holds up, with their old and new due dates.
- Tell the buyer the line, the days between `from` and `to`, and the affected
  items. Never invent a date.
- If `slips` is empty, no late Lucius PO line was found behind that key: say so
  and ask for the PO, line or build-task key instead of chasing.

## 2. Confirm what to chase

Before `chase-po`, state the PO key and the line keys in one sentence and ask the
buyer to confirm, unless they already named both.

Then call `chase-po` with `poKey`, `confirmPublicComment: true` (only after the
buyer confirmed), and `lineKeys` as a comma-separated string
(`"PRC-12, PRC-13"`). Omit `lineKeys` to chase every open line on the PO. Put the
buyer's reason in `reason` (for example "no reply after 3 chases"); it is shown
to the supplier.

The comment is public and shows `reason` as one line, without backticks, cut at
200 characters. Never chase a PO
the buyer has not confirmed, and never put internal notes, prices or other
suppliers in `reason`.

## 3. Record the outcome

When the buyer decides on a review card, call `confirm-review-card` with
`confirmDecision: true` and the `cardId` the buyer gave you (it is shown on the
card in the PO panel):

- `decision: "confirmed"` when the extracted change is right.
- `decision: "corrected"` with `value` set to the right value, for example
  `2027-01-08` for a ship date or `40` for a quantity.
- `decision: "dismissed"` when the change should not be applied.

## Errors

- `"poKey" is not a Jira issue key` or similar: ask for the real key, do not retry
  with a guess.
- `is not a Lucius purchase order.`: it may be a line or a build task. Ask for the PO.
- `Every line ... is received.`: nothing to chase; tell the buyer.
- `These lines are not on PRC-1: ...`: the lines moved or were mistyped. List them
  back to the buyer.
- `You do not have permission ...`: say so; do not retry.
- `No review card ...` or `... is already confirmed`: the id is wrong or the card
  was decided. Ask for the current one.
- `"value" does not fit ...` or `The corrected value is rejected ...`: ask the
  buyer for a value that fits the line.
- `"confirmPublicComment" must be true` or `"confirmDecision" must be true`: ask
  the buyer to confirm first, then retry once.
- `Lucius could not complete that request.`: the request failed, possibly because
  the key does not exist or Jira was unavailable. Ask for the correct key or try
  again later; do not claim the chase or decision went out.
