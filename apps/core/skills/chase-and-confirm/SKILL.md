---
name: chase-and-confirm
description: Chase a late supplier on a purchase order (PO) and record the buyer's decision on an unclear supplier change. Use it whenever a buyer wants a supplier nudged, followed up or chased, asks why a PO line is late before acting, or confirms, corrects or dismisses a review card.
allowed-tools: explain-slip chase-po confirm-review-card
---

# Chase and confirm

To chase, find out what's late (step 1), then confirm with the buyer and chase (step 2). To decide a review card, go straight to step 3: it needs only the card id and the decision. Every tool returns `{ "ok": true, "data": ... }` or `{ "ok": false, "error": "..." }`.

## 1. Find out what's late

Call `explain-slip` with the PO, PO line or build-task key, then read `slips[]`:

- **`lineKey`**: the late PO line
- **`from` and `to`**: the promised and predicted dates
- **`affected[]`**: the build tasks, test slots, milestones and releases the line holds up, each with its old and new due date

`openCards[]` lists the review cards waiting on that PO: `id`, the `change` and its `evidence` quote, and `reasons`. Mention them, since a buyer decision may be what's holding the line.

Tell the buyer the line, how many days lie between `from` and `to`, and what it pushes. Report the dates exactly as they come back, because the buyer replans builds on them. An empty `slips` means no late Lucius PO line was found behind that key, not that it's on time, so say that and ask for the PO, line or build-task key.

## 2. Confirm, then chase

Before you call `chase-po`, name the PO key and the line keys in one sentence and ask the buyer to confirm, unless they already named both.

Once they confirm, call `chase-po` with `poKey`, `confirmPublicComment: true` and `lineKeys` as a comma-separated string (`"PRC-12, PRC-13"`). Leave out `lineKeys` to chase every open line. Put the buyer's reason in `reason`, for example "no reply after 3 chases".

The supplier reads this comment, and it shows `reason` on one line, without backticks, cut at 200 characters. Keep internal notes, prices and other suppliers' names out of `reason`, since anything in it goes to the supplier.

## 3. Record the decision

When the buyer decides on a review card, call `confirm-review-card` with `confirmDecision: true` and the `cardId` they gave you:

- **`confirmed`**: the extracted change is right; Lucius applies it to the line, and a later ship date also re-dates the work the line blocks (`moved` lists what moved)
- **`corrected`**: set `value` to the right value, for example `2027-01-08` for a ship date or `40` for a quantity
- **`dismissed`**: the change should not be applied

When the `change` has `orLines`, the supplier named no line. To confirm or correct it, ask which of `lineKey` and `orLines` it is about, offer all of them as one choice, and send the ones the buyer picks as `lineKeys`. Dismissing needs no line.

## Errors

Each error tells you what to ask the buyer next:

- **`"poKey" is not a Jira issue key`** or similar: ask for the real key and don't retry with a guess
- **`is not a Lucius purchase order`**: the key may be a line or a build task, so ask for the PO
- **`No open line on PRC-1 left to chase`** or **`Already received, nothing to chase: …`**: those lines are received or not visible to the buyer, so tell them
- **`PRC-1 was already chased in the last 24 hours`**: nothing was sent, so say so and offer to try again once a full day has passed
- **`PRC-1 is being chased right now`**: another chase is going out, so don't retry
- **`These lines are not on PRC-1: …`**: the lines moved or were mistyped, so list them back
- **`You do not have permission …`**: say so and don't retry
- **`No review card …`** or **`… is already confirmed`**, **`corrected`** or **`dismissed`**: the id is wrong or the card was decided, so ask for the current one
- **`"value" does not fit …`** or **`The corrected value is rejected …`**: ask for a value that fits the line
- **`"confirmPublicComment" must be true`** or **`"confirmDecision" must be true`**: ask the buyer to confirm, then retry once
- **`Lucius could not complete that request`**: the key may not exist or Jira was down; ask for the right key or try later, and never claim the chase or decision went out
