---
name: stackfork
description: Run, manage and configure an Aspire stack and its stackfork workspaces with the `sfk` (stackfork) CLI. Use whenever a service, dependency, hook or secret is added to a stack or its stack.jsonc, services.jsonc, externals.jsonc, secrets.jsonc or personal.jsonc change; whenever a stack's service needs to be started, stopped, restarted, switched between targets (dev/local, ...), given an env var, or have its logs, traces, health, state or URL read; for anything about a stackfork workspace - sfk new/up/down/ls/url/path/open/sessions/rm/gc/doctor/check/ext/stacks, which stacks are running and their dashboard and app links, a workspace's ports, repo paths or snapshot; for a deployed service's URL or key, a connection string, or whether external systems answer and accept logins (sfk ext / sfk doctor); for which optional modules are on (sfk modules). Use it instead of `dotnet run` or ad hoc `aspire --apphost` calls: covers `sfk aspire`, keeping describe/logs output small, switch-* targets, set-env and the --json output. A stack may ship its own skill with its facts; load both. Aspire plugin skills (aspire:aspire, aspire:aspire-monitoring, aspire:aspire-orchestration) only when needed; this skill wins on conflicts.
---

# stackfork

A **stack** is a folder with `stack.jsonc`, `services.jsonc` and an Aspire AppHost that models services from
several repos as one dashboard. `sfk` (same as `stackfork`) runs it in two ways:

- **Main**: the stack over the main checkouts on its own ports. The user's primary stack.
- **Workspace**: one per task under `<root>/.workspaces/<id>/`: a git worktree of every repo of the stack in
  `repos/<Folder>/`, and a snapshot of the stack (`~/.stackfork/run/<id>/`) on its own port window. A session
  whose cwd is under that folder is a workspace session (`STACKFORK_WS=<id>` is set for it).

Nothing auto-starts, and the stack never edits the repos it runs. The contract (every command, file and `--json`
field) is the stackfork REFERENCE.md (in the repo and the npm package); `sfk --help` lists the commands.

**In a cloud session** (Claude Code on the web and the like: `sfk --version` says `mode: cloud`) there are no
workspaces: the container already isolates the task. The stack runs as main on its usual ports over the session's
clones, under the session's name `cloud-<8 hex>` (what `{workspace}` becomes in names on shared systems). The
stack is found from the session folder with no `sfk stacks add` (two stacks there: set `STACKFORK_STACK` to the
folder of one). Secrets come from the environment's variables (`Secrets__<name>`, `ConnectionStrings__<name>`),
not secrets.jsonc. `sfk up` and `sfk down` take no id; run `sfk down` before the task ends, so the rm of the hooks
that ran cleans up what they made on shared systems. `new`, `rm`, `gc`, `open`, `sessions`, `heal`, `ui` and
`--follow` fail with code `cloud`; everything else below works the same. A host `sfk doctor` can't reach is
usually the session's network: say so to the user rather than retrying, and suggest a local target
(`sfk targets <svc>.<dep>=local`) where one exists. Details: REFERENCE.md, "Cloud mode".

**Changing a stack:** adding a service, a dependency, a target, a hook or a secret, or editing `stack.jsonc`,
`services.jsonc`, `externals.jsonc`, `secrets.jsonc` or `personal.jsonc`: read `references/configuration.md` first.
A stack is config files only: stackfork generates its Aspire AppHost.

## Which stack: `sfk aspire`

**Aspire plugin skills, when needed.** This skill covers day-to-day stack work. Load an Aspire plugin skill only
when you need more about the `aspire` CLI: `aspire:aspire-monitoring` for logs, traces and telemetry,
`aspire:aspire-orchestration` for file locks, port conflicts and other Aspire CLI trouble, `aspire:aspire` for the
rest. This skill wins on any conflict:
every command they show as `aspire <args> --apphost <x>` runs as `sfk aspire <args>`, and the Aspire MCP's stack
tools (resources, logs, traces, resource commands, apphost selection) are not used. Its docs tools are fine.

Drive everything through the `aspire` CLI, never `dotnet run` on a service directly: that bypasses the env vars
and targets the stack wires in. Go through `sfk`:

```bash
sfk aspire <args>   # = aspire <args> --apphost <current stack> --non-interactive --nologo (machine-wide ones such as ps, doctor, certs, config get no --apphost)
```

The current stack is `--ws <id>` (for `aspire`, only as the first argument), else `$STACKFORK_WS`, else the
workspace of the cwd, else main. `--ws main` picks main explicitly. Inside `.workspaces/` a cwd that resolves to
no workspace is an error, not main. With several stacks registered (`sfk stacks`), main and `new` use `--stack`,
else `$STACKFORK_STACK`, else the stack the cwd is in, else the default; a workspace always uses its own stack.

