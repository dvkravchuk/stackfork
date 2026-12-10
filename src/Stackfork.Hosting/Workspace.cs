using Microsoft.Extensions.Configuration;

namespace Stackfork.Hosting;

// No file or an empty Name is main; nothing here but the "{workspace}" tokens changes main.
internal sealed record WorkspaceConfig
{
    private const int CurrentContract = 3;

    public int? Contract { get; init; }
    public string Name { get; init; } = "";
    public string ReposRoot { get; init; } = "";
    public int PortStart { get; init; }

    // STACKFORK_ROOT for the hooks, as the CLI sets it.
    public string Folder => Path.GetDirectoryName(Path.TrimEndingDirectorySeparator(ReposRoot))!;

    internal static WorkspaceConfig? From(IConfiguration config)
    {
        var workspace = config.GetSection("Workspace").Get<WorkspaceConfig>();
        if (string.IsNullOrEmpty(workspace?.Name)) return null;
        return workspace.Contract switch
        {
            CurrentContract when workspace.ReposRoot.Length > 0 => workspace,
            CurrentContract => throw new InvalidOperationException("appsettings.Workspace.json: \"Workspace:ReposRoot\" is missing."),
            null or < CurrentContract => throw new InvalidOperationException(
                $"appsettings.Workspace.json has {(workspace.Contract is null ? "no Contract" : $"Contract {workspace.Contract}")}, from an older CLI; "
                + $"this Stackfork.Hosting reads Contract {CurrentContract}. Run `sfk up {workspace.Name}` to rewrite it."),
            _ => throw new InvalidOperationException(
                $"appsettings.Workspace.json has Contract {workspace.Contract}; this Stackfork.Hosting reads {CurrentContract}. Update Stackfork.Hosting."),
        };
    }
}

internal static class Workspace
{
    /// Must run after every resource and its "ports" are added.
    internal static void ApplyWorkspace(this IDistributedApplicationBuilder builder, Catalog catalog)
    {
        var context = builder.Stack();
        if (context.Workspace is not { } workspace) return;

        foreach (var resource in builder.Resources.OfType<IResourceWithEndpoints>())
        {
            var service = catalog.Services.GetValueOrDefault(resource.Name);
            if (service?.SharedPorts == true) continue;
            foreach (var endpoint in resource.Annotations.OfType<EndpointAnnotation>())
            {
                // null port + null target port on a proxyless endpoint = Aspire allocates one from
                // ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE (this window) when the AppHost starts.
                int? port = service?.WorkspacePorts.TryGetValue(endpoint.Name, out var offset) == true
                    ? workspace.PortStart + offset
                    : null;
                endpoint.Port = port;
                // A container keeps the port it listens on inside; only its host port moves into the window.
                if (!resource.IsContainer()) endpoint.TargetPort = port;
            }
        }
    }

    internal static string ReplaceWorkspaceTokens(string value, string name) =>
        value.Replace("{-workspace}", name.Length == 0 ? "" : $"-{name}").Replace("{-ws}", WsSuffix(name)).Replace("{workspace}", name);

    // No "-" in the id part, so "<prefix>-ws-<id>-" starts no other workspace's names: auth-x is "-ws-auth_x", not "-ws-auth-x".
    internal static string WsSuffix(string name) => name.Length == 0 ? "" : $"-ws-{name.Replace('-', '_')}";
}
