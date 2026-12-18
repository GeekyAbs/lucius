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
  actions.ts   five actions: slip chains, chasing, review cards, supplier profile
  deps.ts      the outside-world seam, wired as `forgeDeps`
  handlers.ts  manifest entry points
  jira.ts      Jira REST client and Authorize API checks
  links.ts     JQL builders, issue-link walking, affected-item kinds
  protocol.ts  ADF comments: plain supplier chase, internal review note
  storage.ts   supplier, history and review-card reads from Forge storage
```

Actions take `ExpediterDeps` as an argument, so the whole surface is tested
against an in-memory Jira and store with no Forge runtime.

## Data contract with core

The Expediter reads core's own records on the same site, with no label or
property scheme of its own:

- `lucius.po` on the PO request (`PoProperty`): supplier id, currency, PO number.
- `lucius.line` on each child work item (`LineProperty`): quantities, price,
  status and `predicted`. The promised date is the work item's due date.
  `status` is indexed for JQL as `luciusLineStatus` (`jira:entityProperty`).
- Forge storage through `storageKey`: `supplier:<id>`, `history:<id>` and
  `card:<id>`. Suppliers come from supplier setup (or the demo loader), history
  and review cards from core's decide step (#1). Until those land, these reads
  come back empty on a fresh site.
- `lucius.connect` on the Procurement project: Connect's installed marker
  (`ConnectMarker`), written by Lucius Connect.
- Comments: the chase is plain public text; a review decision adds a plain
  internal note. The review card in storage is the record.

## Access model

Reads run as the invoking user (`api.asUser()`), so the agent only sees issues
that user can see, the same pattern as Atlassian's
[Rovo MCP tutorial](https://developer.atlassian.com/platform/forge/read-jira-issues-with-a-rovo-mcp-tool/).
`loadPo` reads properties as the app, so the agent first fetches the issue as
the user. Comments are posted as the app, after the
[Authorize API](https://developer.atlassian.com/platform/forge/runtime-reference/authorize-api/)
checks the user: `canAddComments` for a chase, `canEdit` for a review decision.

Writes also need explicit confirmation inputs in code: `chase-po` requires
`confirmPublicComment: true`, and `confirm-review-card` requires
`confirmDecision: true`. The chase action validates the PO, its lines and their
membership before anything is posted.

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
- "Confirm the review card card_1" -> `confirm-review-card`

## Testing

- `just check-ci` is the full gate: format, lint, and `vp run -r typecheck`.
- `pnpm exec vp test` covers slip chains, JQL building, link walking, comment
  protocol and all five actions against a fake Jira and store.
- The manifest needs a real Forge deploy to validate: `just deploy core`.

## Gaps

- External MCP access is off until a site admin enables it (see
  Connecting an MCP client).
- Chasing posts directly; routing through core's chase sender (cadence, caps,
  playbook) is still open.
- The agent that reads supplier text still holds the write actions. Prompt rules
  plus the `confirm*` inputs are the current defence against indirect injection;
  splitting read and write agents is the follow-up.
