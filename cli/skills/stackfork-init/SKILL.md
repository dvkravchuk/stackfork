---
name: stackfork-init
description: Create a new stackfork stack from existing project repos. Reads each repo (.NET solutions and launch profiles, package.json scripts, Vite, Angular, Node, Python, Rust; appsettings.*.json, .env files and the code that reads them), works out the services, their ports, what they call and which environments (local, dev, stage) each dependency points at, then writes stack.jsonc, services.jsonc, externals.jsonc, secrets.example.jsonc, secrets.jsonc and personal.jsonc and validates them with sfk check. Use when the user asks to set up stackfork, create, generate or bootstrap a stack for some repos ("set up stackfork for these repos", "create a stack for ~/src/shop", "make me a stack.jsonc"), or to add a whole new repo with several services to a stack. For one more service, target or secret in a stack that exists, or for running a stack, use the stackfork skill.
---

# stackfork-init

Turns a set of repos into a stack folder. You read the repos, ask the user only what the code can't tell, write the
files, and validate them. You never change a repo, never invent a secret, never put a secret in a file that is
committed, and never register the stack: the user runs `sfk stacks add` (it refuses inside an agent session on purpose).

Load the stackfork skill and read its `references/configuration.md` before writing anything: it is the contract for
every key used here. `references/repos.md` (next to this file) says what to read in each kind of repo.

## 1. Ask first, in one message

Ask these together, each with your default, then go on:

1. **Repos.** The folders, or one parent folder (then every git repo directly under it). They must sit under one
   parent, the stack's `root`; if they don't, ask the user to clone or move them there. Don't symlink.
2. **Stack folder and name.** Default: `<root>/<Name>.Stack` with `"root": ".."`, the name from the repos' common
   prefix or the product (`Acme.Stack`, registered as `acme`). Elsewhere, `root` is the relative path from the stack
   folder to the repos' parent (`"../repos"`). If the folder already has a `stack.jsonc`, stop: extend
   it with the stackfork skill instead.
3. **Environments.** Which deployed environments the services talk to besides local. Default: the ones the repos'
   config files name (`appsettings.Staging.json`, `.env.stage`, `environment.dev.ts` -> `dev`, `stage`).

Everything else comes from the code. What stays unclear waits for step 4, asked once.

## 2. Read the repos

Per repo (details per kind in `references/repos.md`):

```bash
git -C <repo> symbolic-ref --short refs/remotes/origin/HEAD   # origin/main -> "base": "main"; none: the current branch
git -C <repo> ls-files | grep -Ei '\.(csproj|sln|slnx)$|launchSettings\.json$|appsettings.*\.json$|package\.json$|angular\.json$|vite\.config\.|pyproject\.toml$|requirements.*\.txt$|Cargo\.toml$|docker-compose.*\.ya?ml$|compose\.ya?ml$|\.env'
git -C <repo> ls-files --others --ignored --exclude-standard --directory | grep -Ei 'appsettings\..*\.json|\.env|\.local\.'
```

The last line lists local config files git ignores: candidates for `repos[].copy` (a worktree starts without them).
Open them for key names only; never repeat a value from them.

Note for every runnable thing: kind, path, the port it listens on, its health path, and every setting it reads
(config files, and the code: `Configuration["..."]`, `GetConnectionString`, `IOptions` sections,
`process.env.X`, `import.meta.env.VITE_X`, `os.environ`, `env::var`). Skip test projects, class libraries,
`*.AppHost` and `*.ServiceDefaults` projects; an existing AppHost's `Program.cs` is still the best map of which
services call which.

**Service names**: kebab-case, the name the team already uses (a deployed host `catalog-api.dev.example.com`, a key
`Services:catalog-api`), else from the project: `Customers.Api` -> `customers-api`, the Vite app of
`Shop.Web.Client` -> `shop-web`.

## 3. Turn it into entries

**Runner** (one per service; `npm`, `python`, `cwd`, `image` and `dockerfile` are newer: use them only when the field table in
`configuration.md` lists them):

| Found | Entry |
|---|---|
| ASP.NET project with `Properties/launchSettings.json` | `"project": "Shop/src/Shop.Api/Shop.Api.csproj", "launchProfile": "<profile>"` |
| .NET project without one | `"project"` + `"ports": {"http": <port>}` |
| package.json app, yarn.lock | `"yarn": "<Repo>[/dir]", "script": "<script>"` |
| package.json app, npm or pnpm | `"npm"`, same shape; without `npm`, `yarn` when the machine's yarn is 1.x (`yarn --version`), which runs any repo's scripts |
| Python | `"python": "<Repo>/<dir>/app.py"` |
| Rust, Go, anything else | `"command": "cargo", "args": ["run"], "cwd": "<Repo>[/dir]"` |
| Redis the code needs locally | `redis-local`: `command: redis-server` (shape below) |
| A service the team runs only as a container (a Dockerfile, no other way to start it) | `"dockerfile": "<Repo>/Dockerfile"`, `ports` (host) and `containerPorts` (inside); only when the user wants containers |

