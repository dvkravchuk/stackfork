<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/public/logo-dark.svg">
    <img src="docs/public/logo.svg" height="36" align="absmiddle" alt="">
  </picture>
  stackfork
</h1>

### An AI-native development environment

**Give your coding agent your whole system, not one repo.** stackfork runs every service of your stack locally,
forks it per task into isolated worktrees and ports, and hands the agent the controls: start and stop
services, switch a dependency between local and dev, read logs and traces, check what's reachable.

Works with **Claude Code**, Codex, GitHub Copilot, Cursor, Gemini CLI
[and more](https://dvkravchuk.github.io/stackfork/docs/agents/).

[![CI](https://github.com/dvkravchuk/stackfork/actions/workflows/ci.yml/badge.svg)](https://github.com/dvkravchuk/stackfork/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![macOS | Linux | Windows](https://img.shields.io/badge/os-macOS%20%7C%20Linux%20%7C%20Windows-lightgrey)
![Built on Aspire](https://img.shields.io/badge/built%20on-Aspire-512bd4)

[Docs](https://dvkravchuk.github.io/stackfork/) · [Why](#why) · [Compared with](#compared-with) · [Features](#features) · [See it work](#see-it-work) · [Web UI](#web-ui) · [Quick start](#quick-start) · [Reference](REFERENCE.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/readme-hero-dark.svg">
  <img src="docs/public/readme-hero-light.svg" width="100%" alt="Claude Code, other coding agents and the web UI drive stackfork, which gives each task a workspace with worktrees of every repo, its services, targets per dependency, secrets and env vars, and logs and traces.">
</picture>

## Why

Real systems are rarely one repo. A feature touches an API, a worker, a web client and a shared library;
each runs with its own profile, and you want *this* service local while the other five point at dev.
Two tasks at once means two copies of everything, fighting over the same ports.

An agent in that world works half blind: it edits code in one checkout, and you copy logs from another
window into the chat. stackfork closes that gap. The agent works inside the same environment your code
runs in, with direct access to the services, their logs and traces, and the switches between environments.

| | |
| --- | --- |
| **Agent-native** | The agent runs it through a skill that ships with stackfork. No prompts to memorize. |
| **Every repo, per task** | One workspace holds a worktree of every repo. One chat, many repos. |
| **Local, dev or stage** | Run one dependency locally while the rest stay on dev, per service. |
| **Processes or containers** | Run each service as a plain process or as a container, and mix both in one stack. Docker is needed only for the containers. |

### Made for

- **Legacy systems** with many dependencies and long-lived environments.
- **Microservices** that only make sense when several run together.
- **Mixed environments**: one dependency local, the rest on dev, switched in a second.
- **Parallel work**: one isolated workspace per task, side by side, no port clashes.
- **Processes or containers**: run each service as a plain process or as a container, and mix both in one stack. Docker is needed only for the containers.
- **Your own agentic SDLC**: a scriptable base (`--json` on every command) for the orchestrators you build on top.

## Compared with

stackfork builds on Aspire and sits next to the tools you may already use. It solves one problem: a multi-repo system,
run locally once per task, with an agent at the controls. If one repo holds your whole app, a git worktree and
`aspire start --isolated` may be all you need.

|  | stackfork | Plain Aspire | Docker Compose | Devcontainers |
| --- | --- | --- | --- | --- |
| **Runs services as** | **processes or containers** | processes or containers | containers | one container |
| **Several repos at once** | **yes, one stack over many** | by paths in code | by build contexts | usually one |
| **A copy per task** | **one command: worktrees, ports, stack** | a worktree plus `--isolated` | by hand | one per container |
| **Port isolation** | **automatic, a range per task** | random ports with `--isolated` | by hand | inside the container |
| **One dependency local, rest on dev** | **yes, switched live** | code you write | edit env files | edit env files |
| **Secrets** | **one file outside the repos** | user secrets | `.env` files | env and mounts |
| **Agent controls** | **skill, guardrails, `--json`** | skills and MCP for an AppHost | none | none |
| **Docker** | **only for containers** | only for containers | required | required |

More, including Tilt, Skaffold and worktree scripts, and when to pick each: [Comparison](https://dvkravchuk.github.io/stackfork/docs/help/comparison/).

## Features

| | |
| --- | --- |
| **Workspace manager** | One folder per task: a git worktree of every repo in the stack, its own copy of the stack, a VS Code workspace and a Claude session rooted in it. One chat, many repos. |
| **Target manager** | Point each dependency at `local`, `dev` or `stage`, per service, and keep the choice across restarts. Set env vars for a local service without touching its repo. |
| **Environment manager** | Databases, brokers and deployed services are defined once in `externals.jsonc`, with their `local`, `dev` and `stage` variants; each service picks one through its targets. |
| **Secret manager** | Secrets live in the stack's `secrets.jsonc`, never in a product repo and never committed (`personal.jsonc` holds your non-secret personal values). The agent sees external systems without their secrets and asks for exactly one value when it needs it. Inside a workspace it can't read `secrets.jsonc` whole, and Doctor never prints a secret. |
| **Resource manager** | Each workspace gets its own port window, Redis and other local resources, so parallel tasks never collide. |
| **Logs, traces, state** | Every service's state, health, console logs and traces are one command away for the agent, kept short enough to fit its context. |
| **Doctor** | Checks the tools, the stack config and every external system: DNS, TCP and a real login to SQL Server, Postgres, RabbitMQ, Service Bus and Redis. |
| **Web UI** | `sfk ui` opens a local page: workspaces, services and targets, the stack config as a form, and Doctor. |
| **stackfork band** | A strip above the Claude Code prompt to create, open and switch workspaces without leaving the chat. |
| **Agent-native** | Ships an agent skill, so the agent knows what to do on its own: a Claude Code plugin with the band, and the same skill for Codex and other skill-aware agents. Every command also speaks `--json`. |
| **Stack from your repos** | Say "set up stackfork for these repos": the `stackfork-init` skill reads them (.NET, Node, Vite, Angular, Python, Rust and their config files), asks what the code can't tell and writes the stack's files. |

## See it work

You talk to the agent and see the result in the web UI. Four moments from the sample stack:

**"Start task 142 in a new workspace."**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/ui/flow-new-workspace-dark.png">
  <img src="docs/public/ui/flow-new-workspace-light.png" width="100%" alt="Workspace 142-quote-filter in the web UI: stopped, ports 41300-41399, a detached worktree of api, quotes and web, with Up and Remove buttons.">
</picture>

**"Point api at the quotes service on dev."** Only `api` restarts:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/ui/flow-points-at-dark.png">
  <img src="docs/public/ui/flow-points-at-light.png" width="640" alt="The Points at panel of api in the web UI: log-level on quiet, and quotes on dev, marked switched in 101-demo.">
</picture>

**"The quote on the web page looks wrong. Find out why."**

> **Agent:** `api` takes its quotes from dev, and dev answers `/quote` with an HTML page, not a quote. The local
> `quotes` service answers correctly; point `api` back at it?

**"Is the dev quotes service reachable?"** It answers 200, and its key stays hidden.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/ui/flow-ext-dark.png">
  <img src="docs/public/ui/flow-ext-light.png" width="300" alt="dev-quotes in the web UI: https://example.com/ answers 200 on its health check; its API key is masked, and Copy puts it on the clipboard without showing it.">
</picture>

<details>
<summary>What the agent can't do</summary>

Inside a workspace, Claude Code gets guardrails: edits to your main checkouts and to the stack are blocked,
a hook asks for a branch before the first edit, and `secrets.jsonc` can't be read whole. `sfk stacks add` and
`sfk stacks rm` refuse inside a Claude session; you run them yourself.

</details>

## Web UI

`sfk ui` opens a local page on 127.0.0.1 for what you'd rather do by hand.
Switch a dependency's target, start and stop services, edit the stack as a form, see what Doctor found.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/ui/services-dark.png">
  <img src="docs/public/ui/services-light.png" width="100%" alt="The Services tab of workspace 101-demo in the web UI: four services running and healthy, api selected, and its dependency quotes switched to dev in this workspace.">
</picture>

<table>
<tr>
<td width="50%">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/ui/workspaces-dark.png">
  <img src="docs/public/ui/workspaces-light.png" alt="The Workspaces page: main stopped, 101-demo running with 4 of 4 services, its repos and buttons for Claude, Dashboard, Down and Remove.">
</picture>
<p align="center"><b>Workspaces</b>: every task's state, apps and repos</p>
</td>
<td width="50%">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/ui/config-dark.png">
  <img src="docs/public/ui/config-light.png" alt="The Config page: the api service of services.jsonc as a form, with its project, ports, health check and its dependencies.">
</picture>
<p align="center"><b>Config</b>: the stack files as a form, checked before saving</p>
</td>
</tr>
</table>

<details>
<summary>Health: modules, tools and external systems</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/ui/health-dark.png">
  <img src="docs/public/ui/health-light.png" width="100%" alt="The Health page: no problems, modules ready, and the tools git and dotnet with their versions.">
</picture>

</details>

## stackfork band

In Claude Code, the band sits right above the prompt: the workspace you are in, its state, its apps and what
Doctor found, one click away.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/band/band-apps-dark.png">
  <img src="docs/public/band/band-apps-light.png" width="100%" alt="The stackfork band above the Claude Code prompt: workspace 101-demo, 2 of 3 apps running, with its apps listed: Aspire UI, web, api (unhealthy, with Restart) and quotes (not started, with Start).">
</picture>

<details>
<summary>The Workspaces pane: every workspace of the stack as one row</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/band/band-pane-dark.png">
  <img src="docs/public/band/band-pane-light.png" width="100%" alt="The Workspaces pane: main, 101-demo running with its apps, 102-quote-cache whose last start failed, and 103-price-rounding.">
</picture>

</details>

## How it works

A **stack** is a folder of config files that lists your repos, their services and the external systems they
use. stackfork generates an [Aspire](https://aspire.dev) AppHost from it: one workspace, one Aspire. Run each
service as a plain process or as a container, and mix both in one stack; Docker is needed only for the
containers. Your product repos stay as they are; teammates keep running them from their IDE without stackfork.

**Any language.** If it runs as a process or a container, stackfork runs it: ports isolated per workspace, logs
and status for the agent. .NET, Node (TypeScript, React, Angular) and Python use Aspire's own integrations;
Rust, Go, Java and the rest run as a plain command (`cargo run`, `go run`, ...) or a container. Traces and metrics
show up for services that send OpenTelemetry. The samples cover seven of them as examples: see
[Languages](https://dvkravchuk.github.io/stackfork/docs/languages/).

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
npm i -g stackfork                                   # the CLI: `stackfork`, or `sfk` for short
claude plugin marketplace add dvkravchuk/stackfork   # the skill and the band for Claude Code
claude plugin install stackfork@stackfork
sfk stacks add ~/my.stack --name my                  # register your stack
sfk ui                                               # the web UI
```

> [!IMPORTANT]
> **Start your agent in the workspace folder.** Open it with `<root>/.workspaces/<id>/` as its working folder
> (`sfk open <id> --claude` does this for Claude Code), not a repo inside it or a main checkout. `sfk` finds the
> workspace from the folder it runs in, and Claude Code loads the workspace rules from there. Agents that sandbox
> shell commands (Codex, Cursor) must let `sfk` and `git` run outside the sandbox: see
> [Agents](https://dvkravchuk.github.io/stackfork/docs/agents/#start-the-agent-in-the-workspace-folder).

No stack yet? Ask your agent to "set up stackfork for these repos". Other agents:
[Codex, Copilot and more](https://dvkravchuk.github.io/stackfork/docs/agents/).

<details>
<summary>Try it on the sample stack first</summary>

```sh
git clone https://github.com/dvkravchuk/stackfork.git
stackfork/samples/setup.sh ~/demo                    # small sample repos and two stacks
sfk stacks add ~/demo/Sample.Stack --name sample
```

Then ask your agent to "start task 101 in a new workspace".

</details>

Next: [what a stack is made of](https://dvkravchuk.github.io/stackfork/docs/configure/) and
[running it day to day](https://dvkravchuk.github.io/stackfork/docs/run/).

## In this repo

| Path | What |
| --- | --- |
| `cli/` | the `stackfork` CLI (npm), its web UI (`sfk ui`) and the Claude Code skill |
| `src/Stackfork.Hosting/` | the .NET library a stack's AppHost references |
| `integrations/claude-code/` | the Claude Code plugin: the stackfork band, and the skills from `cli/skills` |
| `samples/` | two example stacks: `Sample.Stack` (.NET) and `Polyglot.Stack` (React, Angular, TypeScript, Python, Rust, Node and .NET side by side) |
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

Claude is a trademark of Anthropic; Codex, GitHub Copilot, Cursor and Gemini CLI are trademarks of their respective
owners. stackfork is not affiliated with or endorsed by them.
