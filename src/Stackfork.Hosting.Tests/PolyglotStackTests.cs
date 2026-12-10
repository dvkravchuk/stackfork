using System.Text.Json;
using Aspire.Hosting;
using Aspire.Hosting.ApplicationModel;
using Aspire.Hosting.JavaScript;
using Aspire.Hosting.Python;
using Xunit;

namespace Stackfork.Hosting.Tests;

// samples/Polyglot.Stack: npm, python and command + cwd services, each run from its repo.
[Collection(StackforkHome.Name)]
public sealed class PolyglotStackTests : IDisposable
{
    private static readonly string Repos =
        Path.GetFullPath(Path.Combine(Projects.Sample_Stack_AppHost.ProjectPath, "..", "..", "samples", "repos"));

    private readonly string _appHost = Directory.CreateTempSubdirectory("stackfork-polyglot-").FullName;

    public PolyglotStackTests() => File.WriteAllText(Path.Combine(_appHost, "stackfork.json"),
        JsonSerializer.Serialize(new { StackDir = Path.Combine(Repos, "..", "Polyglot.Stack") }));

    public void Dispose() => Directory.Delete(_appHost, recursive: true);

    [Fact]
    public void EachServiceRunsFromItsRepo()
    {
        var builder = DistributedApplication.CreateBuilder(new DistributedApplicationOptions { Args = [], ProjectDirectory = _appHost });
        builder.AddStack();
        T Get<T>(string name) => Assert.IsType<T>(builder.Resources.Single(r => r.Name == name), exactMatch: false);

        foreach (var name in new[] { "shop-web", "admin-web", "gateway", "prices-api" })
        {
            var app = Get<JavaScriptAppResource>(name);
            Assert.Equal("npm", app.Command);
            Assert.Equal(Path.Combine(Repos, name), app.WorkingDirectory);
            Assert.Contains(app.Annotations.OfType<ResourceCommandAnnotation>(), c => c.Name == "install-npm-deps");
        }

        var orders = Get<PythonAppResource>("orders-api");
        Assert.Equal(Path.Combine(Repos, "orders-api"), orders.WorkingDirectory);

        var catalog = Get<ExecutableResource>("catalog-api");
        Assert.Equal("cargo", catalog.Command);
        Assert.Equal(Path.Combine(Repos, "catalog-api"), catalog.WorkingDirectory);
        Assert.Equal(5412, catalog.Annotations.OfType<EndpointAnnotation>().Single(e => e.Name == "http").Port);

        Assert.IsAssignableFrom<ProjectResource>(Get<IResource>("quotes"));
    }

    [Fact]
    public void DockerfileBuildsFromItsRepo()
    {
        var stack = Directory.CreateTempSubdirectory("stackfork-dockerfile-").FullName;
        try
        {
            Directory.CreateDirectory(Path.Combine(stack, "repos", "shop-api"));
            File.WriteAllText(Path.Combine(stack, "repos", "shop-api", "Dockerfile"), "FROM nginx\n");
            File.WriteAllText(Path.Combine(stack, "stack.jsonc"), """{ "name": "t", "root": "repos" }""");
            File.WriteAllText(Path.Combine(stack, "services.jsonc"), """
                { "services": { "shop-api": { "dockerfile": "shop-api/Dockerfile", "ports": { "http": 5480 }, "containerPorts": { "http": 80 } } } }
                """);
            File.WriteAllText(Path.Combine(_appHost, "stackfork.json"), JsonSerializer.Serialize(new { StackDir = stack }));

            var builder = DistributedApplication.CreateBuilder(new DistributedApplicationOptions { Args = [], ProjectDirectory = _appHost });
            builder.AddStack();
            var api = Assert.IsType<ContainerResource>(builder.Resources.Single(r => r.Name == "shop-api"));
            var build = api.Annotations.OfType<DockerfileBuildAnnotation>().Single();
            Assert.Equal(Path.Combine(stack, "repos", "shop-api"), build.ContextPath);
            var http = api.Annotations.OfType<EndpointAnnotation>().Single(e => e.Name == "http");
            Assert.Equal((5480, 80), (http.Port, http.TargetPort));
        }
        finally
        {
            Directory.Delete(stack, recursive: true);
        }
    }
}
