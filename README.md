<div align="center">

<img src="docs/images/logo.png" alt="Lucius logo: Janus, the Roman god with two faces, holding a key" width="160">

# Lucius

**The parts expediter that lives in Jira**

[Install](https://dub.sh/lucius-jira) · [Watch the demo](https://youtu.be/vlTR6Dt0fsE) · [Set it up](docs/setup.md) · [Docs](docs/README.md)

[![CI](https://github.com/Itz-Agasta/lucius/actions/workflows/ci.yml/badge.svg)](https://github.com/Itz-Agasta/lucius/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Codegeist 2026](https://img.shields.io/badge/Codegeist-2026-0c66e4)](https://devpost.com/software/lucius-the-parts-expediter-that-lives-in-jira)

</div>

Lucius chases late hardware suppliers from Jira Service Management, reads their replies, and moves the build tasks and releases that depended on the part, telling each owner why.

![One supplier email moved six dates in Jira: the order line, motor bring-up, the EVT, DVT and PVT builds, and release 1.0](docs/images/six-dates.png)

## The problem it solves

Hardware teams plan builds in Jira, but their parts come from suppliers who promise dates by email. When a date slips, the news sits in one person’s inbox. The plan stays wrong until that person reads the email, finds the tasks behind the part, moves them and tells everyone.

## What Lucius does with a purchase order

1. **Chases**: emails the supplier when a line is late, unconfirmed or due within five days, in their language, with a link to confirm or change each date. You choose which suppliers Lucius may email by itself
2. **Reads**: takes the new date, quantity, price, substitute part and other facts from the reply, each with the supplier’s exact words
3. **Decides**: applies clear changes, and leaves prices, different parts and anything unsure for a buyer
4. **Moves the plan**: re-dates the line and the work it blocks, up to the release, and tells every owner the reason
5. **Works backwards**: when the build moves, drafts a request to each supplier behind it
6. **Remembers**: uses past deliveries to put a likely date next to every promised one

Buyers work from a panel on the order, a supply board and a daily digest. They can also ask the Expediter agent in Rovo, or use the same actions as [Model Context Protocol (MCP) tools](docs/setup.md#use-the-tools-from-claude-code-or-cursor). [Jira Automation](docs/automation.md) can react to late lines too.

## Why the model can’t break your plan

The model that reads supplier replies can’t act on them. These checks sit between its answer and your Jira data:

![The model reports facts from an email, code checks each one, then it applies the change, asks the buyer or drops it](docs/images/reader.png)

- **Code decides**: dates, slips and limits are tested TypeScript, not model output
- **No quote, no change**: Lucius drops a change if its quote isn’t word for word in the email
- **No tools for the reader**: the model call that reads supplier text can’t write to Jira
- **Measured results**: it read 69 of 69 test emails fully right in the latest run and 67 in the one before, and applied no wrong change by itself in either. We wrote those emails, so read [what the number leaves out](docs/eval.md#what-the-number-leaves-out)

## The two apps

Lucius calls no outside services. Anything that does is in a second, optional app:

| App            | Runs on                                        | Does                                                                        |
| -------------- | ---------------------------------------------- | --------------------------------------------------------------------------- |
| Lucius         | Atlassian only; eligible for Runs on Atlassian | Everything listed above                                                     |
| Lucius Connect | Atlassian, plus the services you switch on     | Phone calls to quiet suppliers, tracking checks, news alerts near suppliers |

![Five things wake the core app, which stays inside Atlassian; only Lucius Connect reaches outside](docs/images/architecture.png)

[Architecture](docs/architecture.md) covers how they’re built.

## Try it

You need site admin rights on an Atlassian Cloud site with Jira and Jira Service Management. [Setup](docs/setup.md) takes about ten minutes and ends with a fictional robot company loaded into your site. [The tour](docs/tour.md) then lets you play the supplier who slips.

Before you use it with real suppliers, read [what it stores and sends](docs/privacy.md).

## Work on Lucius

[Dev setup](docs/dev-setup.md) gets your machine and site ready, and [`AGENTS.md`](AGENTS.md) has the rules for coding agents. These commands install the dependencies and run every check:

```bash
just install
just check-ci && just test && just build && just knip
```

We built Lucius for [Codegeist 2026](https://codegeist2026.devpost.com/). It’s available under the [MIT license](LICENSE).
