using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Stackfork.Hosting;

internal sealed record CurrentTargetAnnotation(string Dependency, Func<string?> Current, bool Switchable) : IResourceAnnotation;

internal static class Switches
{
    // Needs every resource of the stack: a dependency's "local" target exists only when its resource does.
    internal static void WithCatalogEnvironment<T>(
        this IResourceBuilder<T> resource, IDistributedApplicationBuilder builder, Catalog catalog)
        where T : IResourceWithEnvironment
    {
        var name = resource.Resource.Name;
        var self = new Scope(builder, catalog, name);
        // workspaceEnv follows the moved ports; a named stack on the usual ports (a cloud session) is main for it.
        var inWorkspace = builder.Stack().Workspace is { MovesPorts: true };

        // Read at every start, so a personal Services:<name>:env override in personal.jsonc applies on restart.
        resource.WithEnvironment(ctx =>
        {
            foreach (var env in inWorkspace ? new[] { "env", "workspaceEnv" } : ["env"])
            {
                foreach (var (variable, template) in Catalog.Leaves(builder.Configuration.GetSection($"services:{name}:{env}")))
                {
                    Set(ctx, variable, template, self);
                }
            }
        });

        var file = builder.Stack().Targets;
        var chosen = Chosen.ReadOrSay(file).GetValueOrDefault(name);
        foreach (var (key, use) in catalog.Uses[name])
        {
            var all = catalog.TargetsOf(use).ToList();
            var pick = chosen?.GetValueOrDefault(key);
            var picked = pick is null ? null : all.FirstOrDefault(t => t.Equals(pick, StringComparison.OrdinalIgnoreCase));
            if (pick is not null && picked is null)
                Console.WriteLine($"{name}: uses.{key} target \"{pick}\" in {file} isn't one of its targets ({string.Join(", ", all)}), so it starts on the default.");

            var targets = Targets(builder, catalog, name, key, use, picked ?? use.Default);
            var names = targets.Keys.Order(StringComparer.Ordinal).ToArray();
            var preferred = picked ?? use.Default ?? names.SingleOrDefault();

            // Nothing switches silently to another environment: a quiet move to stage is worse than an unset variable.
            var initial = preferred;
            if (preferred is not null && !targets.ContainsKey(preferred))
            {
                initial = $"{preferred} (unavailable)";
                Console.WriteLine($"{name}: uses.{key} target \"{preferred}\" isn't available here, so it starts on \"{initial}\".");
            }

            resource.WithTarget(key, names, initial, (ctx, current) =>
            {
                if (current is null || !targets.TryGetValue(current, out var target)) return;
                foreach (var (variable, template) in target.Env) Set(ctx, variable, template, self with { Vars = target.Vars });
            }, file is null ? null : value => Chosen.PersistOrSay(file, name, key, value, use.Default));
        }
    }

    private sealed record Target(IReadOnlyDictionary<string, string> Env, IReadOnlyDictionary<string, Variable> Vars);

    // A target missing a secret, connection string or config value stays only as the one it starts on, so it fails at start.
    private static Dictionary<string, Target> Targets(
        IDistributedApplicationBuilder builder, Catalog catalog, string name, string key, UseConfig use, string? preferred)
    {
        var self = new Scope(builder, catalog, name);
        var targets = new Dictionary<string, Target>();
        var environments = catalog.Externals.GetValueOrDefault(use.Source)?.Environments;
        foreach (var target in catalog.TargetsOf(use))
        {
            var service = !use.EnvByTarget.ContainsKey(target) && environments?.ContainsKey(target) != true;
            if (service && !builder.Resources.Any(r => r.Name == use.Source)) continue;
            var scope = service ? self with { Self = use.Source } : self;
            var (env, vars) = catalog.TargetOf(use, target);
            targets[target] = new Target(env, vars.ToDictionary(v => v.Key, v => new Variable(v.Value, scope)));
        }

        foreach (var (target, value) in targets.Where(t => t.Key != preferred).ToList())
        {
            try
            {
                foreach (var variable in value.Vars.Values) Templates.Expand(variable.Template, variable.Scope);
            }
            catch (InvalidOperationException e)
            {
                targets.Remove(target);
                Console.WriteLine($"{name}: uses.{key} target \"{target}\" left out: {e.Message}");
            }
        }

        return targets;
    }

    private static void Set(EnvironmentCallbackContext ctx, string variable, string template, Scope scope)
    {
        if (Templates.Expand(template, scope) is { } value)
        {
            ctx.EnvironmentVariables[variable.Replace(":", "__")] = value;
        }
        else
        {
            ctx.Logger.LogWarning("{Variable} isn't set: {Template} names a service this checkout doesn't have.", variable, template);
        }
    }

