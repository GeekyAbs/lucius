# Watch a late part move a build plan

In this tour you play both sides: the supplier who slips and the buyer who has to deal with it. You need the demo data from [setup](setup.md), and about five minutes.

## Send a supplier’s bad news

1. Open **Jira settings > Marketplace apps > Lucius** and find **Supplier replies to try**.
2. Next to “customs partial”, click **Send as supplier**. Reading it can take up to a minute.
3. When the page shows what Lucius read, open the order KR-PO-2041 in your `PRC` space.

The supplier wrote that the motor controllers are held at customs, that they ship on a later day, and that only 40 of 60 will come. The internal note on the order lists what Lucius did with that: the line has a new date, the build work behind it moved, and so did release 1.0.

![The order panel: 40 of 60 confirmed, promised Jan 2, with the supplier’s sentence under the date](images/order-panel.png)

Open any of the moved work items in `K2`. Its comment names the part, the supplier and both dates, and quotes the sentence it came from:

![The comment on Drive motor bring-up: moved by nine days, which part, which supplier, and the quote](images/owner-comment.png)

## Find what needs you

Open **Supply board** from the sidebar of `PRC`. It lists open parts by milestone, worst first, with the decisions waiting for a buyer.

## Decide on a substitute part

1. On the Lucius page, send the “substitution” reply.
2. Open its order, KR-PO-2047. The supplier offers a different part, which always needs a person, so Lucius made a card instead of changing the line.
3. Read the supplier’s own words on the card, then choose **Accept**, **Ask the supplier again** or **Dismiss**. **Accept** puts the new part on the line. Reply on the order to tell the supplier.

![A card asking the buyer to accept a substitute part, with the supplier’s sentence](images/review-card.png)

## Ask a supplier for a change

In the **Purchase order** panel of an order, you have two forms:

- **Ask for a change**: sooner, later, part of it first, fewer, or only the current lead time
- **Report a delivery**: how many you can use and what’s wrong with the rest

Lucius writes the email. The order changes when the supplier answers, not before.

## Move the build and let Lucius ask

Pull the due date of a `K2` task forward by a week. Lucius finds the parts that task waits on and drafts a request to each supplier. A supplier who is chased by Lucius gets that request right away; for the others, the draft waits on the order for you to send or dismiss.

## Ask the Expediter

If your site has Rovo, open the **Expediter** agent in chat and try these:

- “What needs me today?”
- “Which builds are at risk this week, and why?”
- “Profile the supplier on this order.”

To send a reply a second time, reload the Lucius page first. To play a supplier from a real inbox, see [Let suppliers reply by email](setup.md#let-suppliers-reply-by-email).
