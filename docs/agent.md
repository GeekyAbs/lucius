# Expediter agent and MCP tools

Expediter is the Rovo agent in Lucius core. It answers “what’s late and why”, chases a supplier when you ask, and records your decision on a review card. The same nine actions are exposed as MCP tools, so Claude Code, Cursor or any MCP client can do what the agent does in Rovo chat.

## How the agent and MCP share one set of actions

![Nine actions, four that read and five that write, called from a Rovo agent, a Rovo skill or any MCP client](images/nine-actions.png)

Both the `rovo:agent` and the `rovo:mcp` module list the same nine `action` entries, and each action points at one Forge function. A change to an action shows up in Rovo chat and in every MCP client at once.

| Manifest module | Key                    | What it holds                                              |
| --------------- | ---------------------- | ---------------------------------------------------------- |
| `rovo:agent`    | `expediter`            | Prompt, conversation starters, the actions, the skill      |
| `rovo:skill`    | `chase-and-confirm`    | The chase workflow in `skills/chase-and-confirm`           |
| `rovo:mcp`      | `lucius-expediter-mcp` | The same actions as MCP tools                              |
| `action`        | nine keys              | Entry points in `agent/handlers.ts`, logic in `actions.ts` |

`app.rovo` (`tag`, `description`, `keywords`) is set because Forge requires it for `rovo:mcp` apps from 5 January 2027.

## The nine actions

Each action returns `{ ok: true, data }` or `{ ok: false, error }`, and every input is validated before it reaches Jira, because the model extracts inputs from chat and can get them wrong:

- **`list-at-risk-builds`**: open PO lines predicted after their promised date, worst first, each with the work it blocks and that work’s old and new due dates
- **`explain-slip`**: the late lines behind a PO, a PO line or a build task, in the same shape, plus the open review cards on that PO with their ids
- **`chase-po`**: posts one public comment on the PO that lists each line with its own confirm link (none when it only asks for a lead time); a PO is chased at most once in 24 hours, whoever asks, but a supplier with several POs gets one per PO. With `request` it asks for a change instead: `expedite` or `push_out` with an `askFor` date, `split` with a date and a `quantity`, or `reduce` with a `quantity`; `lead_time` changes nothing and only asks how long one part takes now
- **`confirm-review-card`**: records confirmed, corrected or dismissed on an open review card and adds an internal note saying who decided and when; when the supplier named no line, `lineKeys` says which ones the buyer picked; a confirmed or corrected change is applied to its line first, like a trusted reply; a later ship date also moves the work the line blocks, and `moved` lists the items whose due date changed
- **`supplier-profile`**: the supplier record and delivery history behind a PO, with `reliability`: the usual slip in days, its spread and how many deliveries it rests on
- **`decide-build-ask`**: sends or dismisses a request Lucius drafted because the build moved; `explain-slip` lists them in `openAsks`
- **`report-delivery`**: records that a line arrived wrong, broken or short, with how many are usable and what is wrong; the line becomes `disputed` and stays open, and the supplier is asked when the rest ships
- **`needs-me`**: the daily digest on demand, for the orders of the person asking (assigned to them, or in a space they lead)
- **`set-chase-autonomy`**: sets who chases the supplier behind a PO, for one playbook or all of them

## Who chases: playbooks and autonomy

Every chase has a playbook, and each supplier sets who runs it: `lead` (Lucius writes on its own), `assist` (it waits for a buyer and shows up in the daily digest) or `off`. A playbook without its own setting follows the supplier’s.

| Playbook     | When                                                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `confirm`    | The line has never been confirmed                                                                                        |
| `check_date` | A confirmed date is five days away or less, or a check-back day has come. Quiet for 3 days after the supplier last wrote |
| `late`       | The promised date has passed                                                                                             |
| `expedite`   | The build needs the part sooner. `lead` on the supplier means `assist` here; only its own setting makes it `lead`        |
| `push_out`   | The build needs it later. Same rule as `expedite`                                                                        |
| `resolve`    | The line came wrong or short, and the supplier has not said when the rest ships                                          |

A supplier with no record is treated as `assist`.

## When the build moves first

When a person changes a due date, Lucius walks back over “blocks” links to the PO lines behind it. A part is needed by the first dated item it blocks:

- **Needed before the promised date**: Lucius drafts a request to ship by that day, and asks how many could ship by then if not all.
- **Needed later**: Lucius drafts an offer of up to the same number of extra days, never past the day the part is now needed. A supplier who takes it doesn’t move the build again, and it doesn’t count as a slip in their history.

On `assist`, the buyer gets an internal note on the PO and a line in the daily digest, and nothing goes to the supplier until they send it. On `lead`, Lucius sends it right away, or leaves it to the buyer if that PO was already chased in the last 24 hours. Moving the build back withdraws a request that wasn’t sent.

