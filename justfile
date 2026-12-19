set shell := ["bash", "-cu"]

# Forge CLI version for forge-lint
forge_cli := "16.2.0"

# list recipes
default:
    @just --list

# install dependencies
install:
    vp install

# format, lint and type-aware checks (rewrites files)
check:
    vp check --fix

# what CI runs, read only
check-ci:
    vp check
    vp run -r typecheck

# type check every package with tsc 7
types:
    vp run -r typecheck

# unit tests
test:
    vp test

# bundle both Forge apps into their bundle/ folders
build:
    vp run -r build

# Forge manifest and code rules for both apps; needs a Forge login, so not in CI
forge-lint:
    cd apps/core && npx --yes @forge/cli@{{forge_cli}} lint --non-interactive
    cd apps/connect && npx --yes @forge/cli@{{forge_cli}} lint --non-interactive

# unused files, exports and dependencies
knip:
    vp exec knip

# put the reader eval into core's development build for one run
eval-run:
    node eval/src/deploy.ts

# save the newest eval run from the logs and score it; `just deploy core` takes the eval off again
eval-report:
    cd apps/core && forge logs -e development --since 1h -n 1000 | node ../../eval/src/collect.ts
    node eval/src/report.ts

# deploy one app: just deploy core | just deploy connect
deploy app env="development":
    vp run @lucius/{{app}}#build
    cd apps/{{app}} && forge deploy -e {{env}}

# install an app on a site (first time): just install-app core
install-app app:
    cd apps/{{app}} && forge install

# rebuild on change and tunnel: just tunnel core
tunnel app:
    cd apps/{{app}} && (vp pack --watch & forge tunnel; kill %1)

# function logs: just logs core
logs app:
    cd apps/{{app}} && forge logs
