using Microsoft.Extensions.Configuration;

namespace Stackfork.Hosting;

// No file or an empty Name is main; nothing here but the "{workspace}" tokens changes main.
// Contract 4 adds Ports ("window", a workspace; "usual", a named stack on main's ports, as in a cloud session) and Mode.
internal sealed record WorkspaceConfig
{
    private const int CurrentContract = 4;
    private const int OldestContract = 3;

    public int? Contract { get; init; }
    public string Name { get; init; } = "";
    public string ReposRoot { get; init; } = "";
    public int PortStart { get; init; }
    public string Ports { get; init; } = "window";
    public string Mode { get; init; } = "";

    // A workspace moves every port into its window; a stack on the usual ports keeps main's and only has a name.
    public bool MovesPorts => !Ports.Equals("usual", StringComparison.OrdinalIgnoreCase);

    public bool Cloud => IsCloud(Mode);

    internal static bool IsCloud(string? mode) => string.Equals(mode, "cloud", StringComparison.OrdinalIgnoreCase);

    // STACKFORK_ROOT for the hooks, as the CLI sets it: the workspace folder above repos/, else the repos root itself.
    public string Folder => MovesPorts ? Path.GetDirectoryName(Path.TrimEndingDirectorySeparator(ReposRoot))! : ReposRoot;

    internal static WorkspaceConfig? From(IConfiguration config)
    {
        var workspace = config.GetSection("Workspace").Get<WorkspaceConfig>();
        if (string.IsNullOrEmpty(workspace?.Name)) return null;
        return workspace.Contract switch
        {
            >= OldestContract and <= CurrentContract when workspace.ReposRoot.Length == 0
                => throw new InvalidOperationException("appsettings.Workspace.json: \"Workspace:ReposRoot\" is missing."),
            // Contract 3 has no Ports: every such file is a workspace's.
            OldestContract => workspace with { Ports = "window", Mode = "" },
            CurrentContract when workspace.Ports is not ("window" or "usual")
                => throw new InvalidOperationException($"appsettings.Workspace.json: \"Workspace:Ports\" is \"{workspace.Ports}\"; it is \"window\" or \"usual\"."),
            CurrentContract => workspace,
            null or < OldestContract => throw new InvalidOperationException(
                $"appsettings.Workspace.json has {(workspace.Contract is null ? "no Contract" : $"Contract {workspace.Contract}")}, from an older CLI; "
                + $"this Stackfork.Hosting reads Contract {OldestContract} to {CurrentContract}. Run `sfk up {workspace.Name}` to rewrite it."),
            _ => throw new InvalidOperationException(
                $"appsettings.Workspace.json has Contract {workspace.Contract}; this Stackfork.Hosting reads {OldestContract} to {CurrentContract}. Update Stackfork.Hosting."),
        };
    }
}

internal static class Workspace
{
    /// Must run after every resource and its "ports" are added.
    internal static void ApplyWorkspace(this IDistributedApplicationBuilder builder, Catalog catalog)
    {
        var context = builder.Stack();
        if (context.Workspace is not { MovesPorts: true } workspace) return;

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
