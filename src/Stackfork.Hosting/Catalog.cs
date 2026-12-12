using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Configuration;

namespace Stackfork.Hosting;

// Init-only properties: ConfigurationBinder.Get<T>() silently binds constructor-bound records to defaults.
internal sealed record ServiceConfig
{
    public string? Project { get; init; }
    public string? Yarn { get; init; }
    public string? Npm { get; init; }
    public string? Python { get; init; }
    public string? Command { get; init; }
    public string? Cwd { get; init; }
    public string? Image { get; init; }
    public string? Dockerfile { get; init; }
    // The port inside the container, per endpoint; "ports" is then the host port.
    public Dictionary<string, int> ContainerPorts { get; init; } = [];
    public string Script { get; init; } = "start";
    public string? LaunchProfile { get; init; }
    public Dictionary<string, int> Ports { get; init; } = [];
    // "ports" entries with a list: see PortClaims.
    public Dictionary<string, int[]> PortPools { get; init; } = [];
    public Dictionary<string, int> WorkspacePorts { get; init; } = [];
    public bool SharedPorts { get; init; }
    public string[] Args { get; init; } = [];
    public string[] WorkspaceArgs { get; init; } = [];
    public string? Group { get; init; }
    public string? Health { get; init; }
    public string? Home { get; init; }
    public string? Icon { get; init; }
    public string? Url { get; init; }
    public string? ApiKey { get; init; }
    // Read by the CLI only.
    public bool Otel { get; init; }
    public bool AutoStart { get; init; }

    public string HomeEndpoint => Ports.ContainsKey("https") ? "https" : "http";
}

internal sealed record GroupConfig
{
    public string? Icon { get; init; }
}

// Environments hold variables; "health" isn't one: it is the path sfk doctor checks on the url.
internal sealed record ExternalConfig(
    IReadOnlyDictionary<string, string> Env, IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>> Environments);

internal sealed record UseConfig(
    string Source, string? Default,
    IReadOnlyDictionary<string, string> Env, IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>> EnvByTarget);

internal sealed record HookConfig
{
    public string When { get; init; } = "";
    public string Up { get; init; } = "";
    // Run by the CLI's rm only.
    public string? Rm { get; init; }
}

internal sealed partial class Catalog
{
    internal const string StackFile = "stack.jsonc";
    internal const string ServicesFile = "services.jsonc";
    internal const string ExternalsFile = "externals.jsonc";

    // stack.jsonc is shared with the stackfork CLI: the library knows the CLI's section names and skips them.
    private static readonly string[] StackKeys = ["name", "root", "hooks"];
    private static readonly string[] CliStackKeys = ["appHost", "repos", "workspace", "vpn", "tools", "snapshot", "rm", "doctor", "skills", "cloud"];
    private static readonly string[] HookKeys = ["when", "up", "rm"];
    private static readonly string[] UseKeys = ["from", "default", "env", "envByTarget"];
    private static readonly string[] ServicesKeys = ["groups", "services"];
    private static readonly string[] GroupKeys = ["icon"];
    private static readonly string[] LocalKeys = ["ConnectionStrings", "Secrets", "Personal", "Services"];
    private static readonly string[] OldLocalKeys = ["Targets", "ExternalDependencies", "External", "Resources"];
    private static readonly string[] ServiceKeys =
    [
        "project", "yarn", "npm", "python", "command", "cwd", "image", "dockerfile", "containerPorts", "script", "launchProfile", "ports", "workspacePorts", "sharedPorts",
        "args", "workspaceArgs", "group", "health", "home", "icon", "otel", "autoStart",
        "url", "apiKey", "env", "workspaceEnv", "uses",
    ];

    public required string StackDir { get; init; }
    public required string ReposRoot { get; init; }
    public required IReadOnlyDictionary<string, ServiceConfig> Services { get; init; }
    public required IReadOnlyDictionary<string, GroupConfig> Groups { get; init; }
    public required IReadOnlyList<HookConfig> Hooks { get; init; }
    public required IReadOnlyDictionary<string, ExternalConfig> Externals { get; init; }
    public required IReadOnlyDictionary<string, IReadOnlyDictionary<string, UseConfig>> Uses { get; init; }