Without `python` or `cwd` a `command` runs in the stack folder, and no template names a repo's folder, so a workspace
can't run that service: leave it out, and name it in step 4 as waiting for a newer stackfork. Never point a
`command` at `../<Repo>/...`: it works in main only.

**Launch profile**: the one with `"commandName": "Project"` and `ASPNETCORE_ENVIRONMENT=Development`; between
`https` and `http`, take `https` when the app has HTTPS redirection or auth callbacks, else `http`. Its
`applicationUrl` gives the endpoints; add no `ports` then. Profiles that differ by environment (`Api.Development`,
`Api.Staging`) mean the service itself switches config: take the local/Development one and model the other
environments as targets.

**Ports**: keep the port the repo already uses (launch profile, `server.port` in `vite.config`, `serve.options.port`
in `angular.json`, `PORT` default in code): teammates, CORS lists and auth callbacks know it. No port anywhere:
give one from a block that nothing listens on (`lsof -nP -iTCP:<port> -sTCP:LISTEN`) and no other stack's
`services.jsonc` uses, 5100 up, apps first, then in the plan's order; stay below 10000 (main's free-port range and
the workspace pool are above). Two services on one port: keep the older one's, move the
other, say so in step 4. A JavaScript dev server or a plain process doesn't read Aspire's port: pass it, in main and
in a workspace, the way it takes one (`env: {"PORT": "{self.http.targetPort}"}`, Vite and Angular
`"args": ["--port", "{self.http.targetPort}"]`, npm `["--", "--port", ...]`). An ASP.NET project with
`Kestrel:Endpoints` in its appsettings ignores `ASPNETCORE_URLS`: add
`"workspaceEnv": {"Kestrel:Endpoints:Http:Url": "{self.http.url}"}` per endpoint.

**Apps**: a service a person opens in a browser (an SPA, an MVC site) gets `"home": "/"` (or its start path),
fixed `ports` and `"workspacePorts": {"http": <n>}`, n = 0, 1, 2... per app.

**Health**: the path the service maps: `/alive` over `/health` (Aspire ServiceDefaults map both in Development;
`/health` also polls the dependencies), else `MapHealthChecks("<path>")`, `app.get('/health')`, ... ; `/` for a
frontend. A path behind auth middleware answers 401 and keeps the service Unhealthy: take another or leave
`health` out. Nothing mapped: leave it out. **otel**: `true` when it exports OTLP (ServiceDefaults with
`UseOtlpExporter`, an `@opentelemetry/exporter-*-otlp*` or `opentelemetry-exporter-otlp` dependency).

**Group**: a service only one other service needs (a worker, a backend of one app) goes under it,
`"group": "<that service>"`; a repo with several peers gets a `groups` folder of its name. Local systems
(`redis-local`) stay at the top.

### Settings become `env`, `uses` and externals

Sort each setting a service reads. The file tells the environment (`appsettings.json` base,
`appsettings.Development.json` and `.env.development` local or dev, `appsettings.Staging.json` and `.env.staging`
stage), and in a Development file the host tells which: `localhost` is local, anything else is dev. A dependency
that is local in Development and deployed in Staging has no known dev value: ask for it in step 4.

