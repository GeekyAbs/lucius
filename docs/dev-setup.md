# Dev setup

Checked against https://developer.atlassian.com/platform/forge/getting-started/ on 2026-12-18.

## Once

1. Node 24 LTS (version in `.node-version`), pnpm 12, [Vite+](https://viteplus.dev/guide/) (`curl -fsSL https://vite.plus | bash`) and [just](https://just.systems).
2. `npm install -g @forge/cli` (16.x, not as root), then `forge --version`.
3. `forge login` with an Atlassian API scoped token.
4. Your own dev site with Jira, JSM and Confluence: https://go.atlassian.com/cloud-dev, or `forge install --demo-site` for a 90-day demo site. One shared site holds the integrated build.
5. `just install` at the repo root. It also sets up the pre-commit hook.

## Every day

```bash
just check-ci   # what CI runs: format, lint, type-aware lint, tsc, read only
just check      # same, fixing what it can
just test       # unit tests
just build      # bundle both Forge apps
just knip       # unused files, exports, dependencies
```

## Forge

Both apps use manual packaging: `vp pack` builds `apps/<app>/bundle/index.cjs` with every dependency inlined, and Forge uploads that folder as-is.

```bash
cd apps/core && forge register   # first time only, writes the app id into manifest.yml
just deploy core                 # build + forge deploy to development
just install-app core            # first time per site
just tunnel core                 # rebuild on save + forge tunnel
just logs core
```

Same commands with `connect`. After adding scopes or modules: `forge deploy`, then `forge install --upgrade` in the app folder. Secrets: `forge variables set --encrypt NAME value`.
