# Set up your machine to work on Lucius

This page covers the tools, your own test site and the daily commands. It was checked against [Atlassian’s Forge getting started guide](https://developer.atlassian.com/platform/forge/getting-started/) on 2026-12-18. To only try Lucius, use [setup](setup.md).

## Prepare your machine and site

Do this once:

1. Node 24 LTS (version in `.node-version`), pnpm 12, [Vite+](https://viteplus.dev/guide/) (`curl -fsSL https://vite.plus | bash`) and [just](https://just.systems).
2. `npm install -g @forge/cli` (16.x, not as root), then `forge --version`.
3. `forge login` with an Atlassian API scoped token.
4. Your own dev site with Jira, Jira Service Management (JSM) and Confluence: [create one](https://go.atlassian.com/cloud-dev), or `forge install --demo-site` for a 90-day demo site. One shared site holds the integrated build. Free developer sites have [no Rovo chat](https://community.developer.atlassian.com/t/rovo-agents-chat-not-appearing-on-new-cloud-developer-bundle-site-cant-test-forge-rovo-agent-rovo-mcp-app-for-codegeist/104157), so use a demo site to try the Expediter agent.
5. On your site, let suppliers email in: **Atlassian Administration > Apps > Sites > your site > Service Collection > Portal-only customers**, turn on **Allow portal-only customers to get support in Jira Service Management**. Without it JSM rejects mail from outside addresses (“Customer doesn’t have the required permissions”, in the space’s email log).
6. Create the procurement space in the UI: Create space > Service management > General service management > Use template, key `PRC`, any name. If Jira asks for a type, choose **Company-managed**. A project made with `POST /rest/api/3/project` has no service desk behind it.
7. `just install` at the repo root. It also sets up the pre-commit hook.

## Try it on your site

1. Install core in Jira, then in Confluence too if you want the supplier scorecard: `forge install -p Confluence` in `apps/core`.
2. Open **Jira settings > Marketplace apps > Lucius** and click **Load demo data**. Jira asks you to allow access the first time; allow it and click again.
3. For Teamwork Graph: **Atlassian Administration > Connectors > Add connector**, pick **Lucius supply** and give it any name.

## Commands for every day

Run these from the repo root:

```bash
just check-ci   # what CI runs: format, lint, type-aware lint, tsc, read only
just check      # same, fixing what it can
just test       # unit tests
just build      # bundle both Forge apps
just knip       # unused files, exports, dependencies
just forge-lint # Forge manifest and code rules for both apps (needs forge login; run before you push)
```

## Forge

Both apps use manual packaging: `vp pack` builds `apps/<app>/bundle/index.cjs` with every dependency inlined, and Forge uploads that folder as-is. Core’s admin page is UI Kit, built the same way by `vite.frontend.config.ts` into `apps/core/.admin`.

```bash
cd apps/core && forge register   # first time only, writes the app id into manifest.yml
just deploy core                 # build + forge deploy to development
just install-app core            # first time per site
just tunnel core                 # rebuild on save + forge tunnel
just logs core
```

Same commands with `connect`. After adding scopes or modules: `forge deploy`, then `forge install --upgrade` in the app folder. With `asUser()`, a call that lacks a scope fails as “Authentication required” and Jira keeps asking to allow access, so check the endpoint’s scopes first. Secrets: `forge variables set --encrypt NAME`, which asks for the value.

## Why a supplier email doesn’t arrive

- Demo sites come with Outgoing mail switched off (Jira settings > System > Outgoing mail). Nothing is sent and nothing warns you.
- A new customer gets no notifications until they confirm their address from Jira’s own email. Their replies are read either way.
- Suppliers reply to the space’s own address, the Reply-To on JSM notifications (`prc@<site>.atlassian.net`, or `support@` on some sites; Space settings > Channels > Email shows it). Mail sent to the `jira@` From address is dropped without a log entry.
- A reply comes back as a comment with `jsdPublic: true` and a customer author; JSM strips the quoted history. `renderedBody` keeps the mail’s HTML, so read plain text from the comment body.