| The setting | Becomes |
|---|---|
| The URL of another service of the stack (its local port, or a deployed host by its name) | `uses` that service; its deployed URLs go into an `externals.jsonc` entry of the same name |
| A connection string (`ConnectionStrings:*`, `Server=`, `Host=`, `postgres://`, `amqp://`, `mongodb://`, `Endpoint=sb://`, `AccountEndpoint=`, `DefaultEndpointsProtocol=`, Redis `host:port`) | `ConnectionStrings:<system>-<env>` in `secrets.jsonc`, used through `{cs:<name>}` |
| An API key, client secret, password, token | `Secrets:<service>-<env>` in `secrets.jsonc`, used through `{secret:<name>}` |
| A deployed system outside the stack (a third-party API, another team's service) | an `externals.jsonc` entry per environment, `uses` with default `dev` |
| The CORS origin of a frontend of the stack | `env`: `"Cors:Origin": "{shop-web.http.url}"` |
| A queue, topic, vhost, database or folder name shared by everyone on an environment | `env` with `{workspace}` or `{-ws}`, see Workspaces |
| Anything else (feature flags, log levels, timeouts) | nothing: the repo's own config keeps it |

A setting the code reads that has no value in any file (it comes from the environment in deployment) is sorted by
its name and how the code uses it: a `*Url` it calls is a service of the stack when one serves that route, a
`host:port` a client of Redis opens is `redis-local`, an origin passed to CORS is the frontend's URL.

A dependency with targets in two or more places (`local` and `dev`, `dev` and `stage`) is a `uses` entry, which gives
the service a `switch-<dependency>`. A service called through a setting pair (`CatalogApi:Url` with
`CatalogApi:ApiKey`, a key header) is a `uses` entry too, even with only `local` known: such a setting exists to be
pointed at a deployed copy. A frontend pointed at its own backend can be a plain env token,
`"API_URL": "{shop-api.http.url}"`.

**A service calling a service** (`shop-api` in repo Shop reads `CatalogApi:Url`: `https://localhost:7102/`, the port of
`catalog-api` in Shop.Platform, in `appsettings.Development.json`; the deployed hosts in `appsettings.Dev.json` and
`appsettings.Staging.json`):

```jsonc
// services.jsonc, shop-api
"uses": { "catalog-api": { "default": "local", "env": { "CatalogApi:Url": "{url}", "CatalogApi:ApiKey": "{apiKey}" } } }
// externals.jsonc: same name as the service, so its targets are local, dev and stage
"catalog-api": {
  "dev": { "url": "https://catalog-api.dev.example.com/", "apiKey": "{secret:catalog-api-dev}", "health": "/alive" },
  "stage": { "url": "https://catalog-api.stage.example.com/", "apiKey": "{secret:catalog-api-stage}", "health": "/alive" }
}
```

Default target, the first that holds: `repo` (below) for a value the repo's own dev config already holds; `local` for a
service of the stack; a deployed environment whose values the user gave. Never a target whose secret is still
empty: the service would fail to start. The callee's `url` is what callers expect in the setting:
`"url": "{self.https.url}/"` when they append paths to it, the full endpoint (`"{self.http.url}/quote"`) when they
call it as is. Its `apiKey` (`"{secret:catalog-api-local}"` or a literal dev key the repo already has) only when it
checks one. Map the caller's key setting to `{apiKey}` all the same: it is empty on `local` and set on a deployed
target.

**A connection string with dev and stage values** (`ConnectionStrings:ShopDb` in `appsettings.Development.json` and
`appsettings.Staging.json`). Used by two or more services with the same variable: a shared entry with `env`.
Used by one service, or under different names: `envByTarget` in that service.

```jsonc
// externals.jsonc
"sql": {
  "env": { "ConnectionStrings:ShopDb": "{cs}" },
  "dev": { "cs": "{cs:shop-sql-dev}" },
  "stage": { "cs": "{cs:shop-sql-stage}" }
}
// services.jsonc, each consumer
"uses": { "sql": { "default": "dev" } }
// or, one consumer only
"uses": { "ledger-db": { "default": "dev", "envByTarget": {
  "dev": { "ConnectionStrings:Ledger": "{cs:ledger-db-dev}" },
  "stage": { "ConnectionStrings:Ledger": "{cs:ledger-db-stage}" } } } }
```

When the repo's own Development config already holds a working dev value, add a `repo` target that sets nothing
and make it the default: the service runs as it does from the IDE, and `dev`/`stage` work once their secrets are
in `secrets.jsonc`: `"sql": { "default": "repo", "envByTarget": { "repo": {} } }` next to the shared entry.

**Local systems**: Redis that is local (`localhost`, or no value at all) becomes a stack service; its deployed
values, if any, are more targets of the same dependency (`envByTarget`: `"local": {"Redis": "localhost:{redis-local.tcp.port}"}`,
`"stage": {"Redis": "{cs:catalog-redis-stage}"}`):

```jsonc
"redis-local": {
  "command": "redis-server",
  "args": ["--port", "{self.tcp.targetPort}", "--save", "", "--appendonly", "no"],
  "ports": { "tcp": 6380 }, "icon": "Database", "autoStart": true
}
// consumers: "Redis:ConnectionString": "localhost:{redis-local.tcp.port}"
```

A database or broker on localhost (a compose file, a local install) is a `local` environment of its externals entry
with connection string `<system>-local`; the stack doesn't run it.

**Workspaces**: a name shared by everyone on an environment (a RabbitMQ vhost, a topic prefix, a temp folder) gets
`{workspace}` (empty in main) or `{-ws}` in its value, so each workspace has its own. Something has to create it
before the service starts: propose a hook pair (`when`, `up`, `rm` in `stack.jsonc`; see `configuration.md`), and
write it only when the user says yes. When you can't tell where it lives or how to create it (a topic name with no
broker in sight), leave the setting alone and list it for the user: a `{-ws}` name nothing creates breaks the workspace. `when` is `<dependency>=<target>` of a `uses` entry: `up` runs, in main too
(`{workspace}` empty), before a service whose `uses` has that dependency on that target starts, so a thing the
callee itself needs hangs on its callers' `uses` (`"when": "rabbitmq=local"`, `"when": "catalog-api=local"`).
`sfk check` doesn't match `when` against the `uses` entries: a typo never runs. Check it by hand.