- **In a workspace, every stack call is `sfk aspire`.** Never pass `--apphost` yourself; the Aspire MCP's stack tools
  are denied there because they can pick another stack. Never start, stop, restart, switch or set-env on main from a workspace
  unless the user asks for main by name; reading main is fine (`sfk aspire --ws main describe ...`, `sfk ls main`).
- **In a main-checkout session** main is the current stack: run, restart and switch it as needed.
- **URLs:** `sfk url <resource> [<endpoint>]` for a resource, `sfk url [<id|main> [<service>]]` for app links
  (works on a stopped stack too). Never hardcode `localhost:<port>`: a workspace's ports differ from main's.
- **Repo paths:** `sfk path <Folder>` gives `repos/<Folder>` in a workspace, else the main checkout. In a
  workspace, a main-checkout path in a skill or doc means that worktree.

The resource loop:

1. `sfk aspire describe <resource> --format Json` first: confirms the resource is modeled, and its state.
   **Always redirect to a file and filter it** (see "Keep it cheap").
2. `sfk aspire resource <resource> <command>` for `start`/`stop`/`restart`/`switch-*`: resources don't start on
   their own. `sfk aspire resource <resource> <command> --help` prints a command's flags (e.g. a switch takes
   `--value <target>`) without running it. The list of command names comes from `resource_state.py` with a
   resource name (below).
3. `sfk aspire wait <resource> --status healthy` before depending on it, rather than sleeping and re-describing.

```bash
sfk aspire resource web switch-api --value local
```

## Workspaces

| Command | What it does |
|---|---|
| `sfk new <id> [--base <Folder>=<branch>]...` | a detached worktree of every repo at `origin/<base>`, its `copy` files and `setup` commands, a port window. The id must match the stack's `workspace.idPattern` (error says which) |
| `sfk up [<id\|main>]` / `sfk down [<id\|main>]` | snapshot the stack and start / stop the workspace's AppHost (resources still start one by one); `main` starts / stops main's own AppHost, no snapshot. `up` on a running stack only prints its links; `down` first to pick up stack changes |
| `sfk ls [--running] [--stack <s>] [--git]` | every stack, main first: running or stopped, dashboard link (with its login token), an `app` line per app, port window, branch per repo off its base; `--git` adds each repo's changed files, unpushed commits, ahead/behind its base (as of the last fetch) and last commit. Give the user these links when they ask what is running |
| `sfk ls <id\|main>` | that stack's resources: state, health, repo, CHECK (the HTTP health path, `none` when the service has none), URLs, switch targets, and flags `otel` (has structured logs and traces) and `shared-ports` (keeps main's ports in every stack) |
| `sfk ls <id\|main> --diff <Folder>` | that repo's changed files against where it left `origin/<base>`: commits, uncommitted edits, untracked files (`--json` adds the patch) |
| `sfk targets [<id\|main>] [<svc>.<dep>=<target>]...` | the target each dependency starts on, set before `up` too and kept across starts (below) |
| `sfk url ...` / `sfk path <Folder>` | URLs and repo folders (above) |
| `sfk open [<id\|main>] [--<name>] [--claude [--session <id>] [--new]] [--dashboard] [--app [<service>]]` | no flags: the machine's `open.*` commands, the latest Claude session, the dashboard; `--code <Folder>` opens just that repo's worktree |
| `sfk sessions [<id\|main>] [--archived]` | Claude sessions of the workspace, newest first, and which wait for permission |
| `sfk rm <id> [--force]` | stops the stack, removes the worktrees, runs the cleanup of the hooks the workspace used, removes snapshot and folder; keeps branches. Without `--force` it refuses uncommitted or unpushed work, submodule stashes, a worktree inside a worktree (`.claude/worktrees/*`), ignored files that are not build output, and files `new` did not create; it says which |
| `sfk up\|down\|rm ... --dry-run --json` / `... --expect <plan>` | preview what the command would do (effects, the problems that block `rm`, a `plan` hash) without changing anything; run it with `--expect <plan>`, which refuses with `changed` when the plan is no longer the one shown |
| `sfk gc` | drops registry entries whose folder is gone, stale worktree entries under `.workspaces`, snapshots of stacks that no longer exist |
| `sfk stacks` / `sfk stacks add <folder> [--name <s>]` / `sfk stacks rm <s>` | the registered stacks; `add` also links the stack's skills. `add` and `rm` are run by the human |
| `sfk modules [--json]` / `sfk settings [get <key>]` | the optional modules and the machine settings (below) |
| `sfk heal` | points every workspace's hooks and deny rules at this sfk again, after an update or a move |

