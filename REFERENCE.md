# stackfork reference

The contract: every command, file and `--json` field. For an overview, see [README.md](README.md) and the [docs](https://dvkravchuk.github.io/stackfork/).

One isolated workspace per task: git worktrees of every repo of a stack, its own copy of the stack's Aspire
AppHost on its own ports, a VS Code workspace and Claude sessions rooted in it. No Docker, no edits to product repos.
Runs on macOS, Linux and Windows: the CLI is TypeScript on Node (>= 22.13), plus the OS's own tools, with a per-OS
branch only where the OS differs (noted below).

## Install

```sh
npm i -g stackfork        # or: pnpm add -g stackfork, yarn global add stackfork, bun add -g stackfork
stackfork --help          # sfk is the same command
```

npm puts both `stackfork` and `sfk` on PATH (on Windows as `.cmd` shims). If another program already owns `sfk`,
`stackfork` still works. Try it without installing: `npx stackfork --help`. Make workspaces with the installed
one: `npx stackfork new` would point the workspace's Claude hooks into npm's npx cache, which npm clears (it warns).

Development, from this repo:

```sh
cd cli && npm i && npm run build && node dist/cli.js --help
```

- **stackfork** (this repo): the `stackfork` CLI and its Claude hooks, the `Stackfork.Hosting` library an
  AppHost references, and two sample stacks over small repos: `samples/Sample.Stack` (.NET and Redis) and
  `samples/Polyglot.Stack` (React, Angular, TypeScript, Python, Rust, Node and .NET).
- **A stack**: a folder of config files, `stack.jsonc`, `services.jsonc` and `externals.jsonc`; stackfork generates its Aspire AppHost. It runs
  as **main** from its own folder, or as a **workspace stack** from a disposable snapshot that `stackfork up`
  makes. stackfork was built for a private stack; `samples/Sample.Stack` is the public one.
- **Main** = the original stack on its original ports over the main checkouts: the user's primary task.
  Workspaces are for secondary tasks. Commands outside a workspace work against main.

## Layout

`<root>` is the stack's `root` (`..` of the stack folder by default); the main checkouts and
`.workspaces` live there. `~` is the user's home on every OS
(`%USERPROFILE%` on Windows). Paths below use `/`; on Windows they are the same paths with `\`.

```
<root>/stackfork/                          this repo
  cli/                                     the npm package `stackfork` (bin: stackfork, sfk -> dist/cli.js)
    src/cli.ts                             options, dispatch, usage
    src/core.ts                            paths, stacks, registry and its lock
    src/workspaces.ts                      new, up, down, ls, url, path, open, rm, gc, snapshot mirror
    src/ext.ts                             ext, doctor, connection string parsing
    src/agent.ts                           Claude settings and the stackfork hook commands
    src/output.ts, src/proc.ts             JSON helpers; processes and path helpers
    skills/stackfork/, skills/stackfork-init/   the agent skills that ship in the package (see Agent skills)
  src/Stackfork.Hosting/                   the library a stack's AppHost references (AddStack)
  samples/                                 Sample.Stack (config files) and its repos
  tests/run.zsh                            end-to-end test of the CLI (see Tests)

<root>/.workspaces/<id>/                   one workspace
  workspace.json                           written by `stackfork new`
  .claude/settings.local.json              with "agent": "claude" only, generated per OS: STACKFORK_WS, deny rules, hooks (Workspace rules)
  <id>.code-workspace
  repos/<Folder>/                          git worktree per repo of the stack

~/.stackfork/                              %LOCALAPPDATA%\stackfork on Windows
  config.json                              stacks, default, port pool (see Stacks and config)
  registry.json                            port window per workspace
  registry.lock                            held while registry.json is read-modify-written
  live.json, live.lock, live.pids          written by ls --follow (one per machine)
  doctor.json, doctor.lock                 written by doctor --follow (one per machine)
  run/<id>/                                snapshot of the stack folder the workspace stack runs from
  run/<id>/hooks.done                      "when" of each hook whose "up" ran; the AppHost writes it, rm reads it
```

## Stacks and config

A stack is a folder with `stack.jsonc`. The machine's `~/.stackfork/config.json` registers stacks by name
(`$STACKFORK_HOME` moves `~/.stackfork` elsewhere):

```json
{ "stacks": { "sample": "~/demo/Sample.Stack" }, "default": "sample",
  "ports": { "start": 23000, "windowSize": 100, "maxWindows": 70 },
  "open": { "code": "code \"$STACKFORK_CODE_WORKSPACE\"" },
  "agent": "claude" }
```

`open.<name>`: a command `stackfork open` runs for the workspace (see `open` below). `agent`: `"claude"` makes
`new` write `.claude/settings.local.json` and `open` start a Claude session; without it neither happens.

`stackfork stacks add <folder> [--name <s>]` registers one (the name defaults to the folder's, lowercased; the
first becomes the default) and links the package's skills and each of the stack's `skills` folders into `~/.claude/skills` (a symlink, a
junction on Windows, else a copy); `stackfork stacks rm <s>` unregisters it and removes the stack's links, leaving its
workspaces to `stackfork rm`; `stackfork stacks` lists them. The port pool is one per machine. A workspace id is
unique on the machine; `registry.json` records each workspace's stack, and every command on a workspace uses
that stack. `new`, `doctor`, `ext`, `check`, `gc` and main take `--stack <name|folder>`, else `$STACKFORK_STACK`, else the
stack of the workspace, stack folder or root the current folder is in, else the default; `ls --stack` filters,
`gc` and `doctor` without it go through every stack. `check` and `doctor` also take a stack folder that isn't
registered, under its folder's name lowercased, for that run only (a new stack, checked before `stacks add`).

The CLI's sections of `stack.jsonc` (relative paths from the stack folder; an unknown key fails, naming it):

| Key | Meaning | Default |
|---|---|---|
| `name` | shown in messages and the dashboard title | required |
| `root` | folder of the main checkouts; `.workspaces` lives there | `..` |
| `appHost` | your own AppHost folder in the stack, for a stack that needs its own C#. Leave it out and stackfork generates the AppHost: main's in `~/.stackfork/apphosts/<stack>/AppHost/`, a workspace's in its snapshot, each with the stack's own `nuget.config`, else one that restores from nuget.org alone so the machine's private feeds never take part | generated |
| `repos[]` | `folder`, `base`, `copy` (files and folders from the main checkout, copied copy-on-write: `cp -c -R` on macOS, `cp -R --reflink=auto` on Linux, else a plain copy; one main lacks is skipped with a warning), `setup` (commands run in the worktree after the copy) | `[]` |
| `workspace.idPattern` | regex every workspace id matches; `main` never does, and whatever the regex, an id is letters, digits, `.`, `_` and `-`, starting with a letter or digit | `^[a-z0-9][a-z0-9-]*$` |
| `workspace.idMax` | longest id | 24 |
| `vpn` | VPN name doctor checks (the only place the VPN shows) | no row |
| `tools` | tools doctor checks besides `git`, `aspire`, `dotnet` (C# AppHost or a `project` service), `yarn` and `npm` (a `yarn` or `npm` service), `python3` (`python` on Windows; a `python` service) and each `command` service's command | `[]` |
| `snapshot.skip` | paths the snapshot also leaves out, besides `secrets.jsonc`, `personal.jsonc` and build output | `[]` |
| `rm.disposable` | names (`*` and `?`) `rm` deletes without asking, besides the generic build output, package and IDE names | `[]` |
| `rm.archive` | names (`*` and `?`) in the workspace folder `rm` takes as its own and copies to `~/.stackfork/archive/<id>/<UTC timestamp>/` first | `[]` |
| `doctor.required` | local external systems that are FAIL, not `off`, when down | `[]` |
| `hooks[].rm` | cleanup command of a hook (below) | none |
| `skills[]` | skill folders `stacks add` links | `[]` |

A hook's `when` and `up` belong to Stackfork.Hosting; the CLI skips them, and `stackfork check`
has the library check them (below). `switches` is gone from `stack.jsonc`: a file that still has it fails, saying it
moved to `externals.jsonc` (shared systems) or a service's `uses.envByTarget`. A workspace window's
proxyless ports start past the largest `workspacePorts` offset in `services.jsonc` (10 without that file).

### Hooks and setup

`"hooks": [{"when": ..., "up": ..., "rm": <command>}]` and `repos[].setup: [<command>...]`: shell commands stackfork runs for a
workspace; a hook's `up` runs in main too, with `{workspace}` and `STACKFORK_ID` empty. The AppHost runs a hook's `up` before the first resource that uses its `when` target
starts, and adds the `when` to the snapshot's `hooks.done` just before it runs (a failed `up` too: the resource
starts anyway and may make what `rm` cleans up). A hook's `rm` runs only when
its `when` is in `hooks.done`, so a workspace that never used that target never cleans it up: `stackfork rm`
runs them after it stops the stack and removes the worktrees, before it deletes the snapshot and the folder;
`stackfork gc` runs them for each registry entry it drops; while that stack is running, or when `aspire ps`
fails, it keeps the entry, so a later `gc` runs them. `up`'s mirror leaves `hooks.done` alone. A repo's `setup` commands run in `stackfork new`,
in its worktree, after its `copy` entries.

One runner does both. Each command runs as `sh -c <command>`, in order, with a 120 s limit: `rm` hooks in the
snapshot `~/.stackfork/run/<id>/` (the stack's files, `tools/` too), `setup` in the worktree. On Windows `sh` is the one from
Git for Windows (`<git>\cmd\git.exe` gives `<git>\bin\sh.exe`); without it the commands are skipped with a
warning. Commands are always sh syntax and name tools from PATH, not absolute paths.

Tokens in the text:

| Token | Becomes |
|---|---|
| `{workspace}` | the workspace id |
| `{-workspace}` | `-<id>` |
| `{-ws}` | `-ws-<id>` with every `-` in the id replaced by `_` |
| `{cfg:<Path:To:Key>}` | that value from the stack's `secrets.jsonc` or `personal.jsonc` (keys in any case); when it is missing, the command is skipped with `warning: <what> skipped (no <key> in <file>): <command>` |

Variables:

| Variable | Value |
|---|---|
| `STACKFORK_ID` | the workspace id |
| `STACKFORK_STACK` | the stack's name in `config.json` |
| `STACKFORK_ROOT` | the workspace folder (a hook's `up` in main: the repos folder) |
| `STACKFORK_PORT_START` | the start of its port window |
| `STACKFORK_APPHOST_DIR` | the snapshot's AppHost folder, when it exists; a generated AppHost isn't in the stack folder |
| `STACKFORK_SECRETS` | the stack's `secrets.jsonc` |
| `STACKFORK_PERSONAL` | the stack's `personal.jsonc` |
| `STACKFORK_STACK_DIR` | a hook's `up` only: the stack folder (the snapshot in a workspace) |

A command that fails or times out prints its output and `warning: rm hook failed (exit <n>): <command>`
(`<Folder> setup failed` for setup); the rest of the commands and the operation go on. A command that
succeeds prints nothing. Ctrl+C during `setup` rolls `new` back like any other step.

A hook is a pair: what a workspace needs on a shared system, and its cleanup. A RabbitMQ vhost per workspace:

```jsonc
"hooks": [
  { "when": "rabbitmq=local",
    "up": "[ -z \"{workspace}\" ] || rabbitmqctl add_vhost \"{workspace}\"",
    "rm": "rabbitmqctl delete_vhost \"{workspace}\"" }
]
```

### Secrets and personal values

Two gitignored files at the root of the stack. `secrets.jsonc` holds `ConnectionStrings` and `Secrets`; a workspace's
sessions have Read denied on it, which covers file tools and plain shell reads but is no hard boundary: `sfk ext --reveal`
stays available. `personal.jsonc` holds `Personal` and `Services` overrides and is loaded after it, so it wins.
`secrets.example.jsonc` in git can list the names without values.

## Workspace id

`workspace.idPattern` and `workspace.idMax` of the stack (`^[a-z0-9][a-z0-9-]*$` and 24 by default); `main` is
never an id. stackfork creates no branches: worktrees start on a detached HEAD, and the agent names its branch.

## workspace.json

```json
{
  "id": "34500-ehr",
  "created": "2026-10-26T18:00:00Z",
  "root": "<root>/.workspaces/34500-ehr",
  "stack": "~/.stackfork/run/34500-ehr",
  "repos": {
    "api": { "folder": "api", "base": "development", "path": "repos/api" }
  }
}
```

Repos are keyed by folder; a reader takes each value's `folder`, so older files with repos under a repo key still
read. The port window lives in `registry.json` only; when an entry has none, `rm` takes the `Workspace:PortStart`
that `up` wrote into the snapshot.

## registry.json

```json
{ "workspaces": { "34500-ehr": { "root": "...", "portStart": 23000, "created": "..." } } }
```

Port windows: `23000 + 100*k` for the smallest free `k` (0..69). Every read-modify-write of
`registry.json` holds an exclusive lock on `registry.lock`.

## Ports

| Who | Ports |
|---|---|
| main | the `ports` in `services.jsonc`; pin Aspire's free-port range (main's `ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE`) below the pool so it never lands in a window (`doctor` checks) |
| workspace | `portStart + workspacePorts[ep]` for the endpoints `services.jsonc` pins; everything else from `portStart + <largest offset + 1>` to the window's end (Aspire allocates via `ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE`) |

Aspire allocates every endpoint when the AppHost starts, before any explicit-start resource runs, so a
resource can always resolve a neighbour's URL. A `sharedPorts` service keeps main's ports in every stack
(for ports hardcoded in product code), so only one stack at a time can run it; a second one fails to bind.

## appsettings.Workspace.json (the contract with Stackfork.Hosting)

`stackfork up` writes it into the snapshot's AppHost folder (all paths absolute in the real file).
The stack loads it, then loads the original secrets file named by `Workspace:LocalSettings` (no copy, no
symlink), then loads it again so workspace values win. Without `Workspace:Name` the stack behaves
exactly as main.

```json
{
  "Workspace": {
    "Contract": 3,
    "Name": "34500-ehr",
    "PortStart": 23000,
    "ReposRoot": "<root>/.workspaces/34500-ehr/repos",
    "Secrets": "<stack>/secrets.jsonc",
    "Personal": "<stack>/personal.jsonc",
    "Targets": "<root>/.workspaces/34500-ehr/targets.json"
  },
  "ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE": "23010-23099"
}
```

`Workspace:Targets` names the file of targets chosen with `sfk targets`; main's start passes its file
(`~/.stackfork/targets/<stack>.json`) in `STACKFORK_TARGETS`. The stack starts each dependency on its chosen
target, or on its default when the file has none or names no target of it, and saves a dashboard switch there.

`Contract` goes up on an incompatible change. Stackfork.Hosting reads Contracts 3 and 4; the CLI writes 3 for a
workspace and 4 for a cloud session. An older file (no `Contract`, or a lower one) fails with a hint to
run `sfk up <id>`; a newer one fails with a hint to update `Stackfork.Hosting`.

Contract 4 adds `Workspace:Ports`: `window` (a workspace, as above) or `usual` (a named stack on main's ports and
repos: nothing moves, `workspaceArgs`, `workspaceEnv` and `STACKFORK_PORT_START` stay out, and only the
`{workspace}` tokens and the dashboard title change), and `Workspace:Mode`: `cloud` (see Cloud mode). The stack
reads the file next to its AppHost, or the one `STACKFORK_WORKSPACE` names.

In workspace mode the stack:

- runs every resource from `Workspace:ReposRoot` and refuses a path outside it (in both modes, a
  modeled project missing from its checkout is left out of the stack, with a line in the AppHost log);
- gives endpoints window ports (see Ports) and makes apps that hardcode a port listen on the assigned
  one (env/args only, never a product-repo edit); a container (`image`, `dockerfile`) gets a window port on the host and keeps
  its `containerPorts` port inside;
- replaces `{workspace}` in `externals.jsonc` and `services.jsonc` templates with `Workspace:Name`, `{-workspace}`
  with `-<Workspace:Name>` and `{-ws}` with `-ws-<Workspace:Name>` with every `-` in the name replaced by `_` (all
  empty in main), so `rabbitmq://localhost/{workspace}` is the workspace's vhost and main's `/`, and
  `team{-workspace}` is the topic prefix `team-<id>` and main's `team`; `team{-ws}` gives `team-ws-a_b` for
  workspace `a-b`;
- titles its dashboard `<name> · <Workspace:Name>` (main: `<name> · main`), so browser tabs tell
  stacks apart.

## Cloud mode

For a cloud agent session (Claude Code on the web and the like), where each task already runs in a container of
its own. The mode is `STACKFORK_MODE` (`cloud` or `local`), else `"mode"` in config.json, else `cloud` when
`CLAUDE_CODE_REMOTE=true` with `CLAUDE_CODE_REMOTE_ENVIRONMENT_TYPE` set (a cloud environment; a session on the
user's own machine, Remote Control included, stays local). `sfk --version` and `sfk cloud` show it and where it comes from. Cloud mode only takes
features away; it never loosens what is the human's to run.

- **Stack:** no registration. `--stack` or `STACKFORK_STACK` (a name or a folder), else a registered stack, else the
  `stack.jsonc` in the current folder or one above it, else the one found up to two levels below it (a
  multi-repo session starts in the folder above its clones). Several found: error `no-stack`. Nothing is written.
- **Repos:** the main checkouts at `<root>/<folder>`. `up` fails with `missing-repos` for a clone the session lacks;
  `repos[].remote` (`owner/name`) finds a clone named after the repo instead, and `up` links it under the folder.
- **up / down:** main's, with no id (any other id: error `cloud`). `up` writes a Contract 4 file to
  `~/.stackfork/cloud/<stack>/appsettings.Workspace.json` (`Name` `cloud-<first 8 hex of sha256 of the session id>`,
  `Ports` `usual`, `Mode` `cloud`, `ReposRoot` the stack's root) and passes it in `STACKFORK_WORKSPACE`, so the clone
  stays clean, plus `ASPIRE_ALLOW_UNSECURED_TRANSPORT=true`; a generated AppHost gets its http profile first. With a
  container service it starts `dockerd` when Docker doesn't answer. The AppHost lists the hooks whose `up` ran in
  `hooks.done` next to that file; `down` runs their `rm` (with `STACKFORK_ID` the session name) and forgets them,
  unless `--keep`.
- **Secrets:** environment variables in .NET's form, over secrets.jsonc and personal.jsonc (both optional):
  `ConnectionStrings__<name>`, `Secrets__<name>`, `Personal__<key>`, `Services__<svc>__uses__<dep>__default`. The CLI
  (`ext`, `doctor`, `check`, `targets`, `{cfg:}`) reads the same tree. `sfk cloud env` prints the stack's variables
  (names; `--reveal`, human-only: values); `--write` writes them into secrets.jsonc (an agent whose secrets exist
  only during setup).
- **stack.jsonc `cloud`:** `targets` (`{"<dep>": "<target>"}` or `{"<service>.<dep>": "<target>"}`: defaults over
  secrets.jsonc and personal.jsonc, under a `Services__` variable), `skip` (services that don't start: the AppHost
  makes them explicit-start), `tools` (for `sfk cloud script`: an apt package, or a command when it has a space).
- **sfk cloud script:** the environment's setup script: the .NET SDK (allow `builds.dotnet.microsoft.com`), the
  Aspire CLI, stackfork, the stack's tools, `docker pull` of its images, a dev certificate for https services.
- **Refused** (error `cloud`): `new`, `rm`, `gc`, `open`, `sessions`, `heal`, `ui`, `ls --follow`,
  `doctor --follow`, `config secret`, `modules enable ports|sessions`. Modules `ports` and `sessions` are off.
- **doctor:** a `mode` and a `repos` row instead of the port rows and the hooks check; no VPN check and no
  secrets.jsonc requirement; a host it can't reach gets a hint about the session's network.
- **Hooks:** `require-branch` and `block-main-checkout` do nothing when Claude Code's own environment has
  `CLAUDE_CODE_REMOTE=true` and `CLAUDE_CODE_REMOTE_ENVIRONMENT_TYPE` (not `STACKFORK_MODE` or config.json, which an agent could change); `session-start`
  prints the stack, the session name, missing clones, whether it runs, and `sfk up`.

## CLI

Workspace resolution for commands that take `[<id>]`: the argument, else `$STACKFORK_WS`, else the cwd
under `<root>/.workspaces/<id>/`. A cwd inside `.workspaces/` that resolves to no workspace is
an error, never a silent fallback to main. When nothing resolves, only `url`, `path` and `aspire` use
main; `up`, `down` and `open` fail with `no workspace resolved`. `--ws main` (or `STACKFORK_WS=main`) picks
main explicitly for `url`, `path` and `aspire`. Workspace sessions get `STACKFORK_WS=<id>` from their
`.claude/settings.local.json`, so they never fall back to main. Every `aspire` call passes the AppHost folder as
`--apphost`: `<stack>/<appHost>` for main, `~/.stackfork/run/<id>/<appHost>` for a workspace.

| Command | What it does |
|---|---|
| `stackfork doctor [--stack <s>] [--only <parts>]` | for every stack (or the one named): checks the tools with `--version` (see `tools` above); `aspire doctor --format Json`, one `aspire-<check>` row each (the HTTPS dev certificate, the DCP connection, more than one aspire CLI installed; left out: the OS, the .NET SDK, the editor extension, and the container runtime unless a stack doctor checks has an `image` or `dockerfile` service (then `ok`, else `warn`, never FAIL); a newer Aspire CLI shows as `ok`, since moving up can break a stack; output that isn't JSON is one `skip` row); that main's `ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE` (the AppHost's `appsettings.json`, then `secrets.jsonc`) is clear of the workspace pool; the VPN, only when `stack.jsonc` names one: macOS `scutil --nc status "<vpn>"`, Linux `nmcli` (a `skip` row without NetworkManager), Windows `rasdial` / `Get-VpnConnection`; on Windows the port windows against `netsh interface ipv4 show excludedportrange protocol=tcp`; then every external system (see `stackfork ext`), in parallel, one line each with its name and host:port or URL, never a secret: TCP first (15 s to resolve the name, then 3 s to connect; unreachable = FAIL, except a local one not in `doctor.required`, which shows as `off`: a local broker is optional, and a stack's Redis runs only while the stack does), then a real login where the kind allows it — SQL Server (tedious; like SqlClient's `Encrypt=Optional` unless the string says otherwise), Postgres (pg), RabbitMQ (amqplib), Service Bus (a SAS token and one read of the topic list), Redis (RESP `AUTH` when there's a password, then `PING`) — a deployed service's health path (anonymous GET; 2xx is up, 401/403 is up with the path closed, anything else is FAIL), and TCP only for Cosmos, Storage, Mongo; any other host named by an http(s) URL in `secrets.jsonc`, `stack.jsonc`, `services.jsonc` or `externals.jsonc` gets a TCP check (a URL whose host is a token is skipped). A deployed service whose `{secret:}` is missing is FAIL with `missing Secrets:<name>` after its host check. Then the stack check (`stackfork check`, one FAIL line per error), and Stackfork.Hosting's version against the CLI's: the AppHost csproj's `PackageReference` (or the `<Version>` of the project a `ProjectReference` names; none is 1.0.0), else `packages."Stackfork.Hosting"` in `aspire.config.json`; a different major.minor is `warn`, since the two can then disagree on `stack.jsonc`. Each login has 20 s. A connection string that doesn't parse is reported as such, never with the parser's message (it can quote the password). `--only` takes parts joined by commas: `machine` (the tools, the Windows port ranges, aspire doctor and its container runtime row), `stack` (each stack's ports, Stackfork.Hosting, the check, hooks, modules), `net` (the VPN and the external systems); each row's `part` says which. Non-zero exit on any FAIL |
| `stackfork doctor --ext <name> [--stack <s>]` | only that external system's row (`part` `net`), checked now as `doctor` checks it: no VPN, host or other rows, no `--cached`. An unknown name is `not-found`; exit 1 when it fails. Without a readable `secrets.jsonc` the only row is the `local-settings` FAIL and the name is not looked up; with the targets module off the row is `off`, exit 0 |
| `stackfork doctor --cached\|--cached-only [--stack <s>] [--only <parts>]` | the same output, rows and exit as `doctor`, from `doctor.json` while a `doctor --follow` watcher keeps it (`doctor.lock` names a live process and the file's beat is under 30 s old) and has every part asked for without an error; with `--json` also `cached: true` and `at`, when the rows were checked (the oldest of the parts asked for). Otherwise it runs `doctor`; `--cached-only` instead gives no checks and `cached: false`. For UIs; to see the state right now, run `doctor` |
| `stackfork doctor --follow` | a watcher that keeps `~/.stackfork/doctor.json` current, for UIs: every stack's `doctor --json`, each part in its own `doctor --only` child, so it reads the stack files anew. `machine` every hour, `stack` every 15 min, `net` every 2 min (30 s while a system fails); `stack` and `net` within a second of a change to a `.json` or `.jsonc` file in a stack folder, `stack` on a `config.json` or `registry.json` change, `net` 3 s after a network interface or address comes or goes (a VPN going up or down). Rewritten after each probe and at least every 10 s (a file older than 30 s has no watcher). One per machine: `doctor.lock` holds its pid, and a second one exits at once naming it. Runs until killed (SIGTERM, SIGINT, or its parent gone), then removes the lock |
| `stackfork ext [<name>] [--reveal\|--copy]`, `stackfork ext --secrets [--reveal]` | every external system of the stack: each `ConnectionStrings` entry of its `secrets.jsonc` (kind from its format: sql, postgres, rabbitmq, service-bus, redis, cosmos, storage, mongo) and each deployed service in `externals.jsonc` (an environment whose `url` is http(s); one without is skipped, its host covered by `ConnectionStrings`, and `env`, the consumers' default variables, is no environment), named `<env>-<svc>`, whose `{secret:<name>}` references (the only token expanded there) come from `Secrets` in `secrets.jsonc`; a missing one shows as `missing Secrets:<name>`, never as an empty key. The list has name, kind and address, and with `--reveal` each one's API key or connection string too, plus each `Secrets` entry nothing references, as `Secrets:<name>` (kind `secret`). `--secrets` lists every `Secrets` entry instead, referenced or not, as `Secrets:<name>`, values only with `--reveal`; `Secrets:<name>` reads any one of them. With a name: address, URL, health path, and the API key or connection string (or value) — hidden unless `--reveal` (anything printed can end up in an agent's transcript); `--copy` puts it on the clipboard (`pbcopy`, `clip`, `wl-copy` under Wayland, else `xclip`) instead of printing it |
| `stackfork check [<id\|main>] [--explain <service>]` | the whole `stack.jsonc` of main, or of a workspace's snapshot (`~/.stackfork/run/<id>/`), with `services.jsonc`, `externals.jsonc` and `secrets.jsonc`: the CLI checks its own sections, that each hook's `when` is unique and that each `project`, `yarn`, `npm`, `python`, `dockerfile` and `cwd` path starts with a `repos[].folder` (doctor does too); the rest Stackfork.Hosting checks in check mode (`src/Stackfork.Hosting/README.md`), through a file-based app per stack (`dotnet run --file ~/.stackfork/check/<stack>/check.cs`) on the library the AppHost references, restored through the `nuget.config` nearest the AppHost, so no AppHost is built and a C# and a TypeScript AppHost are checked alike. Errors, then warnings: a `{secret:}`, `{cs:}` or `{cfg:}` the settings lack, a secret nothing references. `--explain` lists where each variable of the service comes from (`Quotes:Url: uses.quotes → local (default) → {url} → {quotes.url} → ...`), as templates, never values. Exit 1 on an error; without a Stackfork.Hosting reference only the CLI's part runs, with a warning |
| `stackfork new <id> [--base <Folder>=<branch>]...` | validates id (the stack's `workspace.idPattern`) and `--base` (a repo folder, any case), checks that every main checkout is a git checkout, checks the tools doctor checks (warns; no network checks), allocates the port window, creates the workspace folder, fetches every repo of the stack, then for each repo: on Windows sets `core.longpaths=true` in its git config (shared by the main checkout and its worktrees), adds a detached worktree at `origin/<base>` (no branch), copies the `copy` entries, runs the repo's `setup` commands (see Hooks and setup). Then it writes `.claude/settings.local.json` (with `"agent": "claude"`), `<id>.code-workspace` and `workspace.json`. A failure or Ctrl+C rolls back what was made |
| `stackfork up [<id\|main>] [--dry-run] [--expect <plan>]` | `up main` runs `aspire start` on main's own AppHost, no snapshot, not `--isolated`. A workspace: copies the stack folder to `~/.stackfork/run/<id>/` itself (mirror: deletes what the original no longer has; skips `.git`, `bin`, `obj`, `node_modules`, `.aspire`, `.vs`, `appsettings.Workspace.json` at any depth, `secrets.jsonc`, `personal.jsonc`, `hooks.done` and the stack's `snapshot.skip` on both sides, so the snapshot keeps its own build output and hook record), writes `appsettings.Workspace.json`, runs `aspire start --isolated` and prints the dashboard URL and a line per app. Already running: prints the URL and changes nothing (`down` first to pick up stack changes) |
| `stackfork down [<id\|main>] [--dry-run] [--expect <plan>]` | `aspire stop` for that snapshot, or for main's AppHost; exits 1 when it fails (aspire's own code is in the `--json` data) |
| `stackfork up\|down\|rm ... --dry-run` | what the command would do, in order, and a `plan` hash of it; writes, starts, stops and runs nothing (no hooks, no progress events). It fails as the command would (`not-found`, `bad-stack`, `aspire-failed`, `invalid-id`, `usage`). `up` lists the `.claude/settings.local.json` rewrite (when one is due), the snapshot mirror, the ports, the `aspire start` command and the hooks with the services whose dependency starts on the hook's target (from `targets.json` and the defaults, as StackHooks does; commands as templates); a hook runs before such a service starts, so at `up` only for the `autoStart` ones (`atStart`), else when one of them is started. `down` lists the stop and, as notes, what the hooks in `hooks.done` made, which stays until `rm`. `rm` lists the archive, the stop, each `git worktree remove`, the `rm` hooks, the folders it deletes and the registry entry, plus the problems that refuse it without `--force` (with `--force`, what is lost); a refused plan is a result with `blocked` and exit 1 |
| `stackfork up\|down\|rm ... --expect <plan>` | runs only while the plan is still the one `--dry-run` showed, else `changed` and nothing runs; with `--dry-run` it only checks the hash. `up main` rewrites main's generated AppHost before the check, a step the plan does not list |
| `stackfork targets [<id\|main>] [<svc>.<dep>=<target>]...` | the target each dependency (`uses` in `services.jsonc`) starts on, before the first start too: a workspace's in `<root>/targets.json` (`rm` deletes it with the folder), main's in `~/.stackfork/targets/<stack>.json`, never in a repo. The file keeps only what differs from the default (`default` in `services.jsonc`, or `Services:<svc>:uses:<dep>:default` in `personal.jsonc` or `secrets.jsonc`); names take any case. No assignment: reads the file, nothing else. An empty `<target>` goes back to the default. An unknown service or dependency is `not-found`, a target the dependency doesn't have `usage`, and nothing is saved. On a running stack it also runs `switch-<dep>` on the resource; a switch that fails is warning `switch-failed`, exit 1, and the choice applies on the next `up`. A switch in the dashboard is saved too; a `switch-<dep>` value that is no target of the dependency fails and is not saved. Needs the `targets` module |
| `stackfork ls [--running] [--stack <s>] [--fresh] [--git]` | one row per stack, main first: state (running/stopped), dashboard link with its login token, an `app` line per app (see `url`), port window, branch per repo (only repos off their base). Running stacks come from `aspire ps --format json` matched by AppHost path (the stack's AppHost = main, `~/.stackfork/run/<id>/` = workspace); a running snapshot with no registry entry shows as `orphan`. With `--json` the data is an array of `{id, stack, state, dashboardUrl, apps, portStart, portEnd, root, appHost, pid, branches}` (see Contract). While an `ls --follow` watcher runs (`live.lock` names a live process, `live.json`'s beat is under 30 s old), the rows come from `live.json`, so they can be seconds old (branches up to 30 s); `--fresh` always reads now, e.g. right after `up` or `down`. `--git` adds a `repo` line per repo of each row: branch (`detached`), files changed, commits unpushed, ahead/behind `origin/<base>`, or `clean`; it runs git on every call (never in the watcher), and behind is as fresh as the last fetch (sfk never fetches) |
| `stackfork ls --follow` | a watcher that keeps `~/.stackfork/live.json` current, for UIs that poll: `ls --json`'s rows and each running stack's resources, rewritten within moments of a change and at least every 10 s (a file older than 30 s has no watcher). It follows `aspire ps --follow`, `aspire describe --follow` per running AppHost (a stack's resources are dropped while its follower restarts), the registry and `config.json`, and recomputes every 30 s, reading `config.json` and the stack files anew. `mainStack` names the stack whose main's resources it holds. While `aspire ps` fails or a stack does not load, the file has `error` instead of rows, and `ls` computes. One per machine: `live.lock` holds its pid, and a second one exits at once naming it. Runs until killed (SIGTERM, SIGINT, or its parent gone), then removes the lock and stops its aspire processes; `live.pids` names them, so the next watcher stops those a hard-killed one left (macOS and Linux) |
| `stackfork ls <id\|main> [--fresh]` | that stack's resources: state, health, URLs (from `aspire describe`), current switch targets, and from `services.jsonc`: the repo (first segment of `project`, `yarn`, `npm`, `python`, `dockerfile` or `cwd`), CHECK (the `health` path, `none` for a service without one, blank for a resource that is no service), and the flags `otel` (the service sends OpenTelemetry) and `shared-ports`. From `live.json` too while its watcher runs and has that stack's resources (it follows the running stacks, and main of the default stack only); `--fresh` always asks `aspire describe` |
| `stackfork ls <id\|main> --diff <Folder> [--stack <s>]` | that repo's changes against where it left `origin/<base>` (`git merge-base`): commits, uncommitted edits and untracked files, a line per file with its status and lines added and removed. Fails with `git-failed` when there is no `origin/<base>`, `not-found` for an unknown repo |
| `stackfork url [<id\|main> [<service>]]` | the stack's app links, one line each (`<service>  <url>`), or the named one's URL alone; without an id, the current stack's. An app is a service with `home` in the stack's `services.jsonc`: main's on its `ports`, a workspace's on `portStart` + `workspacePorts`, on the `https` endpoint when the service has one, else `http`. Computed, so a stopped stack has them too. No app: exit 1; an unknown service: exit 2 with the list |
| `stackfork url <resource> [<endpoint>] [--ws <id>]` | URL of a resource in the current stack (workspace or main), from `aspire describe`. A first word that is `main` or a registered workspace id is the form above |
| `stackfork path <Folder> [--ws <id>]` | `repos/<Folder>` of the current workspace, else the main checkout |
| `stackfork aspire [--ws <id>] <args...>` | `aspire <args> --apphost <current stack> --non-interactive --nologo` (`--ws` only as the first argument; the commands about the machine, `agent`, `cache`, `certs`, `config`, `dashboard`, `docs`, `doctor`, `init`, `integration`, `ls`, `new` and `ps`, get no `--apphost`, which they refuse). `describe` and `ps` with `--format Json` and no `--follow`/`-f` print the JSON and exit 0 once it is whole |
| `stackfork open [<id\|main>] [--<name>] [--claude [--session <id>] [--new]] [--dashboard] [--app [<service>]] [--logs <service>]` | `--<name>` runs `config.json`'s `open.<name>` through the hooks' runner in the workspace folder, with `STACKFORK_CODE_WORKSPACE` (the `<id>.code-workspace` file) besides the hook variables (workspaces only). `--<name> <Folder>`: the same command with `STACKFORK_CODE_WORKSPACE` at that repo's worktree, `repos/<Folder>`, instead; nothing else changes, so a command that does not use `STACKFORK_CODE_WORKSPACE` opens what it always does; the word after `--<name>` is a folder unless it is `main` or a workspace id. `--claude`: the newest unarchived Claude Desktop session started in the workspace folder (`claude://code/continue?session=<id>`), else, or with `--new`, a new one there (`claude://code/new?folder=<root>`); `--session <id>` opens that one (a CLI session through `claude --desktop --resume <id>` in its folder); without Claude Desktop (Linux) a new CLI session (`claude-cli://open?cwd=<root>`). For main: the sessions of the main checkouts, a new one in `root`. `--dashboard`: the dashboard with a fresh login token from `aspire ps`; a stopped stack says so, exit 1 only when the dashboard was all that was asked for. `--app`: every app (see `url`), `--app <service>` one; the word after `--app` is a service unless it is `main` or a workspace id; no apps is exit 1, an unknown service exit 2. `--logs <service>`: the dashboard at that resource's console logs (never a `config.json` `open.logs` command). No flags: every `open.<name>`, Claude with `"agent": "claude"`, and the dashboard when the stack runs; apps only on request. URLs go to the OS opener (`open`, `xdg-open`, `rundll32 url.dll,FileProtocolHandler`) and are never printed, the opener's stderr included. Nothing to open: an error |
| `stackfork sessions [<id\|main>] [--archived]` | the Claude sessions of a workspace (in its folder or under it: `repos/<Folder>`, `.claude/worktrees/*`), or of main's checkouts, newest first: id, `desktop` or `cli`, last activity, folder, title. Desktop sessions from `~/Library/Application Support/Claude/claude-code-sessions` (`%APPDATA%\Claude\...` on Windows), CLI ones from the transcripts in `~/.claude/projects` (title from the summary, else the first prompt), without the ones a Desktop session runs on or ran on before a `/clear` or a rewind. Archived ones only with `--archived`. A session that waits for you (a permission prompt, a question) gets a suffix: `waits for permission: Bash · dotnet test` or `waits: <Claude's label>`, read from Claude Code's status files in `~/.claude/sessions` (`<pid>.json`, live processes only). Neither format is documented: a file that doesn't parse is skipped, with one warning that counts them (status files aren't counted). Only with the `sessions` module on, else `module-off` |
| `stackfork rm <id> [--force] [--dry-run] [--expect <plan>]` | stops the stack, removes the worktrees, runs the `rm` of the hooks in the snapshot's `hooks.done` (see Hooks and setup), then removes the snapshot, the folder and the registry entry. Without `--force` it refuses when a worktree has uncommitted changes (submodules included), commits on no remote branch (`git rev-list HEAD --not --remotes` is not empty, detached or not), a submodule with a stash or with commits on no remote branch (a shallow submodule can look unpushed; use `--force` after checking it), another worktree inside it (a Claude session's `.claude/worktrees/*`), or ignored files that are not disposable (disposable: a path with a segment named `node_modules`, `bin`, `obj`, `packages`, `vendor`, `.venv`, `__pycache__`, `.angular`, `dist`, `target`, `bundle`, `types`, `TestResults`, `coverage`, `logs`, `.aspire`, IDE folders, `*.user`, `*.log`, ctags `.tags`, or a name in the stack's `rm.disposable`; and the repo's `copy` entries; `docs/plans` and `.claude/` stop it); when the folder holds anything `new` did not create (`workspace.json`, `<id>.code-workspace`, `.claude/settings.local.json`, `repos/<Folder>`) and neither `.DS_Store` nor a name in the stack's `rm.disposable` or `rm.archive` covers (the other disposable names count only inside worktrees); when a submodule check fails; or when a worktree an earlier `rm` left half-removed. It never deletes branches, except local branches inside a populated submodule, which go with the worktree once the checks pass. With `--force`, a half-removed worktree's entry is also dropped from the main checkout. Before removing anything it copies the `rm.archive` entries to `~/.stackfork/archive/<id>/<UTC timestamp>/`. Run it from outside the workspace |
| `stackfork gc [--stack <s>]` | drops registry entries whose folder is gone and runs the `rm` of the hooks in each one's `hooks.done` (not while its stack is running, and not when `aspire ps` fails), prunes stale worktree entries under `<root>/.workspaces` only, removes orphaned snapshots (never one whose stack is running, and none when `aspire ps` fails) |
| `stackfork modules [enable\|disable\|check <name>]` | the modules: `stack` (always on), `ports`, `targets`, `playwright`, `sessions` (Claude sessions: `stackfork sessions`, `open --claude`, the UI's Sessions page, and the Claude buttons; with it off, plain `open` leaves Claude out). A switch lives in `config.json` › `modules.<name>`; without one a module takes its default (`ports` and `sessions` on, `targets` on when the stack has `externals.jsonc` or a service with `uses`, `playwright` off). Each has checks (`ok`, `fail`, `warn`, with a fix command); its state is `off`, `ready` or `needs-setup`, `unknown` when its default needs a stack and none is registered. `enable` runs the checks and saves the switch even when setup is still needed; `disable` saves it; both are human-only, `stack` can't be disabled and `ports` not yet (`not-built`). A command of a module that is off fails with `module-off` |
| `stackfork settings [get [<key>] \| set <key> <value>]` | the machine settings in `config.json`, with their defaults: `ui.theme` (light\|dark\|system), `ui.port` (7311), `default`, `ports.start\|windowSize\|maxWindows`, `open.<name>`, `agent`. `set` checks the value and writes under `~/.stackfork/config.lock`, so concurrent changes all stay |
| `stackfork config get <file>` | a stack file's text, its parsed value (`null` with `parseError` when it isn't valid JSONC) and a hash of it (`none` when the file doesn't exist): `stack`, `services`, `externals`, `personal` and `secrets.example` `.jsonc`; `secrets.jsonc` gives only the names under `Secrets` and `ConnectionStrings` |
| `stackfork config write <file> --expect <hash> [--dry-run]` | the new text on stdin. Refused (`changed`) when the file's hash is no longer `--expect`. Copies the stack folder to a sibling `.<name>.check-<random>` (mode 0700, removed after), writes the text there and checks the copy with `stackfork check`. Only a clean check replaces the live file, by a rename; the old text goes to `~/.stackfork/backups/<stack>/<file>.<UTC>` (mode 0600). `--dry-run` writes nothing and gives the diff and the check. `secrets.jsonc` goes through `config secret` |
| `stackfork config edit <file> --expect <hash> [--dry-run]` | a JSON list of 1 to 500 `{"path": [...], "value": ...}` or `{"path": [...], "remove": true}` on stdin, applied to the text so its comments stay; an index past the end of an array appends. Refused (`bad-edit`) when the result doesn't parse to those edits. Then checked and written as `config write` does |
| `stackfork config secret <name> [--cs] [--remove]` | sets (value on stdin) or removes `Secrets.<name>` (`--cs`: `ConnectionStrings.<name>`) in `secrets.jsonc`, keeping its comments; the old file is backed up the same way. The value is never printed. A name is letters, digits, `_ . -` |
| `stackfork heal` | for every workspace in the registry, with its own stack: points its hooks at this node and `cli.js` and rewrites its deny list. Starts nothing, deletes nothing |
| `stackfork ui [--port <n>] [--no-open]` | the web UI on 127.0.0.1 (`ui.port`), a client that runs `stackfork … --json`; refused inside a Claude session. While it runs it keeps `ls --follow` and `doctor --follow` running as its own children, stopped when it stops (one that exits, or finds another watcher running, is tried again a minute after its start), so its pages get `sfk ls` and `sfk doctor --cached` from their files |
| `stackfork --version` | the version; with `--json` `{version, contract: 3, schema: 1}` |
| `stackfork hook <name>` | Claude Code hook entry points (read the hook JSON on stdin): `require-branch`, `block-main-checkout`, `session-start` |

## Contract (`--json`, exit codes)

Every command but `aspire` (its arguments go to aspire as they are) and `hook` (Claude Code's protocol) takes
`--json`. stdout is then NDJSON, one object per line, each with `schema` (1; it goes up only on an incompatible
change, a new field doesn't count) and `type`. The last line is always a `result` or an `error`; nothing else is
printed on stdout, and the output of the tools stackfork runs (aspire, the hooks, `setup`) comes as `log` events
instead of going to the terminal. Short commands print the result line only; `new`, `up`, `down`, `rm` and `gc` print
`progress`, `log` and `warning` events before it.

```
{"schema":1,"type":"progress","step":"worktree","status":"start","repo":"api","base":"main"}
{"schema":1,"type":"log","source":"aspire","stream":"stdout","line":"AppHost started successfully."}
{"schema":1,"type":"warning","code":"hook-failed","message":"rm hook failed (exit 3): ..."}
{"schema":1,"type":"result","command":"up","data":{...}}
{"schema":1,"type":"error","code":"not-found","message":"no workspace '101-demo' in ..."}
```

| Command | `data` |
|---|---|
| `ls` | `[{id, stack, state, dashboardUrl, apps: [{service, url}], portStart, portEnd, root, appHost, pid, branches}]`; with `--git` each row also has `repos`: null for an orphan or unknown row, else `[{folder, base, path, branch, ahead, behind, changed, unpushed, lastCommit: {sha, subject, at} | null, fetchedAt}]` (`[]` without workspace.json). `branch` is null on a detached HEAD; `ahead`/`behind` count against `origin/<base>`, null when that ref is missing; `unpushed` counts commits on no remote branch, null when git can't count them (`rm` then refuses with `git-failed`); `lastCommit` is null with no commit or when `git log` fails; `changed` counts changed and untracked files; `fetchedAt` is the last fetch in any checkout of the repo; `error` (`missing`, `not a git worktree` or git's message) only when the repo can't be read |
| `ls --follow` | none while it runs: its first line is `{"schema":1,"type":"live","path":"<live.json>","pid":<pid>}`. When another watcher holds `live.lock` it exits 0 with `{follow: "running", pid, live}`. `live.json` (written by rename): `{schema: 1, pid, beatAt, changedAt, rows, resources}`; times are ms since the epoch, `rows` is `ls`'s data and `resources` maps each running stack's id (`main` for the default stack's main) to the `resources` of `ls <id>` |
| `ls <id\|main>` | that row plus `resources: [{name, type, parent, state, health, healthReason, startedAt, urls: [{name, url}], targets: {<dep>: <target>}, repo, healthPath, otel, sharedPorts, commands, usedBy, switches}]`; `healthReason` joins with `; ` the description (else the exception message, else the check's name) of each health check whose status is not Healthy, null when none; `startedAt` is when the resource last started (`startTimestamp`), null when it hasn't. Aspire gives no time for a health change, so there is no "unhealthy since". `usedBy: [{service, dep}]` lists the services whose `uses` (in the running snapshot) take this resource as `from`, `[]` when none; `repo` and `healthPath` null, `otel` and `sharedPorts` false for a resource `services.jsonc` doesn't have. `targets` holds every dependency's target as the AppHost shows it once the resource started or switched (one-target dependencies too; an unavailable one ends in ` (unavailable)`). `commands` are the enabled command names. `switches: {<dep>: {current, options, from, default, chosen, switched, unavailable}}` lists each dependency with a `switch-<dep>` command: `options` its targets the AppHost offers, `from` the dependency's source, `default` the running snapshot's (with `personal.jsonc`/`secrets.jsonc` overrides; null when it has none), `chosen` the `targets.json` entry or null, `current` the AppHost's target once shown (without ` (unavailable)`), else `chosen ?? default`; `switched` is `current != default`, `unavailable` true when the AppHost marked it so |
| `new` | the `workspace.json` record plus `portStart`, `portEnd` |
| `up` | `{id, started, dashboardUrl, apps}`; `started` is false when it was already running |
| `down` | `{id, wasRunning, aspireExit}`; `wasRunning` null when `aspire ps` failed |
| `rm` | `{id, removed: [paths], kept: [{folder, branch}], archived}`; `archived` is the folder the `rm.archive` entries went to, or null |
| `up`, `down`, `rm` with `--dry-run` | `{command, id, dryRun: true, plan, blocked, effects: [{step, text, ...}], problems: [{folder?, kind, count?, sample?, text}], notes: [{when, rm, text}]}`. `plan` is 16 hex of the command, id, `--force`, effects and problems (not the dashboard URL). Steps: `claude-settings {file}`, `mirror {snapshot, first}`, `ports {portStart, portEnd, apps}`, `aspire-start {cmd, services, autoStart}`, `hooks {hooks: [{when, up, services, atStart}]}` (`atStart`: the `autoStart` ones of `services`; listed from the stack files, so a hook may not run when its target is unavailable), `noop` (`up`: already running, with `dashboardUrl`; `down`: not running), `aspire-stop {cmd, running, portStart, portEnd}` (`running` null when `aspire ps` failed), `archive {names, to}`, `worktree {folder, path, branch, force, cmd}`, `rm-hooks {hooks: [{when, rm}], skipped?}` (`skipped: "no sh"`), `delete {paths}`, `registry {portStart, portEnd}`. Problem kinds: `uncommitted` and `unpushed` (with `count`), `ignored`, `extra` and `nested-worktree` (with `count` and up to 5 in `sample`), `submodule`, `not-worktree`, `git-failed` (with `--force` only; without it rm stops). `blocked`: problems and no `--force` |
| `gc` | `{removed: [ids], pruned: [worktree paths], snapshots: [ids]}` |
| `doctor --follow` | none while it runs: its first line is `{"schema":1,"type":"doctor","path":"<doctor.json>","pid":<pid>}`. When another watcher holds `doctor.lock` it exits 0 with `{follow: "running", pid, doctor}`. `doctor.json` (written by rename): `{schema: 1, pid, beatAt, changedAt, at, machineAt, stackAt, checks, error?}`; times are ms since the epoch, `at`, `machineAt` and `stackAt` when the `net`, `machine` and `stack` parts last ran (null before the first), `checks` as `doctor`'s, each with its `part` (machine rows, then stack, then net), `error` when a part gave no result |
| `doctor` | `{checks: [{name, status: ok\|fail\|skip\|off\|warn, detail, stack, part: machine\|stack\|net, line?}]}` (`stack` null for the tools and aspire doctor's rows; a tool row adds `kind: "tool"`, `path` (the PATH entry that runs it, not its realpath; null when none does), `version` (the version number in its `--version` line; null when that fails) and `neededBy: [{kind: stack\|apphost\|service\|tools, name?, stack}]` (why it is checked: every stack, a C# AppHost, the `services.jsonc` entry `name`, or `tools` in `stack.jsonc`; `doctor --cached` works it out from the stack files as they are now); `line` the row as the terminal shows it, none for a warning only `--json` gets; `doctor --cached` adds `cached: true` and `at`, ms since the epoch); `warn` does not fail it. Rows: the tools, `hooks` (every hook in the stack's workspaces runs an existing node and this `cli.js`), `<module>:<check>` for each module that is on, and the external systems, `off` while `targets` is off |
| `modules` | `[{name, title, required, on, source: config\|default, state, checks: [{name, status, detail, fix?: {cmd, runnable}}]}]`; with a name, that one object |
| `settings` | every setting with its default; `get <key>` and `set` give `{key, value}` |
| `heal` | `{workspaces: [{id, stack, changed}]}`, `{id, error}` for one that failed |
| `config get` | `{file, path, text, hash, value, parseError?}`; for `secrets.jsonc` `{file, path, names: {Secrets, ConnectionStrings}, hash}` |
| `config write` | `{file, path, hash, written, errors, warnings, diff}` |
| `config edit` | as `config write`, plus `edits` (how many) |
| `config secret` | `{name, section, removed}` |
| `--version` | `{version, contract, schema}` |
| `ext` | `[{name, kind, host, port, url, health, missing, apiKey\|connectionString\|value}]`; with a name, that one object (`copied: true` with `--copy`). Secrets are null without `--reveal`; `missing` lists the `Secrets:<name>` a service's references lack |
| `check` | `{errors: [], warnings: []}`, plus `explain: []` with `--explain` |
| `url` | `{url}`; the app form: `[{service, url}]`, with a service `{service, url}` |
| `path` | `{path}` |
| `ls <id\|main> --diff <Folder>` | `{id, folder, base, path, mergeBase, files: [{path, status, added, removed}], patch, truncated}`; `status` is git's `A`, `M`, `D` or `T` (a file in a merge conflict is `M`), `?` for an untracked file; `added`/`removed` are null for a binary or untracked file; `patch` is `git diff <mergeBase>` (tracked files only), cut at 200,000 characters with `truncated` true |
| `open` | `{id, opened: [{target, ok, detail}]}`, never a URL; `target` is an `open.<name>` (`<name> <Folder>` with a folder), `claude`, `dashboard`, `app <service>` (`app` when there is none) |
| `targets` | `{id, stack, file, running, uses: [{service, dep, from, kind: service\|external\|own, targets, default, chosen}], changed?}`; `from` the dependency's source, `targets` all of them sorted ordinal (the dashboard's `switch-<dep>` shows only the available ones), `chosen` the file's entry (null without one or when it names no target); `running` null unless an assignment changed something, and when `aspire ps` fails; with assignments `changed: [{service, dep, was, now, default, switched}]` (`was`/`now` the target before and after, `switched` true when the running resource switched) |
| `sessions` | `{sessions: [{id, source: desktop\|cli, title, createdAt, lastActivityAt, archived, cwd, waiting}]}`; `waiting` is null, or `{for, tool, detail, since}` while Claude waits for you: `for` is Claude's own label (`permission prompt`, `input needed`, `dialog open`, ...), `tool` and `detail` the first call with no result of the latest message that has one, in the transcript's last 64 KB (`detail`: its command, file path, URL or description on one line, cut to 80), `since` when the status last changed. A change in Claude's format gives null, never a false wait |
| `stacks` | `[{name, path, default, repos: [{folder, base}], idPattern, idMax}]`; `repos`, `idPattern` and `idMax` null for a stack that doesn't load |
| `stacks add` | `{name, path, skills: [linked]}` |
| `stacks rm` | `{name, skills: [unlinked]}` |
| `--help` | `{usage}` |

`progress` events: `{step, status: start\|done, ...}` with steps `ports`, `fetch`, `worktree`, `setup`, `rollback`
(new), `mirror`, `aspire-start`, `wait-dashboard` (up), `aspire-stop` (down, rm), `worktree`, `rm-hooks`,
`delete` (rm), `registry`, `rm-hooks`, `prune`, `snapshot` (gc). `log` events: `{source, stream: stdout\|stderr,
line}`, `source` being the tool (`aspire`) or the runner's label (`api setup`, `rm hook`, `open.code`).

| Exit code | When |
|---|---|
| 0 | done |
| 1 | the operation failed, a FAIL in `doctor` included (that one still ends in a `result`) |
| 2 | a usage error: unknown command or option, missing argument, invalid id |
| 130 | interrupted by Ctrl+C |
| `hook` | 0 lets the tool call through, 2 blocks it (Claude Code's protocol) |
| `aspire` | aspire's own |

Error codes (`code` of an `error`): `usage`, `invalid-id`, `no-stack`, `bad-stack` (a stack file or its
`secrets.jsonc` is missing or wrong), `not-found`, `not-running`, `exists`, `dirty` (rm refuses),
`tool-missing`, `aspire-failed`, `git-failed`, `interrupted`, `human-only` (a command the human runs, refused when
`CLAUDECODE` is set), `module-off`, `not-built`, `changed` (config write/edit: the file changed since it was read; up/down/rm `--expect`: the plan changed since `--dry-run` showed it), `bad-edit` (config edit: an edit did not apply), and `failed` for the rest. Warning codes:
`hook-failed`, `hook-skipped`, `tool-missing`, `not-found`, `exists`, `aspire-failed`, `git-failed`,
`not-listed`, `running`, `switch-failed`, `npx-cache`, `rollback-failed`, `open-failed`, `not-parsed`, `heal-failed`, `bad-stack`. Scripts check `code` and the exit code, never the text.

Ctrl+C: any command but `aspire` and `hook` stops with exit 130 and the `interrupted` error; `new` first rolls
back what it made.

## Workspace rules (with `"agent": "claude"` in config.json)

- Code is edited only under `repos/`. Main checkouts, the stack (but its six core files: `stack`, `services`,
  `externals`, `secrets`, `personal` and `secrets.example` `.jsonc`), `~/.stackfork` (registry, config, snapshots), the workspace's `.claude` folder, the
  package and the stack's skill links in `~/.claude/skills` are denied to the Edit/Write tools; the stack's
  `secrets.jsonc` and `~/.stackfork/ui` (the UI's token) to Read; reading main and the stack is allowed. The
  human-only commands, `settings set` and `ui` are denied as Bash rules (`stackfork …`, `sfk …` and the forms
  with an option first). The shell hook blocks commands that name a main checkout or the stack. The Aspire MCP's tools that act on a running
  AppHost (`list_resources`, `list_console_logs`, `list_structured_logs`, `list_traces`,
  `list_trace_structured_logs`, `execute_resource_command`, `select_apphost`, `list_apphosts`) are denied, since
  they can pick another stack; `stackfork aspire` does the same jobs. Its docs tools stay allowed. `stackfork up`
  and `stackfork heal` rewrite the deny list whole (allow and ask rules stay; a deny added by hand goes), so an
  entry added to the stack since is covered. Other stack changes are made in the
  stack's repo in a separate session and reach a workspace on its next `stackfork up`.
- `STACKFORK_WS=<id>` is set for the session (settings `env`), so `stackfork url/path/aspire` and the hooks
  resolve this workspace even from a cwd outside it.
- An Edit/Write/MultiEdit/NotebookEdit in a worktree on a detached HEAD is blocked with a hint to create a branch
  first (`stackfork hook require-branch`), except while a rebase, bisect, merge, cherry-pick or revert is in
  progress. The hook creates nothing; the agent picks the branch name and type. On a branch whose upstream has
  another name the edit goes through and the agent gets a warning with the fix, `git branch --unset-upstream`: an
  IDE's push follows the upstream and would land there. `git switch -c <branch> origin/<base>` sets that up, so from
  a remote ref use `git switch --no-track -c <branch> origin/<base>`.
- At session start (`stackfork hook session-start`) Claude gets a few lines: the workspace and its stack, where the
  code is and which main checkouts to leave alone, which repos are still on a detached HEAD, whether the
  stack runs (its dashboard) or the `stackfork up <id>` that starts it, and the modules that are on.
- No `CLAUDE.md` is written into the workspace; the repos' own `CLAUDE.md` files load when Claude opens a file there.
- Shell commands (the Bash, PowerShell, Monitor and `mcp__terminal__run_in_terminal` tools) that point at
  a main checkout, the stack or the whole `<root>` are blocked (`stackfork hook block-main-checkout`); it matches `~/...`, `$HOME/...`, `/Users/...`, `C:\Users\...`,
  `C:/Users/...`, Git Bash `/c/Users/...` and `$USERPROFILE/...` forms, case-insensitively, with doubled
  slashes collapsed, and `api` never matches `api.Internal`; the stack folder also by its name followed by a slash
  (`Sample.Stack/`). It also blocks, from the registry alone so that a stack file that no longer loads can't
  switch it off: `~/.stackfork` (any path form, or `.stackfork/`), the package (by path or as `<parent>/cli`),
  `.claude` together with `settings`, and dropping `CLAUDECODE` (`CLAUDECODE`, `env -i`, `env -u`,
  `env --ignore-environment`). When the workspace's stack doesn't load it still blocks the registered stack
  folders. Globs and `..` paths get through. Input the hook can't read is allowed.
- The permission rules are generated per OS (absolute-path rule syntax differs). Hooks run
  in exec form (`command` + `args`, no shell) on both OSes, so a path with a space needs no quoting: the
  package's `dist/cli.js` run by the node on PATH that ran `new` or `up` (the PATH entry, such as Homebrew's
  `/opt/homebrew/bin/node`, not the versioned folder it links to, which an upgrade deletes), never the npm shim
  (on Windows that is a `.cmd`, which exec form can't start). `stackfork up` points hooks whose node or package
  has moved since at the running ones again, even when the stack is already running; `stackfork heal` does it for
  every workspace.
- `npm run build` compiles into `dist.next` and swaps it in with a rename, so the hooks never run a half-written
  `dist`; the test suites build into a temp copy.

## Agent skills

The package ships a generic Claude skill, `skills/stackfork` (`SKILL.md` and `scripts/resource_state.py`, which
cuts an `aspire describe` down to name, state, health, targets and command names). It covers `stackfork aspire`,
the workspace commands and rules, `ext`/`doctor`/`check`, `--json`, and keeping `describe`/`logs` output small.
A second one, `skills/stackfork-init`, makes a new stack from existing repos: it reads them (.NET launch profiles,
package.json scripts, Vite, Angular, Python, Rust, appsettings and `.env` files), asks the user what the code can't
tell, writes the stack's files and runs `check` and `doctor --only stack --stack <folder>` on them; the user registers it.
`stackfork stacks add` links both into `~/.claude/skills/` (`$CLAUDE_CONFIG_DIR/skills` when that is set)
with the stack's own `skills[]`, which hold that stack's facts. There is no postinstall step: package managers
such as pnpm block them.

The same skills (every folder in `cli/skills`) also come as a plugin. The repo is a marketplace: `.claude-plugin/marketplace.json`
lists `integrations/claude-code` (the band and a `skills` link to `cli/skills`, which a git install copies in) for Claude Code
and Copilot CLI; `.agents/plugins/marketplace.json` (Codex, which skips links) and `.cursor-plugin/marketplace.json` (Cursor,
with `cli/.cursor-plugin/plugin.json`) list `cli`. For Gemini CLI the repo root is an extension: `gemini-extension.json` and a
`skills` link to `cli/skills`, which works because the install copies the whole clone.

## Tests

`cd cli && npm test` (or `zsh tests/run.zsh`) builds the CLI (`npm run build`) and runs `node cli/dist/cli.js` end to end in a fake HOME: fake repos (`api`, `quotes`, `web`) with their own bare
origins, a fake `Sample.Stack`, stub `aspire`, `yarn`, `code`, `open`, `cp` (fails on demand, for the plain-copy fallback), `pbcopy`, a `git`
that passes through (and can linger after `worktree add`, to test Ctrl+C), a local HTTP service and a
local Redis for `doctor` and `ext`; the test stack's hooks, setup and `open.*` run a stub that logs what they get. Checks of
macOS-only behaviour (`pbcopy`, the `cp -c` clone) run on macOS only. It packs the package
(`npm pack`) to check that `stackfork` and `sfk` run through bin links as npm makes them, and `tests/helper.mjs`
binds the snapshot's config the way the stack's AppHost does. Everything it makes lives in its work folder,
`$STACKFORK_TEST_WORK` or `$TMPDIR/stackfork-test`, never in the repo. It never runs the
real aspire and checks at the end that the real `~/.stackfork` and `~/.zprofile` are unchanged (their
registries aside: stacks run for real change them).
`tests/fixtures/sample/` holds the inputs, with no real names or hosts (only `*.invalid` and `192.0.2.x`): the test
stack (`stack.jsonc`), its `services.jsonc` and `externals.jsonc`, `Local.json` (the stack's `secrets.jsonc`, fake secrets) and `describe.json` (an `aspire describe` of a Parameter, two Projects and an Executable).
A full run takes about two minutes. It needs zsh and POSIX stubs, so it runs on macOS and Linux; on Windows CI
builds the CLI and smoke-tests `node dist/cli.js --help` and `sfk --help` through npx (porting `run.zsh` to MSYS2,
with `.cmd` twins of the stubs, is still to do).

CI (`.github/workflows/ci.yml`, every push and pull request): Ubuntu and Windows, each on Node 22.13, 24 and 26:
`npm ci`, the build and the tests above; then `dotnet build` of `Stackfork.Hosting`, its tests and `samples/setup.sh`.
`.github/workflows/macos.yml` runs the same on macOS, for pull requests and `main`. A release does not wait for it,
because GitHub cancels macOS jobs when it has no free runner: look at its last run before you tag.

Releases: pushing a tag `v<semver>` runs `.github/workflows/release.yml`: CI as above, then
`npm publish` of `cli/` at the tag's version (a prerelease under the `next` dist-tag), the `Stackfork.Hosting`
NuGet package, and a GitHub release.
