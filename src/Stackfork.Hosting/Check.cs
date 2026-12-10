using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Configuration;

namespace Stackfork.Hosting;

internal sealed record CheckResult(List<string> Errors, List<string> Warnings, List<string>? Explain);

// Source-generated: a file-based app (the CLI's check) runs without reflection-based serialization.
[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase, DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull)]
[JsonSerializable(typeof(CheckResult))]
internal sealed partial class CheckJson : JsonSerializerContext;

// STACKFORK_CHECK (a file, or "-" for stdout) works for a TypeScript AppHost too; --check only through `dotnet run`.
internal static class Check
{
    internal static string? Requested() =>
        Environment.GetEnvironmentVariable("STACKFORK_CHECK") is { Length: > 0 } target ? target
        : Environment.GetCommandLineArgs().Contains("--check") ? "-"
        : null;

    internal static void RunAndExit(IDistributedApplicationBuilder builder, string target)
    {
        var args = Environment.GetCommandLineArgs();
        var explain = Environment.GetEnvironmentVariable("STACKFORK_EXPLAIN") is { Length: > 0 } svc ? svc
            : Array.IndexOf(args, "--explain") is var i and >= 0 && i + 1 < args.Length ? args[i + 1]
            : null;
        var result = Run(builder, explain);
        var json = JsonSerializer.Serialize(result, CheckJson.Default.CheckResult);
        if (target == "-") Console.WriteLine(json);
        else File.WriteAllText(target, json);
        Environment.Exit(result.Errors.Count > 0 ? 1 : 0);
    }

    internal static CheckResult Run(IDistributedApplicationBuilder builder, string? explain)
    {
        var errors = new List<string>();
        var warnings = new List<string>();
        List<string>? lines = null;
        try
        {
            StackHost.Configure(builder);
            var catalog = Catalog.Load(builder, errors);
            warnings.AddRange(Values(builder, catalog.StackDir));
            warnings.AddRange(StaleChoices(builder.Stack().Targets, catalog));
            if (explain is not null) lines = Explain(catalog, builder.Configuration, explain, errors);
        }
        catch (Exception e)
        {
            // A file that doesn't parse, an unknown Contract: the first thing AddStack would fail on.
            errors.Add(e.InnerException is { } inner ? $"{e.Message} {inner.Message}" : e.Message);
        }
        return new CheckResult(errors, warnings, lines);
    }

    // Warnings, not errors: a target missing a value is left out, or fails at start when it is the default.
    private static IEnumerable<string> Values(IDistributedApplicationBuilder builder, string stackDir)
    {
        var config = builder.Configuration;
        const string local = "secrets.jsonc or personal.jsonc";
        var named = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var missing = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var file in new[] { Catalog.StackFile, Catalog.ServicesFile, Catalog.ExternalsFile })
        {
            foreach (var (key, value) in Catalog.FileRoot(Path.Combine(stackDir, file)).AsEnumerable().OrderBy(p => p.Key, StringComparer.Ordinal))
            {
                foreach (Match token in Templates.Token().Matches(value ?? ""))
                {
                    var path = token.Groups[1].Value.Split(':') switch
                    {
                        ["secret", var name] => $"Secrets:{name}",
                        ["cs", var name, ..] => $"ConnectionStrings:{name}",
                        ["cfg", ..] => token.Groups[1].Value["cfg:".Length..],
                        _ => null,
                    };
                    if (path is null) continue;
                    if (path.StartsWith("Secrets:", StringComparison.Ordinal)) named.Add(path["Secrets:".Length..]);
                    if (string.IsNullOrEmpty(config[path])) missing.TryAdd(path, $"{file}: {key.Replace(':', '.')}: {token.Value}");
                }
            }
        }
        foreach (var (path, where) in missing.OrderBy(m => m.Key, StringComparer.Ordinal))
        {
            yield return $"{where}: missing {path} in {local}.";
        }
        foreach (var secret in config.GetSection("Secrets").GetChildren().Where(s => !named.Contains(s.Key)))
        {
            yield return $"{local}: Secrets:{secret.Key}: nothing references it ({{secret:{secret.Key}}}).";
        }
    }

    // A choice the stack files no longer offer is ignored at start: the dependency starts on its default.
    private static IEnumerable<string> StaleChoices(string? file, Catalog catalog)
    {
        Dictionary<string, Dictionary<string, string>> chosen;
        try
        {
            chosen = Chosen.Read(file);
        }
        catch (Exception e) when (e is JsonException or IOException)
        {
            return [$"{file}: {e.Message} Every dependency starts on its default."];
        }
        var warnings = new List<string>();
        foreach (var (service, deps) in chosen)
        {
            foreach (var (dep, target) in deps)
            {
                var use = catalog.Uses.FirstOrDefault(u => u.Key.Equals(service, StringComparison.OrdinalIgnoreCase)).Value?
                    .FirstOrDefault(u => u.Key.Equals(dep, StringComparison.OrdinalIgnoreCase)).Value;
                List<string> targets = use is null ? [] : [.. catalog.TargetsOf(use)];
                if (use is null) warnings.Add($"{file}: {service}.{dep}: {Catalog.ServicesFile} has no such dependency, so the choice is ignored.");
                else if (!targets.Contains(target, StringComparer.OrdinalIgnoreCase))
                    warnings.Add($"{file}: {service}.{dep}: \"{target}\" isn't one of its targets ({string.Join(", ", targets)}), so it starts on the default.");
            }
        }
        return warnings;
    }

    // Templates only, never a value.
    private static List<string> Explain(Catalog catalog, IConfiguration config, string name, List<string> errors)
    {
        var lines = new List<string>();
        if (!catalog.Services.ContainsKey(name))
        {
            errors.Add($"--explain: no service \"{name}\" in {Catalog.ServicesFile}.");
            return lines;
        }
        foreach (var env in new[] { "env", "workspaceEnv" })
        {
            foreach (var (variable, template) in Catalog.Leaves(config.GetSection($"services:{name}:{env}")))
            {
                lines.Add($"{variable}: {env} → {Chain(template, catalog, null, name)}");
            }
        }
        foreach (var (key, use) in catalog.Uses[name])
        {
            foreach (var target in catalog.TargetsOf(use))
            {
                var at = $"uses.{key} → {target}{(target == use.Default ? " (default)" : "")}";
                var (env, vars) = catalog.TargetOf(use, target);
                foreach (var (variable, template) in env) lines.Add($"{variable}: {at} → {Chain(template, catalog, vars, name)}");
            }
        }
        return lines;
    }

    private static string Chain(string template, Catalog catalog, IReadOnlyDictionary<string, string>? vars, string self)
    {
        var chain = template;
        for (var step = 0; step < 5 && Templates.Token().Match(template) is { Success: true } token && token.Value == template; step++)
        {
            var parts = token.Groups[1].Value.Split('.');
            var svc = parts[0] == "self" ? self : parts[0];
            string? next = parts switch
            {
                [var v] when vars?.TryGetValue(v, out var t) == true => t,
                [_, "url"] when catalog.Services.GetValueOrDefault(svc) is { } s =>
                    s.Url ?? $"{{{svc}.{(s.Ports.ContainsKey("https") ? "https" : "http")}.url}}",
                [_, "apiKey"] when catalog.Services.GetValueOrDefault(svc) is { } s => s.ApiKey ?? "",
                _ => null,
            };
            if (next is null) break;
            chain += $" → {(next.Length == 0 ? "(empty)" : next)}";
            template = next;
            vars = null;
            if (parts.Length == 2) self = svc;
        }
        return chain;
    }
}
