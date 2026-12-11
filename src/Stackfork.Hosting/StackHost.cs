using Microsoft.Extensions.Configuration;

namespace Stackfork.Hosting;

/// <summary>Runs an AppHost as a stackfork stack.</summary>
public static class StackHost
{
    /// <summary>
    /// Adds the stack described by stack.jsonc, services.jsonc and externals.jsonc in the AppHost's parent folder:
    /// a resource per service, its ports, environment, the targets of its dependencies and hooks. In a workspace snapshot
    /// (appsettings.Workspace.json next to the AppHost) the stack runs over that workspace's repos and port window.
    /// </summary>
    /// <param name="builder">The distributed application builder.</param>
    /// <returns>The same builder.</returns>
    [AspireExport]
    public static IDistributedApplicationBuilder AddStack(this IDistributedApplicationBuilder builder)
    {
        if (Check.Requested() is { } check)
        {
            Check.RunAndExit(builder, check);
            return builder;
        }

        Configure(builder);
        var catalog = Catalog.Load(builder);

        foreach (var (name, group) in catalog.Groups)
        {
            builder.AddRepoGroup(name, group.Icon);
        }

        var pass2 = catalog.Services.Select(s => builder.AddService(catalog, s.Key, s.Value)).OfType<Action>().ToList();
        pass2.ForEach(next => next());

        builder.ApplyWorkspace(catalog);
        builder.ApplyStackHooks(catalog);
        return builder;
    }

    internal static void Configure(IDistributedApplicationBuilder builder)
    {
        var appHostDir = builder.AppHostDirectory;
        var stackDir = Catalog.StackDirOf(appHostDir);
        var config = builder.Configuration;
        config.AddJsonFile(Path.Combine(stackDir, Catalog.StackFile), optional: false);
        config.AddJsonFile(Path.Combine(stackDir, Catalog.ServicesFile), optional: false);
        config.AddJsonFile(Path.Combine(stackDir, Catalog.ExternalsFile), optional: true);

        // secrets.jsonc, then personal.jsonc over it. A snapshot has neither: Workspace:Secrets and Workspace:Personal
        // name main's, and the workspace file is loaded again after them so its values win.
        // Absolute paths: a TypeScript AppHost's configuration has another base path.
        var workspaceFile = WorkspaceFileOf(appHostDir);
        config.AddJsonFile(workspaceFile, optional: true);
        var inWorkspace = !string.IsNullOrEmpty(config["Workspace:Secrets"]);
        config.AddJsonFile(StackContext.SecretsOf(config, stackDir), optional: !inWorkspace, reloadOnChange: true);
        config.AddJsonFile(StackContext.PersonalOf(config, stackDir), optional: true, reloadOnChange: true);
        config.AddJsonFile(workspaceFile, optional: true);
        if (WorkspaceConfig.IsCloud(config["Workspace:Mode"])) AddCloud(config);

        var workspaceName = config["Workspace:Name"];
        config.AddInMemoryCollection([
            new("AppHost:DashboardApplicationName", $"{config["name"]} · {(string.IsNullOrEmpty(workspaceName) ? "main" : workspaceName)}"),
        ]);

        StackContext.Create(builder);
    }

    // appsettings.Workspace.json next to the AppHost, or the file STACKFORK_WORKSPACE names: a cloud session's, which the
    // CLI keeps out of the clone, so a stack with an AppHost of its own runs there too.
    internal static string WorkspaceFileOf(string appHostDir) =>
        Environment.GetEnvironmentVariable("STACKFORK_WORKSPACE") is { Length: > 0 } file ? Path.GetFullPath(file) : Path.Combine(appHostDir, "appsettings.Workspace.json");

    // The sections of secrets.jsonc and personal.jsonc, which a cloud session's environment variables give instead.
    internal static readonly string[] LocalSections = ["ConnectionStrings", "Secrets", "Personal", "Services"];

    // A cloud session: stack.jsonc's "cloud" targets and skip as defaults, then the environment's variables in the
    // sections of secrets.jsonc and personal.jsonc (ConnectionStrings__Db, Secrets__X) over every file.
    private static void AddCloud(ConfigurationManager config)
    {
        var defaults = new List<KeyValuePair<string, string?>>();
        var services = config.GetSection("services").GetChildren().ToList();
        foreach (var target in config.GetSection("cloud:targets").GetChildren())
        {
            // "<dependency>" is every service's use of it; "<service>.<dependency>" one service's.
            var (service, dependency) = target.Key.Split('.', 2) is [var s, var d] ? (s, d) : (null, target.Key);
            foreach (var use in services.Where(s => service is null || s.Key == service)
                         .SelectMany(s => s.GetSection("uses").GetChildren().Select(u => (Service: s.Key, Use: u.Key)))
                         .Where(u => u.Use == dependency))
            {
                defaults.Add(new($"services:{use.Service}:uses:{use.Use}:default", target.Value));
            }
        }
        foreach (var skipped in config.GetSection("cloud:skip").GetChildren().Select(c => c.Value).Where(v => services.Any(s => s.Key == v)))
        {
            defaults.Add(new($"services:{skipped}:autoStart", "false"));
        }
        config.AddInMemoryCollection(defaults);

        var fromEnv = Environment.GetEnvironmentVariables().Cast<System.Collections.DictionaryEntry>()
            .Select(e => (Key: ((string)e.Key).Replace("__", ":"), Value: e.Value as string))
            .Where(e => LocalSections.Any(section => e.Key.StartsWith(section + ":", StringComparison.OrdinalIgnoreCase)))
            .Select(e => new KeyValuePair<string, string?>(e.Key, e.Value));
        config.AddInMemoryCollection(fromEnv);
    }
}