`sfk ls --follow` and `sfk doctor --follow` are watchers that run until killed, for UIs; never run them, use `sfk ls` / `sfk doctor`.
While an `ls --follow` watcher runs (`sfk ui` or the Claude Code mod keep one), `sfk ls` and `sfk ls <id>` answer from
its file, seconds old (up to about 30 s); add `--fresh` when you need a new read right after an action (`up`, `down`,
`new`, `rm`, a restart or a switch). For doctor
keep using plain `sfk doctor`; `--cached` is for UIs.

`new`, `up`, `rm`, `gc` and `heal` change the user's disk or start a stack: run them only when asked. Never pass
`--force` to `rm` on your own; when `rm` refuses, show the user its reasons.

`stacks add|rm` and `modules enable|disable` decide what the hooks and rules trust, so they refuse inside a Claude
session (`human-only`): never try to get around that; give the user the command to run in a terminal of their own.

## Modules

The stack itself always works. Port isolation, Targets, Playwright and Claude sessions are modules that can be on or off per
machine. In a workspace the session-start line names the ones that are on; elsewhere run `sfk modules --json`.

- A module is turned on by the user (`sfk modules enable <name>`), never by you.
- With Targets off, offer no target switches (`switch-*`); `sfk ext` still works.
- With Claude sessions off, `sfk sessions` and `sfk open --claude` fail with code `module-off`: don't offer them.

Rules inside a workspace:

- Edit code only under `repos/`. Main checkouts, the stack folder, `~/.stackfork` (registry, snapshots, settings),
  the workspace's `.claude` folder and the sfk package are closed to Edit/Write, except the stack's six core files
  (`stack`, `services`, `externals`, `secrets`, `personal` and `secrets.example` `.jsonc`). The stack's
  `secrets.jsonc` is closed to Read. Reading main and the stack is fine.
  `sfk settings set`, `sfk ui` and the human-only commands are denied.
- **Branches:** worktrees start on a detached HEAD, and nothing creates a branch for you. The first Edit/Write in
  a detached worktree is blocked (`require-branch`); create one yourself (`git switch -c <type>/<ticket>-<slug>`; the workspace id is not a ticket number;
  the type and naming the repo's conventions want) and edit again. From a remote ref use `git switch --no-track -c <branch> origin/<base>`:
  without `--no-track` the base becomes the upstream and an IDE's push lands there. On such a branch the hook warns; fix it with `git branch --unset-upstream`. Changes made through the shell (sed,
  generators, `git apply`) aren't blocked: switch to a branch before committing, or the commit is on no branch.
- Shell commands that name a main checkout, the stack (by path or by its folder name), the whole root folder,
  `~/.stackfork`, the sfk package or `.claude` settings, or that drop `CLAUDECODE`, are blocked by a hook; work in
  `repos/` (`sfk path <Folder>`) and use `sfk` commands for the rest (`sfk ls --json`).
- The snapshot is read-only, and so is the stack but its six core files. An edit there changes main and every
  workspace at once: ask first. Other stack changes are made in the stack's repo in a separate session. Either
  reaches the workspace on its next `sfk up` (after `sfk down`).
- **Ports:** ask `sfk url` instead of computing them. A `shared-ports` resource (in `sfk ls <id>`) keeps main's
  ports in every stack, so only one stack at a time can run it: if its start fails with "address already in use",
  tell the user which stack runs it (`sfk ls`); don't stop it yourself. A port of a pool endpoint (a list in `ports`, for a
  callback that allows only some local ports) is picked when the resource starts: `sfk url` shows it after that, and a start
  that finds the whole list taken names who holds each port (`sfk doctor` lists them too).
- **Missing projects:** a modeled project that isn't in the worktree (a branch that predates it) is left out of the
  stack, and the AppHost log says so.

## External systems: `ext`, `doctor`, `check`

Deployed services (`externals.jsonc`, named `<env>-<svc>`) and connection strings are the same for every stack,
so they are not in the dashboard; `sfk` has them.

- **A URL or an address:** `sfk ext` (list) or `sfk ext <name>`.
- **A secret from `Secrets`** (a client secret, a key no service uses): `sfk ext --secrets` lists the names,
  `sfk ext Secrets:<name> --copy` (or `--reveal`) gives one value. Never read `secrets.jsonc` for it.
- **A key or connection string itself:** only when a tool really needs the raw value. `sfk ext <name>` hides it
  unless `--reveal`, which prints it into the transcript: ask the user first, never run it in the user's terminal
  tabs to get around that, and never copy the value into files, commits or messages. `--copy` puts it on the
  clipboard instead.
