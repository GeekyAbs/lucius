# Architecture

Lucius is two Forge apps. Everything that leaves Atlassian lives in the second one, so the main app keeps the Runs on Atlassian badge.

## Lucius (core)

| Piece             | Forge module                          | Does                                                                                          |
| ----------------- | ------------------------------------- | --------------------------------------------------------------------------------------------- |
| Reply reader      | `trigger` on comment created, `llm`   | Turns a supplier reply into changes with quotes and confidence                                |
| Watcher           | `scheduledTrigger`                    | Chases due lines hourly; emails each buyer a daily digest; refreshes the Confluence scorecard |
| One-click confirm | static `webtrigger`                   | Opens a page from the chase email; its button confirms a line or sends a new ship date        |
| PO panel          | `jira:issuePanel`                     | Lines, promised vs predicted dates, quotes, review cards                                      |
| Build-task panel  | `jira:issuePanel` (Custom UI)         | "At risk because of", slip chain                                                              |
| Supply board      | `jira:projectPage`, `jira:globalPage` | Open lines, at-risk builds, supplier cards                                                    |
| Admin             | `jira:adminPage`                      | Setup checklist, autonomy rules, demo data, supplier simulator                                |
| Expediter         | `rovo:agent`, `action`, `rovo:skill`  | Answers "what's at risk this week, and why?"; chases and confirms on request                  |
| MCP tools         | `rovo:mcp`                            | The same actions for Claude Code, Cursor and other MCP clients                                |
| Teamwork Graph    | connector, curated queries            | Pushes POs and suppliers into the graph; finds the teams behind affected work                 |

## Lucius Connect (optional)

| Piece      | Does                                                                                                           |
| ---------- | -------------------------------------------------------------------------------------------------------------- |
| Calls      | Places a supplier call through a voice provider; posts the transcript and the structured result back to the PO |
| Tracking   | Looks up a tracking number from a reply; flags "supplier says shipped, carrier says label created"             |
| Risk radar | Searches news and port notices near each supplier on a schedule; raises alerts with the affected POs           |

Connect has no screens of its own except an admin page. It posts every result as a comment on the PO in the format in `connect-protocol.md`; the core panels show it.

## Data

- **PO:** a Jira Service Management request; the supplier is a customer on it.
- **PO line:** a child work item with due date (promised), predicted date, quantities, price, status, and "blocks" links to build work. Closing it in Jira means the part arrived, unless the resolution says it was cancelled (Won't do, Canceled, Duplicate), which takes the line off the order.
- **Build plan:** a Jira project with build tasks, test slots, milestones and a release.
- **Forge storage:** suppliers, parts and alternates, supplier history, review queue, chase schedule.

## The reader

1. One Forge LLM call with a fixed schema and no tools. Supplier emails are untrusted input.
2. Each change must quote the reply exactly; code checks the quote and drops it if it is not there.
3. Code checks each change against the PO: right line, quantity within the order, price drift, date not in the past.
4. Low confidence or a failed check reruns on a larger model, then goes to the buyer if still unclear.
5. `eval/` holds 60 fictional supplier emails with expected changes and reports accuracy per change type: see `eval.md`.

## Repo layout (planned)

```
apps/core        Lucius Forge app
apps/connect     Lucius Connect Forge app
packages/domain  shared types and pure logic (dates, slip chain, checks), unit tested
eval/            test emails, expected results, runner
skills/          SKILL.md for MCP clients
docs/            these docs
```
