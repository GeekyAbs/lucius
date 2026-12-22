# Architecture

Lucius is two Forge apps. Everything that leaves Atlassian lives in the second one, so the main app stays eligible for Runs on Atlassian.

![Five things wake the core app, which stays inside Atlassian; only Lucius Connect reaches outside](images/architecture.png)

## Lucius (core)

| Piece             | Forge module                          | Does                                                                                      |
| ----------------- | ------------------------------------- | ----------------------------------------------------------------------------------------- |
| Reply reader      | `trigger` on comment created, `llm`   | Turns a supplier reply into changes with quotes and confidence                            |
| Watcher           | `scheduledTrigger`                    | Chases due lines and pushes to Teamwork Graph hourly; emails each buyer a daily digest    |
| Weekly scorecard  | `scheduledTrigger`                    | Checks daily and adds a page for each new week, once an admin has published the first one |
| One-click confirm | static `webtrigger`                   | Opens a page from the chase email; its button confirms a line or sends a new ship date    |
| PO panel          | `jira:issuePanel` (Custom UI)         | Each line against the day the build needs it, the supplier’s words, decisions, chase      |
| Build-task panel  | `jira:issuePanel` (Custom UI)         | The parts a task waits on and how far each could push it                                  |
| Supply board      | `jira:projectPage`, `jira:globalPage` | Open parts by milestone, decisions waiting, suppliers                                     |
| Admin             | `jira:adminPage`                      | Setup checklist, demo data, sample replies to send, Confluence scorecard, PO teams        |
| Expediter         | `rovo:agent`, `action`, `rovo:skill`  | Answers “what’s at risk this week, and why?”; chases and confirms on request              |
| MCP tools         | `rovo:mcp`                            | The same actions for Claude Code, Cursor and other MCP clients                            |
| Teamwork Graph    | `graph:connector`, curated queries    | Pushes POs and suppliers into the graph; finds the teams behind affected work             |

## Lucius Connect (optional)

| Piece      | Does                                                                                                           |
| ---------- | -------------------------------------------------------------------------------------------------------------- |
| Calls      | Places a supplier call through a voice provider; posts the transcript and the structured result back to the PO |
| Tracking   | Looks up a tracking number from a reply; flags “supplier says shipped, carrier says label created”             |
| Risk radar | Searches news and port notices near each supplier on a schedule; raises alerts with the affected POs           |

Connect has no screens of its own except an admin page. It posts every result as a comment on the PO in the format in [Connect protocol](connect-protocol.md); the core panels show it.

## Data

- **PO:** a Jira Service Management request; the supplier is a customer on it.
- **PO line:** a child work item with due date (promised), predicted date, quantities, price, status, and “blocks” links to build work. Closing it in Jira means the part arrived, unless the resolution says it was cancelled (Won’t do, Canceled, Duplicate), which takes the line off the order.
- **Build plan:** a Jira project with build tasks, test slots, milestones and a release.
- **Forge storage:** suppliers with their alternates, supplier history, review queue, chase schedule.

## Teamwork Graph

![Lucius writes suppliers and orders into Teamwork Graph, then asks it which teams work on the late build and where else they work](images/teamwork-graph.png)

- **Pushed:** one document per PO and per supplier, each linked to its Jira work items and the build work it holds up; a PO’s parent is its supplier. Documents, because the graph does not link work-item objects to Jira issues ([relationship types](https://developer.atlassian.com/platform/teamwork-graph/create-relationships/)).
- **Permissions:** everyone on the site can find these documents, so they leave out prices and contact details.
- **Sync:** when an admin connects it, after the demo data loads, and every hour. Each sync is a full one. A PO deleted in Jira stays in the graph until the admin disconnects.
- **Queried:** `atlassianTeamsBySpace` and `spacesByAtlassianTeam`, as the current user. Forge apps cannot create Atlassian teams, so demo build tasks name their team in a label, and the query adds the linked Atlassian team with the same name.

## The reader

![The model reports facts from an email, code checks each one, then it applies the change, asks the buyer or drops it](images/reader.png)

1. One Forge LLM call with a fixed schema and no tools. Supplier emails are untrusted input.
2. Each change must quote the reply exactly; code checks the quote and drops it if it is not there.
3. Code checks each change against the PO: right line, quantity within the order, same currency, date not in the past. On an order with several lines, a date, quantity or other line change that names none goes to the buyer, who picks the lines.
4. Low confidence or a failed check reruns on a larger model, then goes to the buyer if still unclear.
5. `eval/` holds 69 fictional supplier emails with expected changes and reports accuracy per change type: see [the results](eval.md).

## Repo layout

```
apps/core        Lucius Forge app
apps/connect     Lucius Connect Forge app
packages/domain  shared types and pure logic (dates, slip chain, checks), unit tested
eval/            test emails, expected results, runner
skills/          SKILL.md for MCP clients
docs/            these docs
```
