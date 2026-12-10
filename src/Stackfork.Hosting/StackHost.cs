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
        var workspaceFile = Path.Combine(appHostDir, "appsettings.Workspace.json");
        config.AddJsonFile(workspaceFile, optional: true);
        var inWorkspace = !string.IsNullOrEmpty(config["Workspace:Secrets"]);
        config.AddJsonFile(StackContext.SecretsOf(config, stackDir), optional: !inWorkspace, reloadOnChange: true);
        config.AddJsonFile(StackContext.PersonalOf(config, stackDir), optional: true, reloadOnChange: true);
        config.AddJsonFile(workspaceFile, optional: true);

        var workspaceName = config["Workspace:Name"];
        config.AddInMemoryCollection([
            new("AppHost:DashboardApplicationName", $"{config["name"]} · {(string.IsNullOrEmpty(workspaceName) ? "main" : workspaceName)}"),
        ]);

        StackContext.Create(builder);
    }
}
