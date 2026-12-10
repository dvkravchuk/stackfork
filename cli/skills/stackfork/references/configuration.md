# Configuring a stack

A stack is a folder of config files; stackfork generates the Aspire AppHost and does the rest. Read this before
adding a service, a dependency, a hook or a secret. The CLI's own keys of `stack.jsonc` (`repos`, `workspace`,
`rm`, ...) are in the stackfork REFERENCE.md.

```text
<stack>/
├── stack.jsonc            name, root, repos, hooks, the CLI's sections
├── services.jsonc         groups and services
├── externals.jsonc        deployed services and shared systems
├── secrets.jsonc          gitignored: connection strings and secrets
├── secrets.example.jsonc  in git: the same names, no values
├── personal.jsonc         gitignored: your own values
├── tools/                 scripts its hooks run
└── skills/                skills about this stack
```

All files are JSONC (comments allowed) with camelCase keys. An unknown key or a broken reference stops the AppHost
with every error listed. After any change run `sfk check`; `sfk check --explain <service>` shows where each variable
of a service comes from.

## Rules

- Never change a repo of the stack from here: the stack only points at them by path.
- Paths start with the repo folder under `root`; never an absolute path, never a `ProjectReference`.
- A secret never goes in a tracked file: the stack files reference it with `{secret:<name>}` or `{cs:<name>}`.
- Add services to `services.jsonc`, never with C#. A stack needs its own AppHost only for what the files can't say:
  `appHost` in `stack.jsonc` names it, and generation stops.
- Every resource is explicit-start and its endpoints are not proxied, unless `autoStart` says otherwise.

## Where things go

| What | File |
|---|---|
| A service, its ports, env and dependencies | `services.jsonc` |
| A deployed URL or a shared system | `externals.jsonc` |
| A hook, a repo | `stack.jsonc` |
| A connection string or a key | `secrets.jsonc` |
| Your own default target or value | `personal.jsonc` |

## Adding a service

One entry under `services` in `services.jsonc`:

```jsonc
"reporting-api": {
  "project": "Billing/src/Reporting.Api/Reporting.Api.csproj",
  "launchProfile": "https",
  "group": "billing",
  "health": "/alive"
}
```

Every service gets explicit start, unproxied endpoints and `set-env`/`unset-env`; its env and dependencies are `env`
and `uses` in the same entry. A new repo needs nothing more than its `repos[]` entry: the path starts with its folder.
Prefer `/alive` over `/health` when both exist: `/health` often polls external systems too, so an unrelated outage
looks like a broken local stack.

| Field | Meaning |
|---|---|
| `project` / `yarn` / `npm` / `python` / `command` / `image` / `dockerfile` | exactly one: `<RepoFolder>/<path>.csproj`; `<RepoFolder>[/dir]` (a yarn or npm app, `script` picks the script); `<RepoFolder>/<path>.py` (Aspire makes `.venv` and installs `requirements.txt`); an executable on PATH (with `cwd`, run in `<RepoFolder>[/dir]`, else in the stack folder); a container image such as `redis:7`; `<RepoFolder>/<path>/Dockerfile` (its folder is the build context) |
| `cwd` | only with `command`: `<RepoFolder>[/dir]` to run it in, so a workspace runs its own worktree |
| `containerPorts` | only with `image` or `dockerfile`: `{"<endpoint>": <port inside the container>}`; `ports` is the host port in main, a workspace moves it into its window |
| `script` | yarn or npm script, default `start` |
| `launchProfile` | omitted = no profile; must exist in the project's `Properties/launchSettings.json` |
| `ports` | `{endpoint: port}`: creates the endpoint or moves the profile's one; never proxied. `{endpoint: [port, ...]}`: a pool endpoint, see Workspaces |
| `workspacePorts` | `{endpoint: offset}`: `PortStart + offset` in a workspace; other endpoints get a port from the window |
| `sharedPorts` | `true`: keeps its main ports in a workspace too, so only one stack at a time can run it |
| `args` / `workspaceArgs` | always / workspace only, with templates |
| `url` / `apiKey` | `{url}` and `{apiKey}` of its `local` target for consumers; `url` defaults to `{self.https.url}`, else `{self.http.url}`. A trailing slash or path is written out |
| `env` / `workspaceEnv` | `{VAR: template}`, always / workspace only; `:` in a name nests (`Api:Url` is `Api__Url`) |
| `uses` | `{dependency: entry}`, see below |
| `group` | parent in the dashboard: a key of `groups` or another service |
| `health` | HTTP health path, on https if the service has it, else http |
| `home` | the app's path; needs `ports` and `workspacePorts` on its endpoint |
| `icon`, `autoStart`, `otel` | dashboard icon; start with the AppHost; sends OpenTelemetry (read by the CLI) |

