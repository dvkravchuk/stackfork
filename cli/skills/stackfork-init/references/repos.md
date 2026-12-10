# What to read in each kind of repo

Paths in a service entry start with the repo folder (`Shop/src/Shop.Api/Shop.Api.csproj`). Read config files for
key names and hosts; a value that is a secret is never repeated anywhere but `secrets.jsonc`, and only on the user's yes.

## .NET

- `*.sln` / `*.slnx`: the projects. A service is a project with `Sdk="Microsoft.NET.Sdk.Web"`, a Worker
  (`Microsoft.NET.Sdk.Worker`, `OutputType Exe` with a `BackgroundService`) or an Azure Functions app
  (`AzureFunctionsVersion`). Skip `IsTestProject`, `*.Tests`, libraries, `*.AppHost`, `*.ServiceDefaults`, migrators
  and one-off tools (ask about a migrator: some stacks run it as a service).
- `Properties/launchSettings.json`: the profile (see SKILL.md); its `applicationUrl` is the ports,
  `environmentVariables` what it already sets (`ASPNETCORE_ENVIRONMENT` decides which `appsettings.<Env>.json` loads).
  A Functions app's profile has `"commandLineArgs": "--port 7071"`: add `"ports": {"http": 7071}` and
  `"workspaceArgs": ["--port", "{self.http.targetPort}"]`.
- `appsettings.json`, `appsettings.Development.json`, `appsettings.<Env>.json`: `ConnectionStrings`, sections ending
  in `Url`/`Uri`/`BaseAddress`/`Endpoint`, `ApiKey`/`ClientSecret`/`Password`, `Kestrel:Endpoints`, `Cors`. A file
  per environment (`Staging`, `Stage`, `QA`, `Dev`) is where the deployed targets come from.
- `Program.cs` and `*Extensions.cs`: `MapHealthChecks`, `MapDefaultEndpoints` (ServiceDefaults: `/health` and
  `/alive`), `AddHttpClient(... BaseAddress = config["..."])`, `GetConnectionString("...")`, `Configure<T>(section)`,
  Aspire service discovery (`https+http://catalog-api`, read from `Services:catalog-api:https:0`), `UseCors`.
- `user-secrets` (a `UserSecretsId` in the csproj): values live outside the repo; ask the user for those names.

## JavaScript and TypeScript

- `package.json`: the `scripts` (`dev`, `start`, `serve`), the lock file (`yarn.lock` -> yarn, `package-lock.json`
  -> npm, `pnpm-lock.yaml` -> pnpm), `workspaces` (a monorepo: one service per app folder), dependencies that tell
  the kind (`vite`, `@angular/core`, `next`, `express`, `fastify`, `@nestjs/core`).
- **Vite (React, Vue, Svelte)**: `vite.config.*` `server.port` (default 5173) and `server.proxy` targets (a proxy
  to `localhost:<port>` is a call to that service). Env: `.env`, `.env.development`, `.env.staging`, and
  `import.meta.env.VITE_*` in `src/`; Vite takes `VITE_*` from the process env too, so a dependency's URL goes in
  `env` (`"VITE_API_URL": "{url}"`). Port: `"args": ["--port", "{self.http.targetPort}", "--strictPort"]`.
- **Angular**: `angular.json` › `projects.<app>.architect.serve.options.port` (default 4200) and `proxyConfig`;
  `src/environments/environment*.ts` holds URLs per environment, compiled in: a target can't change them, a dev
  proxy can. When the app calls a stack service through `proxy.conf.json`, write a `proxy.conf.cjs` in the stack
  folder that reads the target from `process.env` and pass it: `"args": ["--proxy-config", "{stack.dir}/proxy.conf.cjs"]`,
  with the URL in `uses` env. Port: `"workspaceArgs": ["--port", "{self.http.targetPort}"]` next to `"ports": {"http": 4200}`.
- **Node servers** (Express, Fastify, Nest): `process.env.PORT` and the other `process.env.*` reads, `.env*` files,
  `dotenv`. Port: `"env": {"PORT": "{self.http.targetPort}"}`. Health: the route they map (`/health`, `/healthz`).
- **Next.js**: `next dev -p <port>`; `NEXT_PUBLIC_*` from `.env*`.

## Python

- `pyproject.toml`, `requirements*.txt`, `uv.lock` / `poetry.lock`: the framework (`fastapi`, `flask`, `django`) and
  the entry (`app.py`, `main.py`, `manage.py`, a `[project.scripts]` entry).
- `os.environ[...]`, `os.getenv`, pydantic `BaseSettings` fields, `.env*`, Django `settings.py` (`DATABASES`).
- Port: the code's `PORT` read, `uvicorn ... --port`, `flask run -p`. Pass it the same way:
  `"env": {"PORT": "{self.http.targetPort}"}` or an arg. The `python` runner makes `.venv` and installs
  `requirements.txt` / `pyproject.toml` itself; a `.env` file the code doesn't load means the stack sets those values.

## Rust and Go

- `Cargo.toml` (`[[bin]]`, a workspace's members), `go.mod` and `cmd/*/main.go`.
- `std::env::var("...")`, `dotenvy`, `config` crate files; `os.Getenv`, `viper` files.
- Run as `command` (`cargo run --quiet --bin <name>`, `go run ./cmd/<name>`) with `cwd` the crate or module folder;
  without `cwd`, leave it out (SKILL.md, Runner).

## Compose files and docs

- `docker-compose*.yml` / `compose.yml`: the local systems the team runs (postgres, redis, rabbitmq, mssql) and their
  ports: a `local` environment of each (connection string `<system>-local`), not a stack service, except Redis
  (SKILL.md, Local systems). Don't start containers. When this stackfork has `image` and the user wants the stack to
  run one, it becomes a service: `"image": "postgres:17"`, `"ports": {"tcp": 5432}`, `"containerPorts": {"tcp": 5432}`,
  its compose `environment` as `env` (a password through `{secret:}`).
- `README.md`, `CONTRIBUTING.md`, `docs/`: how the team runs it locally, which services go together, VPN notes.
  Trust the code over the docs when they disagree, and say so in the plan.

## Naming secrets

| What | Name |
|---|---|
| A database, broker or storage account | `ConnectionStrings:<system>-<env>`: `shop-sql-dev`, `rabbitmq-stage`, `ledger-db-local` |
| A deployed service's key | `Secrets:<service>-<env>`, or `<service>` when every environment shares one |
| A key the local service checks, different from all deployed ones | `Secrets:<service>-local` |
| A client secret, token, password | `Secrets:<what>-<env>`: `auth-client-secret-dev` |