- **Is it up, does the login work:** `sfk doctor`; `--only` picks parts, comma-joined: `machine` (tools, `aspire doctor`: dev certificate, DCP), `stack` (the stack's files, ports, hooks, modules), `net` (the VPN and the external systems); `--ext <name>` checks just that system. An `off` line is a local system that isn't running (fine
  unless you need it). If internal hosts don't answer and doctor reports the VPN down, ask the user to turn it on.
- **After editing a stack file, `secrets.jsonc` or `personal.jsonc`:** `sfk check [<id|main>]` reports errors and warnings
  (a missing or unused secret); `sfk check --explain <service>` shows where each of its variables comes from,
  without values.

## `--json`

Every command but `aspire` and `hook` takes `--json`: stdout is NDJSON, each line `{"schema":1,"type":...}`, and
the last line is a `result` (`command`, `data`) or an `error` (`code`, `message`). Read the data with
`sfk ls --json | tail -n 1 | jq .data`. Check `code` and the exit code (0 done, 1 failed, 2 usage or bad id),
never the English text. `sfk ls <id> --json` gives `resources: [{name, state, health, healthReason, startedAt, urls, targets, repo,
healthPath, otel, sharedPorts, commands, usedBy, switches}]` (`healthReason`: why its checks fail; `usedBy`: the services
whose `uses` point at it); `switches.<dep>` has `current`, `options`, `default`, `chosen`,
`switched` (current differs from the default) and `unavailable`.

## Keep `describe`/`logs` output cheap

`aspire describe` with no resource returns full state for every resource at once: every env var, every command,
every URL, and the complete exception stack trace of any unhealthy health check. That runs to tens of KB. Even
scoped to one resource it carries the env map and URL/volume/relationship noise.

- **Always redirect, then filter; never read the raw file.** Use `mktemp`, not a fixed name: parallel calls writing
  the same path race each other. `<skill-dir>` is this skill's base directory (shown when the skill loads).
  ```bash
  state=$(mktemp)
  sfk aspire describe web --format Json > "$state"
  python3 <skill-dir>/scripts/resource_state.py "$state" web
  ```
  The script drops env maps and health-check exceptions and prints one JSON line per matching resource: `name`,
  `state`, `health`, and any `target.*` properties (to confirm a `switch-*` took effect). With a name it also
  prints `commands`: the exact names for `sfk aspire resource <r> <command>`. The display names ("Switch api
  target ...") are not valid command names. No name after the file summarizes every resource.
  For a quick table without a file, `sfk ls <id|main>` shows the same state and targets. On Windows these commands
  run in Git Bash; call the script with `python` where `python3` is missing.
- **Search logs, don't read them.** `sfk aspire logs <resource> --search "..." --tail 50`: a build of a .NET
  service prints pages of restore warnings before anything useful. `--search "error"` for a general failure, a
  specific code once you know it. Redirect to a file first if the match may not stay narrow.
- **Verify what you touched, not the fleet.** `sfk aspire resource <r> <cmd>` prints a short confirmation or an
  error; `describe` afterwards only the resources that action affected.

## Health and telemetry aren't uniform

`sfk ls <id|main>` says per resource what is real:

- **CHECK** is the HTTP health path; `none` means the stack has no health check for it, and `describe` will only
  show it as started/exited, never healthy/unhealthy: judge from its console logs whether it came up.
- **`otel`** resources send OpenTelemetry: `sfk aspire otel logs <resource>` / `sfk aspire otel traces
  <resource>` (`--search`, `--severity`, `--trace-id` work as in `logs`). Everything else has console logs only
  (`sfk aspire logs`).

## Switching a dependency's target

A resource with more than one place a dependency can point exposes `switch-<dependency>`: in the dashboard, or
`sfk aspire resource <resource> switch-<dependency> --value <target>`. It restarts that one resource, not the
AppHost. The targets are `local` (a service of the stack), each environment of that dependency in the stack's
`externals.jsonc`, or the resource's own `uses.envByTarget` in `services.jsonc`; the secrets and connection strings
they name come from the stack's `secrets.jsonc` and `personal.jsonc` (gitignored), the source of truth. A workspace snapshot
reads the same file, so **an edit there changes main and every workspace**: ask before editing it.

If a dependency you just switched to a local target isn't running yet, start it too: it won't come up on its own.

`sfk targets <id> <svc>.<dep>=<target>` sets the target a dependency starts on, also before the first `sfk up`;
it is kept across starts, and a dashboard switch is saved too (a value that is no target of it fails). `sfk targets <id> --json`
lists every dependency with its targets, default and choice; `<svc>.<dep>=` goes back to the default. On a running stack it switches the
resource as well.

**Switch before start, not after.** `switch-*` works on a `NotStarted` resource; it updates what the next `start`
uses. Starting first and switching after forces a restart (and a rebuild, for a project). Check the state first:
`NotStarted`, switch then start; already `Running` with the wrong target, just switch.

## Ad hoc env vars

`sfk aspire resource <resource> set-env --key <k> --value <v>` / `unset-env --key <k>` set or clear a raw env var
on a resource without touching any file. In memory only, gone on the next start of the AppHost: for a one-off
override, not anything that must persist.