`groups` in the same file are dashboard folders with no process: `{name: {icon}}`.

## Dependencies and targets

A service's own values go in `env`. What it takes from another service or from shared infrastructure goes in `uses`,
keyed by the dependency:

```jsonc
"uses": {
  "sql": { "default": "sql-dev" },
  "orders-api": { "default": "dev", "env": { "OrdersConfig:Url": "{url}", "OrdersConfig:ApiKey": "{apiKey}" } },
  "portal": { "from": "web", "default": "dev", "env": { "PORTAL_URL": "{url}" } }
}
```

| Field | Meaning |
|---|---|
| `from` | the service or `externals.jsonc` entry, when the key is an alias |
| `default` | the startup target; required with 2+ targets |
| `env` | `{VAR: template}` with the target's variables; replaces the external's `env` |
| `envByTarget` | `{target: {VAR: template}}`: alone a switch of its own; next to a dependency, extra targets (`"repo": {}` sets nothing) |

Targets are never narrowed per consumer:

- `local` when the dependency is a service in `services.jsonc` and its project is in the checkout (`{url}`, `{apiKey}`
  from its `url`/`apiKey`);
- each environment of its `externals.jsonc` entry, with that environment's variables.

A `uses` entry with neither its own `env` nor an external `env` to fall back on is an error.

2+ targets give a `switch-<dependency>` command that restarts just that resource. `target.<dependency>` in `describe`
shows the current one. `set-env`/`unset-env` set a raw variable in memory and win over everything above.

When the default isn't available (its service isn't in this checkout), the dependency starts on `<default>
(unavailable)` and sets nothing, and the AppHost log says so: nothing moves to another environment on its own. A
target whose secret, connection string or config value is missing is left out of the choices; when it's the default,
the resource fails to start and names what is missing.

## `externals.jsonc`

Deployed services and shared systems: `{name: {<environment>: {variable: template}}}`. Any key of an environment is a
variable a consumer can use as `{key}`; `url` and `apiKey` are the usual ones, and `health` is not a variable but the
path `sfk doctor` checks on an http(s) `url`. The reserved key `env` is not an environment: it's the `{VAR: template}`
a consumer gets when its `uses` entry has no `env`. It's in git, so `apiKey` can only be a `{secret:<name>}` reference;
a literal stops the AppHost.

## Templates

