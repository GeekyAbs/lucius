# Expediter agent and MCP tools

The Rovo agent and the MCP server are the same five actions. Anything the agent
can do in Rovo chat, an MCP client can do too, because both reference the same
`action` entries, which point at the same Forge functions.

## Modules

| Manifest module | Key                    | What                                                    |
| --------------- | ---------------------- | ------------------------------------------------------- |
| `rovo:agent`    | `expediter`            | Prompt, conversation starters, actions and the skill    |
| `rovo:skill`    | `chase-and-confirm`    | Multi-step chase workflow in `skills/chase-and-confirm` |
| `rovo:mcp`      | `lucius-expediter-mcp` | The same actions as MCP tools                           |
| `action`        | five action keys       | Thin wrappers over `apps/core/src/agent/actions.ts`     |

`app.rovo` metadata (`tag`, `description`, `keywords`) is required for
`rovo:skill` and `rovo:mcp` apps from 5 January 2027, so it is already set.

## Code layout

```
apps/core/src/agent/
  actions.ts   five actions, validated inputs, bound to a dependency set
  deps.ts      the only outside-world seam (Jira, properties, clock)
  handlers.ts  manifest entry points, wired to the real Forge deps
  jira.ts      Jira REST client (search, issue, comment, properties)
  links.ts     JQL builders, issue-link walking, date helpers
  protocol.ts  ADF comments and the fenced `lucius` machine block
```

Actions take `ExpediterDeps` as an argument, so the whole surface is tested
against an in-memory Jira with no Forge runtime.

## Data contract with core

Until core's storage layer lands, the Expediter reads and writes these:

- Label `lucius-po-line` marks a child work item as a PO line.
- Issue property `lucius.predicted-date` (ISO date) overrides the promised date.
- Issue property `lucius.evidence` holds the exact supplier sentence.
- Issue property `lucius.review-status` records the last buyer decision,
  including the deciding account when Jira provides one.
- Issue properties `lucius.supplier-history` and `lucius.supplier-location`
  sit on the PO request and feed `supplier-profile`.

Every comment ends in a fenced `lucius` JSON block: the same fence format as
`docs/connect-protocol.md`, so core can parse it without an LLM. The payload
keys are Lucius's own (`marker`, `poKey`, `lineKeys`); Connect's carry
`requestId`, `source` and `changes`.

## Access model

All Jira calls run as the app (`api.asApp()`), because Rovo action functions and
MCP tools are not UI Kit modules and `api.asUser()` is not available there.
Supplier comments are therefore authored by the app. Review-card writes record
the caller's account from the module context when Jira provides one, so that
decision has an audit trail. Public supplier comments are guarded in code: `chase-po` requires `confirmPublicComment: true`, a PO with PO-line
children, and lines that carry the `lucius-po-line` label and belong to that PO.
`confirm-review-card` requires `confirmDecision: true` and a labelled PO line.

## Connecting an MCP client

`.mcp.json` at the repo root holds the server URL, so clients that read it
(Claude Code does when you open the repo) need no setup:

```json
{
  "mcpServers": {
    "lucius": {
      "type": "http",
      "url": "https://mcp.atlassian.com/forge/6243375d-5b24-439a-9f8d-943dd6b9adee"
    }
  }
}
```

Other clients, same URL:

- **OpenCode:** in `opencode.json`:

  ```json
  {
    "mcp": {
      "lucius": {
        "type": "remote",
        "url": "https://mcp.atlassian.com/forge/6243375d-5b24-439a-9f8d-943dd6b9adee"
      }
    }
  }
  ```

- **Cursor:** in `.cursor/mcp.json`, an `mcpServers` entry with the same `url`.

- **Codex:** in `~/.codex/config.toml`:

  ```toml
  [mcp_servers.lucius]
  url = "https://mcp.atlassian.com/forge/6243375d-5b24-439a-9f8d-943dd6b9adee"
  ```

A site admin must enable the app's tools under **Apps > Sites > Connected apps**
before any client can connect, and the first connection opens an OAuth consent
screen.

## What to ask it

- "What's at risk this week?" -> `list-at-risk-builds`
- "Why is PRC-1 late?" -> `explain-slip`
- "Profile the supplier on PRC-1" -> `supplier-profile`
- "Chase PRC-1, lines PRC-12 and PRC-13" -> `chase-po` (posts a public comment)
- "Confirm the review card on PRC-12" -> `confirm-review-card`

## Testing

- `just check-ci` is the full gate: format, lint, and `vp run -r typecheck`.
- `pnpm exec vp test` covers domain ranking, JQL escaping, link walking, the
  comment protocol and all five actions against a fake Jira.
- The manifest needs a real Forge deploy to validate: `just deploy core`.

## Gaps

- No Forge CLI in this environment, so the manifest has not been deployed.
- External MCP access is off until a site admin enables it (see
  Connecting an MCP client).
- Supplier profile reads PO-level properties; swap it to core's supplier
  storage when that exists.
- No buyer-permission check yet: any authenticated caller with access to the
  site can invoke the write actions. Core's autonomy and approval rules should
  own that check.
- The agent that reads supplier text still holds the write actions. Prompt rules
  plus the `confirm*` inputs are the current defence against indirect injection;
  splitting read and write agents is the follow-up.