    internal IEnumerable<string> TargetsOf(UseConfig use) => TargetsOf(use.Source).Concat(use.EnvByTarget.Keys);

    private IEnumerable<string> TargetsOf(string source) =>
        (Services.ContainsKey(source) ? ["local"] : Enumerable.Empty<string>())
            .Concat(Externals.GetValueOrDefault(source)?.Environments.Keys ?? Enumerable.Empty<string>())
            .Distinct();

    internal IReadOnlyDictionary<string, string> EnvOf(UseConfig use) =>
        use.Env.Count > 0 ? use.Env : Externals.GetValueOrDefault(use.Source)?.Env ?? new Dictionary<string, string>();

    // An external environment named "local" wins over the service, as a later target of the same name always did.
    internal (IReadOnlyDictionary<string, string> Env, IReadOnlyDictionary<string, string> Vars) TargetOf(UseConfig use, string target)
    {
        if (use.EnvByTarget.TryGetValue(target, out var own)) return (own, new Dictionary<string, string>());
        return (EnvOf(use), VarsOf(use.Source, target));
    }

    private IReadOnlyDictionary<string, string> VarsOf(string source, string target) =>
        Externals.GetValueOrDefault(source)?.Environments.GetValueOrDefault(target)
        ?? new Dictionary<string, string> { ["url"] = $"{{{source}.url}}", ["apiKey"] = $"{{{source}.apiKey}}" };

    internal static Dictionary<string, string> Leaves(IConfigurationSection section) =>
        section.AsEnumerable(makePathsRelative: true).Where(p => p.Value is not null).ToDictionary(p => p.Key, p => p.Value!);

    // The AppHost's parent, except main's generated AppHost, whose stackfork.json names the stack.
    internal static string StackDirOf(string appHostDirectory)
    {
        var marker = Path.Combine(appHostDirectory, "stackfork.json");
        if (File.Exists(marker) && FileRoot(marker)["StackDir"] is { Length: > 0 } stackDir) return Path.GetFullPath(stackDir, Path.GetFullPath(appHostDirectory));
        return Path.GetDirectoryName(Path.TrimEndingDirectorySeparator(Path.GetFullPath(appHostDirectory)))!;
    }

    internal static Catalog Load(IDistributedApplicationBuilder builder)
    {
        var errors = new List<string>();
        var catalog = Load(builder, errors);
        if (errors.Count > 0)
        {
            throw new InvalidOperationException(
                $"{StackFile}/{ServicesFile}/{ExternalsFile}/secrets.jsonc/personal.jsonc:\n  {string.Join("\n  ", errors)}");
        }
        return catalog;
    }

