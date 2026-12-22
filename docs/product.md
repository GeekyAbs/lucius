# What Lucius does and why

Hardware teams plan prototype builds (engineering, design and production validation tests: EVT, DVT and PVT) in Jira. The parts come from suppliers who promise dates by email and slip. Lucius chases those suppliers from Jira Service Management, reads their replies, and moves every build task and release that depended on the part, telling each owner why. It’s our entry for Codegeist 2026, in Apps for Specialized Industries.

## The supplier reply that everything serves

For example, a supplier replies: _“Apologies, the motor controllers are held at customs, earliest ship is Friday the 29th, and we can only send 40 of the 60 this week.”_ Within seconds the PO line reads “40/60, ship 29 Jan” with that sentence beside it, two build tasks turn red, the EVT milestone slides four days on the timeline, and the build lead gets one comment naming the part, the supplier and the new date.

Judges install the app themselves, so this has to work on a fresh site from real data paths, not a scripted demo.

## How a purchase order moves through Lucius

An order that runs late can go through all seven steps:

1. **Watch**: a schedule finds PO lines that are past due, unconfirmed, quiet longer than the supplier’s usual reply time, or due for a promised follow-up.
2. **Chase**: a public comment on the PO request; JSM emails it to the supplier (a customer on the request), with one-click confirm buttons. Escalates by playbook, up to a phone call through Connect.
3. **Read**: the reply lands as a comment; the reader extracts changes with quotes and confidence.
4. **Decide**: code checks each change against the PO. Clear ones apply; unclear ones become a review card for the buyer (confirm, correct, chase again).
5. **Move the plan**: re-date the line, walk “blocks” links to tasks, milestones and the release, re-date or flag, comment to each owner. An unreleased version moves only when work in it now ends after its date.
6. **Reverse**: when a build moves for another reason, offer suppliers a push-out or ask them to expedite. A buyer can also ask for a split or a smaller quantity.
7. **Remember**: promises and deliveries feed supplier history, which drives predicted dates and chase timing.

When several parts are late, the longest delay wins. Parts arrive side by side, so Lucius never adds the delays up:

![Two parts, nine and four days late, block the EVT build, so it moves nine days](images/slip.png)

## Features

These features work after the steps in `setup.md`. The scorecard, Rovo, Teamwork Graph and Connect each need the extra app or connection described there:

- Playbooks as chase task types (confirm PO, check date holds, find late shipment, expedite, push out, resolve a wrong or short delivery), each with autonomy: agent leads, agent assists, off. Approval rules and a per-contact cap.
- “Check back Thursday” becomes a scheduled follow-up on Thursday.
- Mismatch check: a confirmed price, quantity or unit that differs from the PO, or payment terms the supplier states. Price, unit and terms always wait for a buyer.
- A buyer can ask for a part’s current lead time; the answer is noted on the order and changes nothing by itself.
- Promised date and predicted date on every line; plan moves on promised, risk flags on predicted; a supplier can be set to “Promise plus usual delay”, which adds that delay once.
- Chases written in the supplier’s language and usual tone; replies read in any language. Code checks that no date, number or part changed on the way, and sends the English email if one did or the model is slow. The line that says an AI wrote it is never reworded.
- Daily buyer digest (by email, and in Rovo chat with “what needs me today?”); weekly supplier scorecard page in Confluence, in the space an admin picks by publishing the first one.
- Supplier simulator on the admin page for testers.
- Connect: phone calls, tracking checks, risk radar, quote calls to alternate suppliers.
- Rovo agent Expediter and the same actions as MCP tools.
- Teamwork Graph: POs and suppliers pushed in; teams behind affected work read out.
- “PO slipped” usable from Jira Automation, through the due date and `luciusLineStatus` (steps in `automation.md`).

## Words we use

Use these terms in code, UI and docs:

- **PO**: purchase order, one JSM request.
- **PO line**: one part on a PO, a child work item.
- **Promised date**: what the supplier committed to (the line’s due date).
- **Predicted date**: when this supplier usually delivers against such a promise.
- **Change**: one extracted fact from a reply (ship date, quantity, price, substitution, backorder, confirmation, check-back, tracking number, lead time, unit, payment terms).
- **Evidence**: the exact sentence a change came from.
- **Slip**: a change that pushes a promised date later or cuts quantity.
- **Slip chain**: PO line, the work it blocks, on to the release, with days lost at each hop.
- **Review card**: an unclear change waiting for a buyer.
- **Playbook**: a chase task type with its own autonomy.
- **Expediter**: the Rovo agent.
