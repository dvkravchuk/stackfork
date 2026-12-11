using Aspire.Hosting.JavaScript;
using Microsoft.Extensions.DependencyInjection;

namespace Stackfork.Hosting;

internal sealed class RepoGroupResource(string name) : Resource(name), IResourceWithoutLifetime;

internal static class RepoResources
{
    internal static IResourceBuilder<RepoGroupResource> AddRepoGroup(
        this IDistributedApplicationBuilder builder, string name, string? iconName = null)
    {
        var group = builder.AddResource(new RepoGroupResource(name))
            .WithInitialState(new CustomResourceSnapshot
            {
                ResourceType = "Group",
                State = KnownResourceStates.Active,
                Properties = [],
            });

        return iconName is null ? group : group.WithIconName(iconName);
    }

    // Returns pass 2, which needs every resource of the stack to exist; null when the checkout lacks the service.
    internal static Action? AddService(this IDistributedApplicationBuilder builder, Catalog catalog, string name, ServiceConfig service)
    {
        if (service.Image is { } image)
        {
            return Configure(builder, catalog, service, builder.AddContainer(name, image));
        }

        if (service.Command is not null && service.Cwd is null)
        {
            return Configure(builder, catalog, service, builder.AddExecutable(name, service.Command, catalog.StackDir));
        }

        // A workspace cut from a branch that predates the project skips it, so the rest of the stack still starts.
        var path = builder.RepoPath(catalog, service.Project ?? service.Yarn ?? service.Npm ?? service.Python ?? service.Dockerfile ?? service.Cwd!);
        if (!File.Exists(path) && !Directory.Exists(path))
        {
            Console.WriteLine($"{name}: {path} not found, so it isn't registered.");
            return null;
        }

        if (service.Command is not null)
        {
            return Configure(builder, catalog, service, builder.AddExecutable(name, service.Command, path));
        }

        if (service.Dockerfile is not null)
        {
            return Configure(builder, catalog, service, builder.AddDockerfile(name, Path.GetDirectoryName(path)!, Path.GetFileName(path)));
        }

        if (service.Python is not null)
        {
            return Configure(builder, catalog, service, builder.AddPythonApp(name, Path.GetDirectoryName(path)!, Path.GetFileName(path)));
        }

        if (service.Project is not null)
        {
            // AddDotnetProject builds every project of the stack in one group when the AppHost starts, so one project that
            // doesn't compile (a workspace without a submodule, a broken branch) keeps every other service from starting.
#pragma warning disable CS0618
            var project = builder.AddProject(name, path, service.LaunchProfile);
#pragma warning restore CS0618
            return Configure(builder, catalog, service, project.Unproxied());
        }

        var app = builder.AddJavaScriptApp(name, path, service.Script);
        var (manager, title) = service.Yarn is null ? ("npm", "npm") : ("yarn", "Yarn");
        app = manager == "npm" ? app.WithNpm(install: false) : app.WithYarn(install: false);
        var pass2 = Configure(builder, catalog, service, app);

        // WithNpm() and WithYarn() always create a "<name>-installer" resource, whatever `install` says: hide it and start
        // it from a command on the app, so the dashboard has one row, not two.
        var installerName = $"{name}-installer";
        builder.CreateResourceBuilder<JavaScriptInstallerResource>(installerName).WithHidden();
        app.WithCommand(
            name: $"install-{manager}-deps",
            displayName: $"Install {title} Dependencies",
            executeCommand: async context =>
            {
                var commands = context.Services.GetRequiredService<ResourceCommandService>();
                return await commands.ExecuteCommandAsync(
                    installerName, KnownResourceCommands.StartCommand, context.CancellationToken);
            },
            commandOptions: new CommandOptions { IconName = "ArrowDownload" });

        return pass2;
    }