    internal static Catalog Load(IDistributedApplicationBuilder builder, List<string> errors)
    {
        var config = builder.Configuration;
        var stackDir = StackDirOf(builder.AppHostDirectory);
        var workspace = builder.Stack().Workspace;

        var stackFile = FileRoot(Path.Combine(stackDir, StackFile));
        static bool IsSwitches(IConfigurationSection c) => c.Key.Equals("switches", StringComparison.OrdinalIgnoreCase);
        if (stackFile.GetChildren().Any(IsSwitches))
            errors.Add($"{StackFile}: \"switches\" moved to {ExternalsFile} (shared systems) or a service's uses.envByTarget.");
        UnknownKeys(stackFile.GetChildren().Where(c => !IsSwitches(c)), [.. StackKeys, .. CliStackKeys], StackFile, errors);
        UnknownKeys(FileRoot(Path.Combine(stackDir, ServicesFile)).GetChildren(), ServicesKeys, ServicesFile, errors);
        if (string.IsNullOrEmpty(config["name"])) errors.Add($"{StackFile}: \"name\" is required.");

        // In a workspace the stack's "root" would resolve next to the snapshot, not to the workspace's repos.
        var reposRoot = Path.GetFullPath(workspace?.ReposRoot ?? Path.Combine(stackDir, config["root"] ?? ".."));

        var hooks = new List<HookConfig>();
        foreach (var section in config.GetSection("hooks").GetChildren())
        {
            var where = $"{StackFile}: hooks[{section.Key}]";
            UnknownKeys(section.GetChildren(), HookKeys, where, errors);
            var hook = section.Get<HookConfig>() ?? new HookConfig();
            if (hook.When.Split('=') is not [{ Length: > 0 }, { Length: > 0 }]) errors.Add($"{where}: \"when\" needs the form \"<dependency>=<target>\".");
            if (string.IsNullOrWhiteSpace(hook.Up)) errors.Add($"{where}: \"up\" is required.");
            if (hooks.Any(h => h.When == hook.When)) errors.Add($"{where}: another hook has \"when\": \"{hook.When}\".");
            hooks.Add(hook);
        }

        var groups = new Dictionary<string, GroupConfig>();
        foreach (var section in config.GetSection("groups").GetChildren())
        {
            CheckName(section.Key, "groups", errors);
            UnknownKeys(section.GetChildren(), GroupKeys, $"groups.{section.Key}", errors);
            groups[section.Key] = section.Get<GroupConfig>() ?? new GroupConfig();
        }

        // The file is in git, so a key in it can only be a reference to Secrets in secrets.jsonc.
        var externals = new Dictionary<string, ExternalConfig>();
        foreach (var external in FileRoot(Path.Combine(stackDir, ExternalsFile)).GetChildren())
        {
            CheckName(external.Key, ExternalsFile, errors);
            var environments = new Dictionary<string, IReadOnlyDictionary<string, string>>();
            foreach (var env in external.GetChildren().Where(e => !e.Key.Equals("env", StringComparison.OrdinalIgnoreCase)))
            {
                var where = $"{ExternalsFile}: {external.Key}.{env.Key}";
                if (!env.GetChildren().Any()) errors.Add($"{where}: an environment is an object of variables.");
                foreach (var variable in env.GetChildren().Where(v => v.Value is null))
                    errors.Add($"{where}.{variable.Key}: a variable is a value, not a section.");
                if (env["apiKey"] is { } apiKey && !SecretReference().IsMatch(apiKey))
                    errors.Add($"{where}: \"apiKey\" must be a {{secret:<name>}} reference.");
                if (env["health"] is { } health)
                {
                    if (string.IsNullOrEmpty(env["url"])) errors.Add($"{where}: \"health\" needs \"url\".");
                    foreach (Match token in Templates.Token().Matches(health))
                    {
                        if (!SecretReference().IsMatch(token.Value)) errors.Add($"{where}.health: unknown token {token.Value}: only {{secret:<name>}}.");
                    }
                }
                environments[env.Key] = env.GetChildren()
                    .Where(v => v.Value is not null && !v.Key.Equals("health", StringComparison.OrdinalIgnoreCase))
                    .ToDictionary(v => v.Key, v => v.Value!);
            }
            externals[external.Key] = new ExternalConfig(Leaves(external.GetSection("env")), environments);
        }

        var services = new Dictionary<string, ServiceConfig>();
        var uses = new Dictionary<string, IReadOnlyDictionary<string, UseConfig>>();
        foreach (var section in config.GetSection("services").GetChildren())
        {
            var name = section.Key;
            CheckName(name, "services", errors);
            UnknownKeys(section.GetChildren(), ServiceKeys, $"services.{name}", errors);
            var (ports, pools) = PortsOf(section.GetSection("ports"), $"services.{name}", errors);
            services[name] = (section.Get<ServiceConfig>() ?? new ServiceConfig()) with { Ports = ports, PortPools = pools };
            uses[name] = section.GetSection("uses").GetChildren().ToDictionary(u => u.Key, u =>
            {
                UnknownKeys(u.GetChildren(), UseKeys, $"services.{name}.uses.{u.Key}", errors);
                return new UseConfig(u["from"] ?? u.Key, u["default"],
                    Leaves(u.GetSection("env")),
                    u.GetSection("envByTarget").GetChildren().ToDictionary(t => t.Key, IReadOnlyDictionary<string, string> (t) => Leaves(t)));
            });
        }

        foreach (var file in new[] { builder.Stack().Secrets, builder.Stack().Personal })
        {
            if (File.Exists(file)) CheckLocalSettings(file, FileRoot(Path.Combine(stackDir, ServicesFile)), errors);
        }

        var catalog = new Catalog
        {
            StackDir = stackDir, ReposRoot = reposRoot, Services = services, Groups = groups, Hooks = hooks,
            Externals = externals, Uses = uses,
        };
        void Tokens(string where, string? template, IReadOnlyCollection<string>? vars)
        {
            foreach (Match token in Templates.Token().Matches(template ?? ""))
            {
                if (Templates.Error(token.Groups[1].Value, services.Keys, vars) is { } error) errors.Add($"{where}: {error}");
            }
        }

        // A variable a target lacks is one error naming the targets, not one per target.
        void EnvTokens(string where, IReadOnlyDictionary<string, string> env, string source)
        {
            var targets = catalog.TargetsOf(source).ToDictionary(t => t, t => catalog.VarsOf(source, t).Keys.ToList());
            if (targets.Count == 0) return;
            IReadOnlyCollection<string> all = [.. targets.Values.SelectMany(v => v).Distinct()];
            foreach (var (variable, template) in env)
            {
                foreach (Match token in Templates.Token().Matches(template))
                {
                    var name = token.Groups[1].Value;
                    var lacking = targets.Where(t => !t.Value.Contains(name)).Select(t => t.Key).ToList();
                    if (all.Contains(name) && lacking.Count > 0)
                        errors.Add($"{where}.{variable}: {{{name}}} isn't set by target {string.Join(", ", lacking)}.");
                    else if (Templates.Error(name, services.Keys, all) is { } error)
                        errors.Add($"{where}.{variable}: {error}");
                }
            }
        }

        foreach (var (name, external) in externals)
        {
            foreach (var (environment, vars) in external.Environments)
            {
                foreach (var (variable, template) in vars) Tokens($"{ExternalsFile}: {name}.{environment}.{variable}", template, null);
            }
            EnvTokens($"{ExternalsFile}: {name}.env", external.Env, name);
        }

        var offsets = new Dictionary<int, string>();
        var range = config["ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE"]?.Split('-');
        foreach (var (name, service) in services)
        {
            var where = $"services.{name}";
            if (new[] { service.Project, service.Yarn, service.Npm, service.Python, service.Command, service.Image, service.Dockerfile }
                    .Count(v => !string.IsNullOrEmpty(v)) != 1)
                errors.Add($"{where}: needs exactly one of \"project\", \"yarn\", \"npm\", \"python\", \"command\", \"image\", \"dockerfile\".");
            if (service.Cwd is not null && service.Command is null) errors.Add($"{where}: \"cwd\" needs \"command\".");
            if (service.ContainerPorts.Count > 0 && service.Image is null && service.Dockerfile is null)
                errors.Add($"{where}: \"containerPorts\" needs \"image\" or \"dockerfile\".");
            foreach (var (endpoint, port) in service.ContainerPorts.Where(p => p.Value is <= 0 or > 65535))
                errors.Add($"{where}: containerPorts.{endpoint} must be a port from 1 to 65535.");
            if (service.LaunchProfile is not null && service.Project is null) errors.Add($"{where}: \"launchProfile\" needs \"project\".");
            if (service.Group is { } group && !groups.ContainsKey(group) && !services.ContainsKey(group))
                errors.Add($"{where}: group \"{group}\" is neither in groups nor in services.");
            if (service.Group == name) errors.Add($"{where}: a service can't be its own group.");
            if (service.Home is not null && !(service.Ports.ContainsKey(service.HomeEndpoint) && service.WorkspacePorts.ContainsKey(service.HomeEndpoint)))
                errors.Add($"{where}: \"home\" needs \"ports\" and \"workspacePorts\" on its \"{service.HomeEndpoint}\" endpoint.");
            if (service.SharedPorts && service.WorkspacePorts.Count > 0) errors.Add($"{where}: \"sharedPorts\" keeps the main ports, so \"workspacePorts\" can't be set.");

            foreach (var (endpoint, offset) in service.WorkspacePorts)
            {
                if (offset < 0) errors.Add($"{where}: workspacePorts.{endpoint} must be 0 or more.");
                else if (offsets.TryAdd(offset, $"{name}.{endpoint}") is false) errors.Add($"{where}: workspacePorts.{endpoint} = {offset} is also {offsets[offset]}.");
                // The pins sit in the window before the range Aspire allocates the other ports from.
                if (workspace is { MovesPorts: true } && range is [var first, var last] && int.TryParse(first, out var from) && int.TryParse(last, out var to)
                    && workspace.PortStart + offset is var port && port >= from && port <= to)
                    errors.Add($"{where}: workspacePorts.{endpoint} = {offset} is port {port}, inside ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE {from}-{to}.");
            }

            foreach (var template in service.Args.Concat(service.WorkspaceArgs).Append(service.Url).Append(service.ApiKey))
            {
                Tokens(where, template, null);
            }
            foreach (var env in new[] { "env", "workspaceEnv" })
            {
                foreach (var (variable, template) in Leaves(config.GetSection($"services:{name}:{env}"))) Tokens($"{where}.{env}.{variable}", template, null);
            }

            foreach (var (key, use) in uses[name])
            {
                var at = $"{where}.uses.{key}";
                var dependency = services.ContainsKey(use.Source) || externals.ContainsKey(use.Source);
                if (!dependency && (use.EnvByTarget.Count == 0 || use.Source != key || use.Env.Count > 0))
                    errors.Add($"{at}: \"{use.Source}\" is neither a service nor in {ExternalsFile}; a switch of its own takes \"envByTarget\" alone.");
                else if (dependency && catalog.EnvOf(use).Count == 0)
                    errors.Add($"{at}: \"env\" is required: it says what the dependency sets, here or as \"env\" of {use.Source} in {ExternalsFile}.");
                foreach (var clash in use.EnvByTarget.Keys.Intersect(catalog.TargetsOf(use.Source), StringComparer.OrdinalIgnoreCase))
                    errors.Add($"{at}: envByTarget.{clash} is also a target of {use.Source}.");

                var targets = catalog.TargetsOf(use).ToList();
                if (use.Default is { } preferred && !targets.Contains(preferred))
                    errors.Add($"{at}: default \"{preferred}\" isn't one of its targets ({string.Join(", ", targets)}).");
                if (use.Default is null && targets.Count > 1)
                    errors.Add($"{at}: \"default\" is required, it has {targets.Count} targets ({string.Join(", ", targets)}).");

                EnvTokens($"{at}.env", use.Env, use.Source);
                foreach (var (target, env) in use.EnvByTarget)
                {
                    foreach (var (variable, template) in env) Tokens($"{at}.envByTarget.{target}.{variable}", template, null);
                }
            }

            if (service.Project is not null && service.LaunchProfile is not null
                && Path.Combine(reposRoot, service.Project) is var project && File.Exists(project)
                && MissingProfile(project, service.LaunchProfile) is { } missing)
            {
                errors.Add($"{where}: {missing}");
            }
        }

        // A pool is shared by every stack on the machine: none of its ports may be one a stack pins or allocates.
        var pinned = services.SelectMany(s => s.Value.Ports.Select(p => (Port: p.Value, Where: $"services.{s.Key}.ports.{p.Key}"))).ToList();
        foreach (var (name, service) in services)
        {
            foreach (var (endpoint, pool) in service.PortPools)
            {
                var where = $"services.{name}.ports.{endpoint}";
                if (service.WorkspacePorts.ContainsKey(endpoint)) errors.Add($"{where}: a list is the same in every stack, so \"workspacePorts\" can't move it.");
                foreach (var port in pool)
                {
                    if (pinned.FirstOrDefault(p => p.Port == port).Where is { } other) errors.Add($"{where}: {port} is also {other}.");
                    if (range is [var first, var last] && int.TryParse(first, out var from) && int.TryParse(last, out var to) && port >= from && port <= to)
                        errors.Add($"{where}: {port} is inside ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE {from}-{to}.");
                }
            }
        }

        return catalog;
    }

