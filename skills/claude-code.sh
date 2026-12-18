#!/usr/bin/env bash
# Connect Claude Code to the Lucius Expediter MCP server.
#
# Prerequisites:
#   1. Lucius is installed on your Jira site.
#   2. A site admin enabled the app's tools under Apps > Sites > Connected apps.
#
# The first connection opens an OAuth consent screen: pick the site, review the
# scopes and tools, approve. Nothing here needs a token in a file.
set -euo pipefail

APP_ID="6243375d-5b24-439a-9f8d-943dd6b9adee"
SERVER_URL="https://mcp.atlassian.com/forge/${APP_ID}"

claude mcp remove lucius >/dev/null 2>&1 || true
claude mcp add --transport http lucius "${SERVER_URL}"
claude mcp list

# Then ask, in Claude Code:
#
#   "What's at risk this week?"              -> list-at-risk-builds
#   "Why is PRC-1 late?"                     -> explain-slip
#   "Profile the supplier on PRC-1"          -> supplier-profile
#   "Chase PRC-1, lines PRC-12 and PRC-13"   -> chase-po (public comment)
#   "Confirm the review card on PRC-12"      -> confirm-review-card