## 4. Confirm the plan, in one message

Show a table: service, runner and path, ports, health, `uses` with their targets and default. Under it, every guess
with your recommendation (a port you picked, a default target, a profile, a service you left out), and the secrets
by name (`ConnectionStrings:shop-sql-dev`, `Secrets:catalog-api-stage`) with where each was seen. For each secret
ask: the user gives the value, or it stays empty (its target is left out until it's filled). A value already in a
repo's committed dev config may be copied into `secrets.jsonc` only on a yes. Never print a secret in the chat.

## 5. Write the files

```jsonc
// stack.jsonc
{
  "name": "Acme.Stack",
  "root": "..",
  "repos": [
    { "folder": "Shop", "base": "main", "copy": ["src/Shop.Api/appsettings.Local.json"] },
    { "folder": "Shop.Platform", "base": "main" },
    { "folder": "Shop.Web.Client", "base": "develop", "setup": ["yarn install --frozen-lockfile"] },
    { "folder": "Ledger", "base": "main" }
  ]
}
```

- `repos[].copy`: the ignored local files a service needs to start (step 2), never build output.
- `repos[].setup`: a JavaScript repo's install (`yarn install --frozen-lockfile`, `npm ci`, `pnpm install --frozen-lockfile`); `node_modules` in `copy` instead when installs are slow.
- `vpn` (the VPN's name) when the deployed hosts are internal; `tools`: CLIs a hook needs.
- `services.jsonc`: `groups`, then `services`, local systems first, then by repo.
- `externals.jsonc`: deployed services and shared systems; an `apiKey` there is always `{secret:...}`. Write it even
  when nothing goes in it (`{}`): a stack with `uses` turns the Targets module on, which wants the file.
- `secrets.example.jsonc` (committed): every name, values describing what goes there:
  `{ "ConnectionStrings": { "shop-sql-dev": "<SQL Server, dev>" }, "Secrets": { "catalog-api-dev": "<catalog-api key, dev>" } }`.
- `secrets.jsonc`: the same sections with only the values the user gave; a name without a value is left out. Write
  it even when empty: `sfk ext` and `sfk doctor` need it.
- `personal.jsonc`: `{}`, or `Personal` values the user gave (a personal prefix).
- `.gitignore`: `secrets.jsonc` and `personal.jsonc`.

## 6. Validate

```bash
sfk check --stack <stack folder>                       # errors, then warnings
sfk check --stack <stack folder> --explain shop-api    # where each variable comes from, per service with uses
sfk doctor --only stack --stack <stack folder>
```

Both take a stack folder that isn't registered yet. Fix every error and run again. Expected warnings: a `{cs:}` or
`{secret:}` the user hasn't filled; list them for the user, don't fill them. The first `check` restores
Stackfork.Hosting through `dotnet`, which takes a while.

## 7. Hand over

Tell the user, in this order:

1. Run in their own terminal: `sfk stacks add <stack folder> --name <name>` (it links the stackfork skills too).
2. Fill the empty secrets: `sfk config secret <name>` (`--cs` for a connection string), the value on stdin.
3. `sfk doctor`, then `sfk up main` and start a service (`sfk aspire resource shop-api start`), or `sfk new <id>` for a workspace.
4. The guesses to check (ports, default targets, left-out services) and the hooks you didn't write.

If the stack folder should be its own git repo, say so; don't `git init` it unasked.

**In a cloud session** (`sfk --version` says `mode: cloud`) the hand-over differs: nothing is registered, so skip
step 1. Secrets go in the cloud environment's variables, not secrets.jsonc: `sfk cloud env` lists the names
(`Secrets__<name>`, `ConnectionStrings__<name>`), which the user sets in the environment's settings, with dev values
only. `sfk cloud script` prints the environment's setup script (.NET, Aspire, sfk, the stack's tools and images);
give it to the user to paste, with the allowed domain it names. Add a `cloud` section to stack.jsonc when a
dependency is out of the session's reach (`"targets": { "<dependency>": "local" }`) or a service can't run on Linux
(`"skip": ["<service>"]`). Then `sfk doctor` and `sfk up`.