    // {endpoint: port} pins an endpoint; {endpoint: [port, ...]} is a pool endpoint.
    private static (Dictionary<string, int>, Dictionary<string, int[]>) PortsOf(IConfigurationSection section, string where, List<string> errors)
    {
        var ports = new Dictionary<string, int>();
        var pools = new Dictionary<string, int[]>();
        foreach (var child in section.GetChildren())
        {
            if (child.Value is { } value && int.TryParse(value, out var port) && port is > 0 and <= 65535) ports[child.Key] = port;
            else if (child.Value is null && PortClaims.Parse([.. child.GetChildren().Select(c => c.Value)]) is { } pool) pools[child.Key] = pool;
            else errors.Add($"{where}.ports.{child.Key}: a port, or a list of distinct ports, from 1 to 65535.");
        }
        return (ports, pools);
    }

    // secrets.jsonc and personal.jsonc hold values only: what the stack does belongs in the catalog.
    private static void CheckLocalSettings(string path, IConfiguration catalogServices, List<string> errors)
    {
        var file = Path.GetFileName(path);
        foreach (var section in FileRoot(path).GetChildren())
        {
            var where = $"{file}: {section.Key}";
            if (OldLocalKeys.Contains(section.Key, StringComparer.OrdinalIgnoreCase)) errors.Add($"{where}: an old shape the catalog replaced.");
            else if (file == "personal.jsonc" && section.Key is "Secrets" or "ConnectionStrings") errors.Add($"{where}: belongs in secrets.jsonc.");
            else if (!LocalKeys.Contains(section.Key, StringComparer.OrdinalIgnoreCase)) errors.Add($"{where}: unknown section.");
            else if (section.Key.Equals("Services", StringComparison.OrdinalIgnoreCase))
            {
                foreach (var service in section.GetChildren())
                {
                    var at = $"{where}:{service.Key}";
                    var entries = catalogServices.GetSection($"services:{service.Key}:uses");
                    if (!catalogServices.GetSection($"services:{service.Key}").Exists())
                    {
                        errors.Add($"{at}: no such service in {ServicesFile}.");
                        continue;
                    }
                    UnknownKeys(service.GetChildren(), ["env", "uses"], at, errors);
                    foreach (var use in service.GetSection("uses").GetChildren())
                    {
                        if (!entries.GetSection(use.Key).Exists()) errors.Add($"{at}:uses:{use.Key}: the service has no such \"uses\" entry.");
                        else UnknownKeys(use.GetChildren(), ["default"], $"{at}:uses:{use.Key}", errors);
                    }
                }
            }
            else
            {
                foreach (var child in section.GetChildren().Where(c => c.GetChildren().Any()))
                    errors.Add($"{where}:{child.Key}: a value, not a section.");
            }
        }
    }