Slip dates come from `lineSlip` in `packages/domain`: every dated item reachable from a late line over “blocks” links moves by the number of days the line slipped (no slack, so the worst case), and undated work is left out. When several late lines hold up the same item, `delayItem` keeps the longest delay, not the sum. Lucius walks up to 50 linked items per line and says so when a chain is longer. A confirmed or corrected card goes through the reader’s own `changeProblem` check again before it’s applied.

## When a buyer asks for a change

The order panel and `chase-po` can ask for parts sooner, later, split or fewer, or for the current lead time of a part. Nothing on the order changes until the supplier answers, and the answer goes through the reader like any other reply. When a buyer offers a later date, the days up to when the build needs the part are room in the plan; a date past that still moves the build.

## Promised or predicted

The plan moves to the date a supplier promises. On the Lucius admin page, a supplier can be set to **Promise plus usual delay** instead: when they slip, the work also moves by the median days they run over, counted once however often they slip.

## Where the data comes from

The agent reads core’s own records on the same site and keeps nothing of its own:

- **`lucius.po`** on the PO request (`PoProperty`): supplier id, currency, PO number
- **`lucius.line`** on each line work item (`LineProperty`): quantities, price, status and predicted date; the promised date is the work item’s due date
- **Forge storage** through `storageKey`: `supplier:<id>`, `history:<id>`, `card:<id>` and `ask:<poKey>:<lineKey>`

The at-risk search filters on `luciusLineStatus`, the `status` field of `lucius.line` that the `jira:entityProperty` module indexes for JQL. Jira indexes a property only when it’s written after the module is deployed, so lines created earlier need their `lucius.line` saved again.

Suppliers come from supplier setup or the demo loader. Review cards come from core’s decide step, one per supplier change it won’t apply on its own, with ids `<poKey>:<commentId>:<n>`. History grows as suppliers promise and deliver: every new ship date is kept, and closing a PO line in Jira records the day it arrived. The predicted date is the promise plus the supplier’s median slip once they have three deliveries, refreshed every hour. It is never in the past: an overdue line is predicted for today, with or without a history.

## Who the agent acts as

Reads run as you (`api.asUser()`), so the agent only sees issues you can see, and a chase names only lines you can see. This follows Atlassian’s [Rovo MCP tutorial](https://developer.atlassian.com/platform/forge/read-jira-issues-with-a-rovo-mcp-tool/). `loadPo` reads properties as the app, so the agent first fetches the PO as you and treats one you can’t see as not a PO. Applying a confirmed card runs as the app after Lucius checks you can edit the PO, the same way a supplier reply moves the plan, so it can re-date linked work in projects you can’t edit.

Comments post as the app, so they show as Lucius, and the review note names you from the invocation context (`context.principal.accountId`), never from chat input. Before posting, the [Authorize API](https://developer.atlassian.com/platform/forge/runtime-reference/authorize-api/) checks that you may comment on the PO for a chase or to send a build request, or edit it for a review decision, a build request or an autonomy change, and those three leave an internal note saying who and when. The write actions also refuse to run unless their confirmation input (`confirmPublicComment`, `confirmDecision` or `confirmChange`) is `true`.

## Connect an MCP client

A site admin has to turn on the app’s tools first, in Atlassian Administration under **Apps > Sites > Connected apps**. The first connection opens an OAuth consent screen where you pick the site.

Claude Code reads `.mcp.json` at the repo root when you open the repo, so it needs no setup. Other clients take the same URL:

```text
https://mcp.atlassian.com/forge/6243375d-5b24-439a-9f8d-943dd6b9adee
```

- **Cursor**: an `mcpServers` entry with that `url` in `.cursor/mcp.json`
- **Codex**: `[mcp_servers.lucius]` with that `url` in `~/.codex/config.toml`
- **OpenCode**: an `mcp.lucius` entry with `"type": "remote"` and that `url` in `opencode.json`

## Prompts to try

Once connected, these prompts each call one action:

- “What’s at risk this week?” calls `list-at-risk-builds`
- “What needs me today?” calls `needs-me`
- “Ask them to ship 20 of PRC-12 by January 8 and the rest later” calls `chase-po` with a request
- “PRC-12 came short, 48 of 60 are usable, 12 are cracked” calls `report-delivery`
- “Why is PRC-1 late?” calls `explain-slip`
- “Profile the supplier on PRC-1” calls `supplier-profile`
- “Chase PRC-1, lines PRC-12 and PRC-13” calls `chase-po` and posts a public comment
- “Confirm review card PRC-1:10042:1” calls `confirm-review-card`

## Test the actions

`vp test` runs all nine actions against an in-memory Jira and store, because each action takes its outside world (`ExpediterDeps`) as an argument. `just check-ci` runs format, lint and typecheck. The manifest is checked for real only by `forge lint` and a deploy (`just deploy core`).

## Known gaps

- The agent that reads supplier text also holds the write actions, so prompt rules and the confirmation inputs are the defence against instructions hidden in a supplier email
