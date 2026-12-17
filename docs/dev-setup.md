# Dev setup

Checked against https://developer.atlassian.com/platform/forge/getting-started/ on 2026-12-18.

## Once

1. Node 22 (22.23.4+) or 24 (24.22.1+) LTS, via nvm.
2. `npm install -g @forge/cli` (not as root), then `forge --version`.
3. `forge login` with an Atlassian API scoped token.
4. Your own dev site with Jira, JSM and Confluence: https://go.atlassian.com/cloud-dev, or `forge install --demo-site` to provision a 90-day demo site.

Each person develops on their own site. One shared site holds the integrated build.

## Each app

```bash
cd apps/core            # or apps/connect
npm install
forge deploy            # deploys to the development environment
forge install           # once per site; pick Jira
forge tunnel            # live-reload your local code against your site
forge logs              # function logs
```

Run `forge install --upgrade` after adding scopes or modules. Secrets: `forge variables set --encrypt NAME value`.

## Repo

Workspace commands (`test`, `typecheck`, `lint`) land with the scaffold PR and will be listed here.