    // One file on its own: the builder's configuration merges every source, so it can't tell which file a key is in.
    internal static IConfigurationRoot FileRoot(string path) =>
        new ConfigurationBuilder().AddJsonFile(path, optional: true).Build();

    private static void UnknownKeys(IEnumerable<IConfigurationSection> children, string[] known, string where, List<string> errors)
    {
        foreach (var child in children.Where(c => !known.Contains(c.Key, StringComparer.OrdinalIgnoreCase)))
        {
            errors.Add($"{where}: unknown key \"{child.Key}\".");
        }
    }

    private static void CheckName(string name, string section, List<string> errors)
    {
        if (!ResourceName().IsMatch(name)) errors.Add($"{section}.{name}: names are lowercase letters, digits and \"-\".");
    }

    private static string? MissingProfile(string project, string profile)
    {
        var settings = Path.Combine(Path.GetDirectoryName(project)!, "Properties", "launchSettings.json");
        if (!File.Exists(settings)) return $"launchProfile \"{profile}\", but {settings} doesn't exist.";

        using var json = JsonDocument.Parse(File.ReadAllText(settings),
            new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true });
        return json.RootElement.TryGetProperty("profiles", out var profiles) && profiles.TryGetProperty(profile, out _)
            ? null
            : $"launchProfile \"{profile}\" isn't in {settings}.";
    }

    [GeneratedRegex("^[a-z0-9]+(-[a-z0-9]+)*$")]
    private static partial Regex ResourceName();

    [GeneratedRegex(@"^\{secret:[^{}:]+\}$")]
    private static partial Regex SecretReference();
}