    private static Action Configure<T>(
        IDistributedApplicationBuilder builder, Catalog catalog, ServiceConfig service, IResourceBuilder<T> resource)
        where T : IResourceWithEndpoints, IResourceWithArgs, IResourceWithEnvironment
    {
        // A container's host port ("ports", else one from the window) maps to its own port inside ("containerPorts").
        foreach (var endpoint in service.Ports.Keys.Union(service.ContainerPorts.Keys))
        {
            int? port = service.Ports.TryGetValue(endpoint, out var p) ? p : null;
            var target = service.ContainerPorts.TryGetValue(endpoint, out var inside) ? inside : port;
            if (resource.Resource.Annotations.OfType<EndpointAnnotation>().Any(e => e.Name == endpoint))
            {
                resource.WithEndpoint(endpoint, e => { e.Port = port; e.TargetPort = target; e.IsProxied = false; });
            }
            else
            {
                resource.WithEndpoint(port: port, targetPort: target, scheme: endpoint is "http" or "https" ? endpoint : "tcp",
                    name: endpoint, isProxied: false);
            }
        }

        foreach (var endpoint in service.PortPools.Keys.Where(e => resource.Resource.Annotations.OfType<EndpointAnnotation>().Any(a => a.Name == e)))
        {
            throw new InvalidOperationException($"services.{resource.Resource.Name}.ports.{endpoint}: the resource already has a \"{endpoint}\" endpoint (its launch profile); give the list another name.");
        }

        if (service.Icon is not null) resource.WithIconName(service.Icon);
        if (!service.AutoStart) resource.WithExplicitStart();

        return () =>
        {
            var self = new Scope(builder, catalog, resource.Resource.Name);
            var args = builder.Stack().Workspace is not { MovesPorts: true } ? service.Args : [.. service.Args, .. service.WorkspaceArgs];
            if (args.Length > 0)
            {
                resource.WithArgs(ctx =>
                {
                    foreach (var arg in args)
                    {
                        ctx.Args.Add(Templates.Expand(arg, self)
                            ?? throw new InvalidOperationException($"services.{self.Self}: arg {arg} names a service this checkout doesn't have."));
                    }
                });
            }

            resource.WithCatalogEnvironment(builder, catalog);
            // Last, so ad hoc overrides win on key conflicts.
            if (service.Command is null) resource.WithAdHocEnvironmentOverrides();
            resource.WithTargetDisplay(builder);

            if (service.Group is { } group && builder.Resources.FirstOrDefault(r => r.Name == group) is { } parent)
            {
                resource.WithParentRelationship(parent);
            }

            // WithHttpHealthCheck picks https or http when it's called, so every endpoint has to exist by now.
            if (!string.IsNullOrEmpty(service.Health)) resource.WithHttpHealthCheck(service.Health);
            if (service.Home is { } home) resource.WithUrlForEndpoint(service.HomeEndpoint, url => url.Url = home);
        };
    }

    private static string RepoPath(this IDistributedApplicationBuilder builder, Catalog catalog, string relativePath)
    {
        var fullPath = Path.GetFullPath(Path.Combine(catalog.ReposRoot, relativePath));

        // A workspace must never run (and build) a main checkout.
        if (builder.Stack().Workspace is { } workspace
            && !fullPath.StartsWith(catalog.ReposRoot + Path.DirectorySeparatorChar,
                OperatingSystem.IsLinux() ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException($"'{fullPath}' is outside workspace '{workspace.Name}' ({catalog.ReposRoot}).");
        }

        return fullPath;
    }

    // Proxyless, so the bound port matches what browsers, env values and JWT issuers already hardcode.
    private static IResourceBuilder<T> Unproxied<T>(this IResourceBuilder<T> builder)
        where T : IResourceWithEndpoints
    {
        foreach (var endpointName in new[] { "http", "https" })
        {
            builder.WithEndpoint(endpointName, endpoint =>
            {
                endpoint.IsProxied = false;
                endpoint.TargetPort = endpoint.Port;
            }, createIfNotExists: false);
        }

        return builder;
    }
}