    private static void WithTarget<T>(this IResourceBuilder<T> resource, string dependency, string[] targetNames,
        string? initial, Action<EnvironmentCallbackContext, string?> apply, Action<string>? persist)
        where T : IResourceWithEnvironment
    {
        var current = initial;
        var switchable = targetNames.Length > 1;
        resource.WithAnnotation(new CurrentTargetAnnotation(dependency, () => current, switchable));
        resource.WithEnvironment(ctx => apply(ctx, current));
        if (!switchable) return;

        resource.WithCommand(
            name: $"switch-{dependency}",
            displayName: $"Switch {dependency} target ({current})",
            executeCommand: async ctx =>
            {
                var value = ctx.Arguments.GetString("value");
                if (value is null || !targetNames.Contains(value))
                    return CommandResults.Failure($"\"{value}\" isn't a target of {dependency} ({string.Join(", ", targetNames)}).");
                current = value;
                persist?.Invoke(current);
                await ShowTargetsAsync(ctx.Services.GetRequiredService<ResourceNotificationService>(), resource.Resource);
                // Another target may not use a pool endpoint: give its port back; the restart takes one again if it does.
                PortClaims.Release(PortClaims.Dir, resource.Resource);
                return await RestartIfRunningAsync(
                    ctx.Services, resource.Resource, $"{dependency} -> {current}", ctx.CancellationToken);
            },
            commandOptions: new CommandOptions
            {
                IconName = "ArrowSwap",
                Arguments =
                [
                    new InteractionInput
                    {
                        Name = "value",
                        Label = "Target",
                        Required = true,
                        InputType = InputType.Choice,
                        Options = targetNames.Select(t => new KeyValuePair<string, string>(t, t)).ToArray(),
                    },
                ],
            });
    }

    // The dashboard drops snapshot properties outside KnownProperties.*, but MCP's list_resources and sfk ls <id> read the
    // raw snapshot, so they see every dependency's target there, one-target ones too; people see it in the command's DisplayName.
    internal static void WithTargetDisplay<T>(this IResourceBuilder<T> resource, IDistributedApplicationBuilder builder)
        where T : IResource
    {
        if (!resource.Resource.Annotations.OfType<CurrentTargetAnnotation>().Any()) return;

        builder.Eventing.Subscribe<BeforeResourceStartedEvent>(resource.Resource, (evt, ct) =>
            ShowTargetsAsync(evt.Services.GetRequiredService<ResourceNotificationService>(), resource.Resource));
    }

    // Also right after a switch: a stopped resource has no start to refresh what it shows.
    internal static Task ShowTargetsAsync(ResourceNotificationService notifications, IResource resource)
    {
        var all = resource.Annotations.OfType<CurrentTargetAnnotation>().ToList();
        var byName = all.Where(a => a.Switchable).ToDictionary(t => $"switch-{t.Dependency}", t => t.Current);
        var keys = all.Select(t => $"target.{t.Dependency}").ToHashSet();
        return notifications.PublishUpdateAsync(resource, state =>
        {
            var commands = state.Commands.Select(c => byName.TryGetValue(c.Name, out var getCurrent)
                ? c with { DisplayName = $"Switch {c.Name["switch-".Length..]} target ({getCurrent()})" }
                : c);
            var properties = state.Properties.Where(p => !keys.Contains(p.Name))
                .Concat(all.Select(t => new ResourcePropertySnapshot($"target.{t.Dependency}", t.Current())));
            return state with { Properties = [.. properties], Commands = [.. commands] };
        });
    }

    // Overrides live only in this AppHost process: a resource restart keeps them, the next
    // "aspire start" drops them.
    internal static IResourceBuilder<T> WithAdHocEnvironmentOverrides<T>(this IResourceBuilder<T> resource)
        where T : IResourceWithEnvironment
    {
        var overrides = new Dictionary<string, string>();

        resource.WithEnvironment(ctx =>
        {
            foreach (var (key, value) in overrides)
            {
                ctx.EnvironmentVariables[key] = value;
            }
        });

        resource.WithCommand(
            name: "set-env",
            displayName: "Set env variable",
            executeCommand: async ctx =>
            {
                var key = ctx.Arguments.GetString("key");
                if (string.IsNullOrWhiteSpace(key))
                {
                    return CommandResults.Failure("Key is required.");
                }

                overrides[key] = ctx.Arguments.GetString("value") ?? "";
                return await RestartIfRunningAsync(
                    ctx.Services, resource.Resource, $"{key} = {overrides[key]}", ctx.CancellationToken);
            },
            commandOptions: new CommandOptions
            {
                IconName = "Wrench",
                Arguments =
                [
                    new InteractionInput { Name = "key", Label = "Key", Required = true, InputType = InputType.Text },
                    new InteractionInput { Name = "value", Label = "Value", InputType = InputType.Text },
                ],
            });

        resource.WithCommand(
            name: "unset-env",
            displayName: "Unset env variable",
            executeCommand: async ctx =>
            {
                var key = ctx.Arguments.GetString("key");
                if (string.IsNullOrWhiteSpace(key) || !overrides.Remove(key))
                {
                    return CommandResults.Failure($"No override set for '{key}'.");
                }

                return await RestartIfRunningAsync(
                    ctx.Services, resource.Resource, $"{key} cleared", ctx.CancellationToken);
            },
            commandOptions: new CommandOptions
            {
                IconName = "Eraser",
                Arguments = [new InteractionInput { Name = "key", Label = "Key", Required = true, InputType = InputType.Text }],
            });

        return resource;
    }

