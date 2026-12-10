# Stackfork.Hosting

The library an Aspire AppHost references to work with [stackfork](https://github.com/dvkravchuk/stackfork).
The same AppHost then runs either as **main** (the original checkouts on the original ports) or as a
**workspace stack** that `sfk up` starts for one task, over that workspace's git worktrees and its own port window.

```sh
dotnet add package Stackfork.Hosting
```

It needs Aspire 17: an AppHost on `Microsoft.NET.Sdk` with `Aspire.Hosting.AppHost` 17.x, and the Aspire CLI 17.

`AppHost.cs`:

```csharp
using Stackfork.Hosting;

DistributedApplication.CreateBuilder(args).AddStack().Build().Run();
```

A TypeScript AppHost (`apphost.mts`) lists the package in `aspire.config.json`
(`"packages": { "Stackfork.Hosting": "<version>" }`) and calls the same method from the generated SDK:

```ts
import { createBuilder } from './.aspire/modules/aspire.mjs';

const builder = await createBuilder();
await builder.addStack();
await builder.build().run();
```

`AddStack()` reads `stack.jsonc`, `services.jsonc` and `externals.jsonc` from the AppHost's parent folder.

Check mode: with `STACKFORK_CHECK=<file>` in the environment (`-` for stdout), or `--check` on a C# AppHost's
command line (`dotnet run -- --check [--explain <service>]`), `AddStack()` adds no resource. It checks those files
and `secrets.jsonc` and `personal.jsonc`, writes `{"errors": [], "warnings": [], "explain": []}` and ends the process, exit 1 on
an error. Warnings are a `{secret:}`, `{cs:}` or `{cfg:}` the settings lack and a secret nothing references;
`STACKFORK_EXPLAIN=<service>` (or `--explain`) lists where each of the service's variables comes from, as templates.
`sfk check` and `sfk doctor` use it.

The CLI (`sfk`) installs from npm: `npm i -g stackfork`. CLI and library share one version.

Docs: https://dvkravchuk.github.io/stackfork/

## Aspire notes

- `GetChildren()` returns direct children only: a nested config path needs `AsEnumerable(makePathsRelative: true)`.
- `WithCommand`'s `executeCommand` takes one parameter (`ctx`), not `(ctx, ct)`.
- The dashboard's Resource panel shows only known property keys: custom `Properties` never render there, though
  `aspire describe` reads them. For visible live state, rewrite `ResourceCommandSnapshot.DisplayName`.
- `ilspycmd -t <Type> <dll>` shows undocumented APIs: the real types are in `Aspire.Hosting.dll`, not
  `Aspire.Hosting.AppHost.dll`.
