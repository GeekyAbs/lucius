# Expediter agent and MCP tools

The Rovo agent and the MCP server are the same five actions. Anything the agent
can do in Rovo chat, an MCP client can do too, because both go through
`rovo-action` entries that point at the same Forge functions.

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
- Issue property `lucius.review-status` records the last buyer decision.
- Issue properties `lucius.supplier-history` and `lucius.supplier-location`
  sit on the PO request.

Every comment ends in a fenced `lucius` JSON block, the same shape as
`docs/connect-protocol.md`, so core can parse it without an LLM.

## Testing

- `pnpm exec vp test` covers domain ranking, JQL escaping, link walking, the
  comment protocol and all five actions against a fake Jira.
- `pnpm exec vp check` covers formatting, lint and types.
- The manifest needs a real Forge deploy to validate: `just deploy core`.

## Gaps

- No Forge CLI in this environment, so the manifest has not been deployed.
- External MCP access is off until a site admin enables it (see
  `skills/SKILL.md`).
- Supplier profile reads PO-level properties; swap it to core's supplier
  storage when that exists.