    // The built-in "restart" throws on a resource that isn't running; a stopped one picks the value up on its next start.
    private static async Task<ExecuteCommandResult> RestartIfRunningAsync(
        IServiceProvider services, IResource resource, string successMessage, CancellationToken ct)
    {
        var notifications = services.GetRequiredService<ResourceNotificationService>();
        if (!notifications.TryGetCurrentState(resource.Name, out var current)
            || current.Snapshot.State?.Text != KnownResourceStates.Running)
        {
            return CommandResults.Success($"{successMessage} (not running — applies on next start)");
        }

        var commands = services.GetRequiredService<ResourceCommandService>();
        var restart = await commands.ExecuteCommandAsync(
            resource: resource, commandName: "restart", cancellationToken: ct);
        return restart.Success ? CommandResults.Success(successMessage) : CommandResults.Failure(restart.Message);
    }
}

// {"<service>": {"<dependency>": "<target>"}}, only what differs from the default. The CLI writes it too: both
// replace the whole file by a rename.
internal static class Chosen
{
    private static readonly JsonDocumentOptions Options = new() { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true };
    private static readonly Lock Writing = new();

    internal static Dictionary<string, Dictionary<string, string>> Read(string? file)
    {
        var all = new Dictionary<string, Dictionary<string, string>>(StringComparer.OrdinalIgnoreCase);
        if (file is null || !File.Exists(file)) return all;
        if (JsonNode.Parse(File.ReadAllText(file), documentOptions: Options) is not JsonObject root) return all;
        foreach (var (service, deps) in root)
        {
            if (deps is not JsonObject byDep) continue;
            foreach (var (dep, target) in byDep)
            {
                if (target?.GetValueKind() != JsonValueKind.String) continue;
                if (!all.TryGetValue(service, out var into)) all[service] = into = new(StringComparer.OrdinalIgnoreCase);
                into[dep] = target.GetValue<string>();
            }
        }
        return all;
    }

    internal static Dictionary<string, Dictionary<string, string>> ReadOrSay(string? file)
    {
        try
        {
            return Read(file);
        }
        catch (Exception e) when (e is JsonException or IOException)
        {
            Console.WriteLine($"{file}: {e.Message} Every dependency starts on its default.");
            return new(StringComparer.OrdinalIgnoreCase);
        }
    }

    internal static void Persist(string file, string service, string dependency, string value, string? @default)
    {
        lock (Writing) PersistLocked(file, service, dependency, value, @default);
    }

    private static void PersistLocked(string file, string service, string dependency, string value, string? @default)
    {
        var root = File.Exists(file) ? JsonNode.Parse(File.ReadAllText(file), documentOptions: Options) as JsonObject ?? [] : [];
        var key = root.Select(p => p.Key).FirstOrDefault(k => k.Equals(service, StringComparison.OrdinalIgnoreCase)) ?? service;
        var deps = root[key] as JsonObject ?? [];
        foreach (var dep in deps.Select(p => p.Key).Where(k => k.Equals(dependency, StringComparison.OrdinalIgnoreCase)).ToList()) deps.Remove(dep);
        if (value != @default) deps[dependency] = value;
        if (deps.Count == 0) root.Remove(key);
        else if (deps.Parent is null) root[key] = deps;

        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(file))!);
        var tmp = $"{file}.{Guid.NewGuid():N}.tmp";
        File.WriteAllText(tmp, root.ToJsonString(new JsonSerializerOptions { WriteIndented = true }) + Environment.NewLine);
        try
        {
            // Windows refuses to replace a file another process has open for a moment (the CLI, antivirus).
            for (var until = DateTime.UtcNow.AddSeconds(5); ; Thread.Sleep(100))
            {
                try
                {
                    File.Move(tmp, file, overwrite: true);
                    return;
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException && DateTime.UtcNow < until)
                {
                }
            }
        }
        finally
        {
            File.Delete(tmp);
        }
    }

    // The switch already happened: a file that can't be written costs only the choice on the next start.
    internal static void PersistOrSay(string file, string service, string dependency, string value, string? @default)
    {
        try
        {
            Persist(file, service, dependency, value, @default);
        }
        catch (Exception e) when (e is JsonException or IOException or UnauthorizedAccessException)
        {
            Console.WriteLine($"{service}: switched {dependency} to \"{value}\", but {file} wasn't saved: {e.Message}");
        }
    }
}
