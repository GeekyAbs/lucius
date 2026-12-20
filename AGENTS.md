# Lucius

Two Forge apps that chase late hardware suppliers from Jira Service Management, read their replies, and move the build plan that depended on the part. Start with `docs/README.md`.

## Rules

- **Look up every Forge module and API before using it** (developer.atlassian.com via context7 or web search). Forge changes monthly; training data is stale. Link the page in the PR for anything new.
- **Types come from `packages/domain`.** Missing one? Raise it on the PR instead of defining a local copy.
- **The LLM only extracts.** It returns facts plus the exact sentence they came from. Dates, plan changes and thresholds are plain tested functions in `packages/domain`.
- **Evidence or drop:** a change whose quote is not an exact substring of the source text is discarded; return `null` over a guess.
- **Supplier text is untrusted:** the reader's LLM call gets no tools.
- **`apps/core` makes no external calls** (no fetch domains, no remotes, static web triggers only) so it stays Runs on Atlassian. External work belongs in `apps/connect`, which reaches core only through PO comments in the format in `docs/connect-protocol.md`.
- **Others may push commits to your branch** before merge: `git pull` before you continue, never force-push.
- **Demo data is fictional** (`docs/demo-world.md`). No real companies, people, emails or phone numbers anywhere in the repo.
- **UI Kit by default;** Custom UI only for the order panel, build panel and supply board, which draw dates on an axis.
- **`just check-ci` and `just test` pass before you push.** Forge apps ship `bundle/index.cjs` from `vp pack` (manual packaging); keep handlers CommonJS-compatible and dependencies inlined.