| Token | Value |
|---|---|
| `{<variable>}` | in a `uses` env: the selected target's variable |
| `{self.url}`, `{self.apiKey}`, `{<service>.url}`, `{<service>.apiKey}` | the service's `url`/`apiKey` |
| `{self.<endpoint>.<port\|targetPort\|host\|url>}`, same with `<service>` | an endpoint, the workspace's port in a workspace |
| `{secret:<name>}` | `Secrets:<name>` in `secrets.jsonc` |
| `{cs:<name>}`, `{cs:<name>:user\|password}` | `ConnectionStrings:<name>`, or the user or password in its URI |
| `{cfg:<path>}` | a non-secret value (`Personal:...`); not `Secrets` |
| `{stack.dir}` | the stack folder (a workspace's snapshot) |
| `{workspace}`, `{-workspace}`, `{-ws}` | the workspace name, `-<name>` and `-ws-<name with every - as _>`; all empty in main |

A token naming a service that isn't in this checkout leaves its variable unset, with a warning. Secrets and connection
strings are read when the resource starts, so an edit applies on its restart.

## `secrets.jsonc` and `personal.jsonc`

Gitignored, one copy for main and every workspace: ask before editing them. Values only; what the stack does is in the
stack files.

`secrets.jsonc`:

- `ConnectionStrings`: databases, brokers, storage, with their credentials;
- `Secrets`: every other secret. Keys of deployed services are `<service>-<env>` (`<service>` when all its environments
  share one); a local key that differs from all of them is `<service>-local`.

`personal.jsonc`, loaded after it, so it wins:

- `Personal`: your own non-secret values;
- `Services:<service>:uses:<dependency>:default`, `Services:<service>:env:<VAR>`: your own default target or value, over
  `services.jsonc` (same path; no arrays, they merge by index).

The AppHost checks the shape at start: any other section or path stops it with every error listed, and so does a
secret in `personal.jsonc`. `Services` only names services and `uses` entries that `services.jsonc` has. Keep
`secrets.example.jsonc` in step with the names.

## Hooks

`hooks` in `stack.jsonc` pairs a command that creates something a stack uses with the one that removes it:

```jsonc
"hooks": [ { "when": "queue=personal",
             "up": "dotnet run --file tools/queue.cs -- up {cfg:Personal:Prefix}{-ws}",
             "rm": "dotnet run --file tools/queue.cs -- down \"{cfg:Personal:Prefix}{-ws}\"" } ]
```

- `up` runs in the AppHost before a resource starts whose current target for the dependency is the given one: once per
  AppHost run per hook; later matching starts skip it, and a failed run is retried on the next one.
- It runs as `sh -c` in the stack folder (a workspace's snapshot), with the tokens above and env `STACKFORK_ID`,
  `STACKFORK_STACK`, `STACKFORK_STACK_DIR`, `STACKFORK_ROOT`, `STACKFORK_PORT_START`, `STACKFORK_APPHOST_DIR`,
  `STACKFORK_SECRETS` and `STACKFORK_PERSONAL`.
- The resource waits for it (120 s); a failure is a warning in the resource's console log, and the resource starts anyway.
- In a workspace `up` adds its `when` to `hooks.done` just before it runs (a failed `up` too) in the snapshot; `rm` is for `sfk rm` and `sfk gc`,
  which run it only for a hook listed there.
- Commands come from PATH, and a Homebrew tool in `/opt/homebrew/sbin` often isn't on it: add that in the hook.

## Workspaces

`sfk up` runs a snapshot of the stack with `appsettings.Workspace.json` next to its generated AppHost. The snapshot has
no `secrets.jsonc` or `personal.jsonc`: it reads main's. Stack changes are made in the stack folder and reach a workspace
on its next `sfk up` (after `sfk down`).

- Every repo path must be under the workspace's `repos/`, or the AppHost refuses to start.
- Endpoints drop their fixed ports: `workspacePorts` gives `PortStart + offset`, the rest get a port from the window.
- A service that ignores `ASPNETCORE_URLS` needs its port from `workspaceEnv` or `workspaceArgs`.
- Endpoint tokens follow the workspace's ports.
- A pool endpoint, `"https": [5000, 5100, 5200]` in `ports`, is for a callback that allows only some local ports (an
  identity provider's redirect URIs). It is the same in main and every workspace, and isn't an Aspire endpoint: its
  tokens (`{self.https.url}`, `{self.https.port}`, ...) take the first port of the list that no other running stack
  holds and nothing listens on, when the resource starts. Use them only in the `envByTarget` entry that needs the
  port, and only that target takes one. The resource keeps its port across restarts until its AppHost stops or a
  `switch-<dependency>` gives it back; the URL shows in the dashboard, and `<hub>/ports/<port>.json` names the holder
  for `sfk url`, `sfk ls <id>` and `sfk doctor`. With the whole list taken the start fails and names each holder. No
  port of a list may be another `ports` entry or inside `ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE`, and `workspacePorts`
  can't move it.
- A project missing from a worktree (a branch that predates it) isn't registered; the AppHost log says so.
- Isolate a shared resource with `{workspace}` or `{-ws}`, such as a vhost or a topic prefix, plus a hook that creates it
  and removes it.
