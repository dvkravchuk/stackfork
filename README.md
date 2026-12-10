<div align="center">

# stackfork

### An AI-native development environment

**Give Claude Code your whole system, not one repo.** stackfork runs every service of your stack locally,
forks it per task into isolated worktrees and ports, and hands the agent the controls: start and stop
services, switch a dependency between local and dev, read logs and traces, check what's reachable.

[![CI](https://github.com/dvkravchuk/stackfork/actions/workflows/ci.yml/badge.svg)](https://github.com/dvkravchuk/stackfork/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![macOS | Linux | Windows](https://img.shields.io/badge/os-macOS%20%7C%20Linux%20%7C%20Windows-lightgrey)
![Built on Aspire](https://img.shields.io/badge/built%20on-Aspire-512bd4)

[Docs](https://dvkravchuk.github.io/stackfork/) · [Quick start](#quick-start) · [Features](#features) · [Reference](REFERENCE.md)

</div>

```mermaid
flowchart LR
    agent["Claude Code"] --> sfk{{"stackfork"}}
    sfk --> ws["Workspaces<br/>a worktree of every repo, per task"]
    sfk --> svc["Services<br/>start, stop, health, URLs"]
    sfk --> tgt["Targets<br/>each dependency: local, dev or stage"]
    sfk --> env["Environments<br/>secrets and settings per env"]
    sfk --> obs["Logs, traces, state"]
    sfk --> doc["Doctor<br/>are the hosts reachable?"]
```

## Why

Real systems are rarely one repo. A feature touches an API, a worker, a web client and a shared library;
each runs with its own profile, and you want *this* service local while the other five point at dev.
Two tasks at once means two copies of everything, fighting over the same ports.

An agent in that world works half blind: it edits code in one checkout, and you copy logs from another
window into the chat. stackfork closes that gap. The agent works inside the same environment your code
runs in, with direct access to the services, their logs and traces, and the switches between environments.

## Features

| | |
| --- | --- |
| **Workspace manager** | `sfk new <task>` makes one folder per task: a git worktree of every repo in the stack, its own copy of the stack, a VS Code workspace and a Claude session rooted in it. One chat, many repos. |
| **Target manager** | Point each dependency at `local`, `dev` or `stage`, per service, and keep the choice across restarts. Set env vars for a local service without touching its repo. |
| **Environment manager** | Connection strings and secrets per environment live in the stack folder, never in a repo. The agent reads one value when it needs it, never the whole file. |
| **Resource manager** | Each workspace gets its own port window, Redis and other local resources, so parallel tasks never collide. |
| **Logs, traces, state** | Every service's state, health, console logs and traces are one command away for the agent, kept short enough to fit its context. |
| **Doctor** | `sfk doctor` checks the tools, the stack config and every external system: DNS, TCP and a real login to SQL Server, Postgres, RabbitMQ, Service Bus and Redis. |
| **stackfork band** | A strip above the Claude Code prompt to create, open and switch workspaces without leaving the chat. |
| **Agent-native** | Ships a Claude Code skill, so the agent picks the right command on its own: no prompts to memorize. Every command also speaks `--json`. |

## Made for

- **Legacy systems** with many dependencies and long-lived environments.
- **Microservices** that only make sense when several run together.
- **Mixed environments**: one dependency local, the rest on dev, switched in a second.
- **Parallel work**: one isolated workspace per task, side by side, no port clashes.
- **No Docker**: services run as plain processes, the way you run them from your IDE.
- **Your own agentic SDLC**: a scriptable base (`--json` on every command) for the orchestrators you build on top.

## How it works

A **stack** is a folder of config files that lists your repos, their services and the external systems they
use. stackfork generates an [Aspire](https://aspire.dev) AppHost from it: one workspace, one Aspire. Your
product repos stay as they are; teammates keep running them from their IDE without stackfork.

```
my.stack/
  stack.jsonc       repos, hooks, workspace rules
  services.jsonc    services, their dependencies and targets
  externals.jsonc   databases, brokers, deployed services per environment
  secrets.jsonc     connection strings and keys (never committed)
```

**Main** is the stack over your main checkouts on its usual ports. A **workspace** is a fork of it for one
task, under `.workspaces/<id>/`, on its own window of ports.

## Quick start

Needs Node 22.13+, the .NET 11 SDK, Aspire CLI 17 and git. macOS, Linux or Windows (with Git for Windows).

```sh
npm i -g stackfork                      # gives you `stackfork` and its short name `sfk`

git clone https://github.com/dvkravchuk/stackfork.git
stackfork/samples/setup.sh ~/demo       # three small sample repos and a stack
sfk stacks add ~/demo/Sample.Stack --name sample
sfk doctor
```

Fork it for a task and run it:

```sh
$ sfk new 101-demo
101-demo: ports 23000-23099
api, quotes, web: worktrees at origin/main

$ sfk up 101-demo
$ sfk ls 101-demo
RESOURCE     STATE       HEALTH     REPO    CHECK    URLS / TARGETS
api          Running     Healthy    api     /health  http://localhost:23011/  quotes=local log-level=quiet
quotes       NotStarted             quotes  /health
redis-local  Running                        none     tcp://localhost:23012
web          Running     Healthy    web     /        http://localhost:23000/

$ sfk targets 101-demo api.quotes=dev   # api now talks to quotes on dev
$ sfk open 101-demo --claude            # Claude Code, rooted in the workspace
```

Next: [what a stack is made of](https://dvkravchuk.github.io/stackfork/docs/configure/) and
[running it day to day](https://dvkravchuk.github.io/stackfork/docs/run/).

## In this repo

| Path | What |
| --- | --- |
| `cli/` | the `stackfork` CLI (npm), its web UI (`sfk ui`) and the Claude Code skill |
| `src/Stackfork.Hosting/` | the .NET library a stack's AppHost references |
| `integrations/claude-code/` | the stackfork band for Claude Code |
| `samples/` | `Sample.Stack` and three small repos to try it on |
| `docs/` | the docs site |
| [`REFERENCE.md`](REFERENCE.md) | every command, file and `--json` field |

## Develop

```sh
cd cli && npm i && npm run build && node dist/cli.js --help
npm test                                 # CLI end to end, in a fake HOME
dotnet test src/Stackfork.Hosting.Tests
```

## License

[MIT](LICENSE)
