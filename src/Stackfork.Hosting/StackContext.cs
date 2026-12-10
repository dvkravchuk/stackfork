using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Stackfork.Hosting;

internal sealed class StackContext
{
    private StackContext(WorkspaceConfig? workspace, string secrets, string personal, string? targets) =>
        (Workspace, Secrets, Personal, Targets) = (workspace, secrets, personal, targets);

    public WorkspaceConfig? Workspace { get; }

    // A workspace snapshot has neither file and reads main's.
    public string Secrets { get; }
    public string Personal { get; }

    // The targets chosen before a start: a workspace's targets.json, main's ~/.stackfork/targets/<stack>.json. None outside sfk.
    public string? Targets { get; }

    internal static string SecretsOf(IConfiguration config, string stackDir) =>
        config["Workspace:Secrets"] is { Length: > 0 } path ? path : Path.Combine(stackDir, "secrets.jsonc");

    internal static string PersonalOf(IConfiguration config, string stackDir) =>
        config["Workspace:Personal"] is { Length: > 0 } path ? path : Path.Combine(stackDir, "personal.jsonc");

    internal static StackContext Create(IDistributedApplicationBuilder builder)
    {
        var workspace = WorkspaceConfig.From(builder.Configuration);
        var stackDir = Catalog.StackDirOf(builder.AppHostDirectory);
        var targets = builder.Configuration["Workspace:Targets"] is { Length: > 0 } file ? file
            : Environment.GetEnvironmentVariable("STACKFORK_TARGETS") is { Length: > 0 } env ? env : null;
        var context = new StackContext(workspace, SecretsOf(builder.Configuration, stackDir), PersonalOf(builder.Configuration, stackDir), targets);
        builder.Services.AddSingleton(context);
        return context;
    }
}

internal static class StackContextExtensions
{
    internal static StackContext Stack(this IDistributedApplicationBuilder builder) =>
        builder.Services.Select(d => d.ImplementationInstance).OfType<StackContext>().FirstOrDefault()
            ?? throw new InvalidOperationException("No StackContext: call builder.AddStack() first.");
}
