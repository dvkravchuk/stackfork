using Aspire.Hosting;
using Aspire.Hosting.ApplicationModel;
using Aspire.Hosting.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Stackfork.Hosting.Tests;

// Publish mode: nothing starts. A workspace's keys are passed as arguments, as `sfk up` writes them.
[Collection(StackforkHome.Name)]
public class SampleStackTests
{
    private static readonly string SamplesDir =
        Path.GetFullPath(Path.Combine(Projects.Sample_Stack_AppHost.ProjectPath, "..", "..", "samples"));

    [Fact]
    public async Task Main()
    {
        await using var builder = await DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>(["--Secrets:quotes-dev=demo-key"]);

        Assert.Equal(["api", "quotes", "redis-local", "web"], Names(builder).Where(n => n is "api" or "quotes" or "redis-local" or "web").Order());
        Assert.Equal("Sample.Stack · main", builder.Configuration["AppHost:DashboardApplicationName"]);
        Assert.Equal(5100, Endpoint(builder, "web", "http").Port);
        Assert.Equal(5101, Endpoint(builder, "api", "http").Port);
        Assert.Equal(5102, Endpoint(builder, "quotes", "http").Port);
        Assert.Equal(6380, Endpoint(builder, "redis-local", "tcp").Port);
        Assert.Equal(Path.Combine(SamplesDir, "repos", "api", "api.csproj"), Resource(builder, "api").Annotations.OfType<IProjectMetadata>().Single().ProjectPath);

        var api = await Env(builder, "api");
        Assert.Contains("redis-local", api["Redis__ConnectionString"]);
        Assert.Contains("quotes", api["Quotes__Url"]);
        Assert.Equal("Warning", api["Logging__LogLevel__Default"]);
        Assert.Equal("", (await Env(builder, "quotes"))["QUOTES_NAMESPACE"]);
        Assert.Equal("quotes", (await Env(builder, "quotes"))["QUOTES_BUS"]);
        Assert.Equal("", api["Quotes__ApiKey"]);
        Assert.Contains(Resource(builder, "api").Annotations.OfType<ResourceCommandAnnotation>(), c => c.Name == "switch-quotes");
        Assert.Contains(Resource(builder, "api").Annotations.OfType<ResourceCommandAnnotation>(), c => c.Name == "switch-log-level");
        Assert.Contains(Resource(builder, "api").Annotations.OfType<ResourceCommandAnnotation>(), c => c.Name == "switch-redis");

        // Main: the host port from "ports", the port inside the container from "containerPorts".
        var redis = Assert.IsType<ContainerResource>(Resource(builder, "redis-container"));
        Assert.Equal("redis", redis.Annotations.OfType<ContainerImageAnnotation>().Single().Image);
        Assert.Equal("7", redis.Annotations.OfType<ContainerImageAnnotation>().Single().Tag);
        Assert.Equal(6381, Endpoint(builder, "redis-container", "tcp").Port);
        Assert.Equal(6379, Endpoint(builder, "redis-container", "tcp").TargetPort);
    }

    [Fact]
    public async Task ContainerTarget()
    {
        var file = TargetsFile("""{ "api": { "redis": "container" } }""");
        await using var builder = await DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>(
            ["--Workspace:Contract=3", "--Workspace:Name=101-demo",
             $"--Workspace:ReposRoot={Path.Combine(SamplesDir, "repos")}", "--Workspace:PortStart=30000", $"--Workspace:Targets={file}"]);

        Assert.Contains("redis-container", (await Env(builder, "api"))["Redis__ConnectionString"]);
        // A workspace moves only the host port into its window; the container still listens on its own port.
        Assert.Null(Endpoint(builder, "redis-container", "tcp").Port);
        Assert.Equal(6379, Endpoint(builder, "redis-container", "tcp").TargetPort);
    }

    [Fact]
    public async Task Workspace()
    {
        await using var builder = await DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>(
            ["--Workspace:Contract=3", "--Workspace:Name=101-demo", $"--Workspace:ReposRoot={Path.Combine(SamplesDir, "repos")}", "--Workspace:PortStart=30000"]);

        Assert.Equal("Sample.Stack · 101-demo", builder.Configuration["AppHost:DashboardApplicationName"]);
        // workspacePorts pins web to the start of the window; the rest come from the window when the AppHost starts.
        Assert.Equal(30000, Endpoint(builder, "web", "http").Port);
        Assert.Null(Endpoint(builder, "api", "http").Port);
        Assert.Null(Endpoint(builder, "redis-local", "tcp").Port);
        Assert.Equal("101-demo", (await Env(builder, "quotes"))["QUOTES_NAMESPACE"]);
        Assert.Equal("quotes-ws-101_demo", (await Env(builder, "quotes"))["QUOTES_BUS"]);
        Assert.Equal(Path.Combine(SamplesDir, "repos", "api", "api.csproj"), Resource(builder, "api").Annotations.OfType<IProjectMetadata>().Single().ProjectPath);
    }

    // A cloud session: main's ports and repos under a name of its own, stack.jsonc's "cloud" defaults, secrets from the environment.
    [Fact]
    public async Task Cloud()
    {
        Environment.SetEnvironmentVariable("Secrets__quotes-dev", "env-key");
        Environment.SetEnvironmentVariable("Services__api__uses__log-level__default", "verbose");
        try
        {
            await using var builder = await DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>(
                ["--Workspace:Contract=4", "--Workspace:Name=cloud-ab12cd34", $"--Workspace:ReposRoot={Path.Combine(SamplesDir, "repos")}",
                 "--Workspace:Ports=usual", "--Workspace:Mode=cloud", "--cloud:targets:redis=container", "--cloud:targets:api.quotes=dev", "--cloud:skip:0=redis-local"]);

            Assert.Equal("Sample.Stack · cloud-ab12cd34", builder.Configuration["AppHost:DashboardApplicationName"]);
            Assert.Equal(5100, Endpoint(builder, "web", "http").Port);
            Assert.Equal(5101, Endpoint(builder, "api", "http").Port);
            Assert.Equal(6381, Endpoint(builder, "redis-container", "tcp").Port);
            Assert.Equal("cloud-ab12cd34", (await Env(builder, "quotes"))["QUOTES_NAMESPACE"]);
            Assert.Equal("quotes-ws-cloud_ab12cd34", (await Env(builder, "quotes"))["QUOTES_BUS"]);

            var api = await Env(builder, "api");
            Assert.Contains("redis-container", api["Redis__ConnectionString"]);
            Assert.Equal("https://example.com/", api["Quotes__Url"]);
            Assert.Equal("Debug", api["Logging__LogLevel__Default"]);
            Assert.Equal("env-key", builder.Configuration["Secrets:quotes-dev"]);
            Assert.Contains(Resource(builder, "redis-local").Annotations, a => a.GetType().Name == "ExplicitStartupAnnotation");
        }
        finally
        {
            Environment.SetEnvironmentVariable("Secrets__quotes-dev", null);
            Environment.SetEnvironmentVariable("Services__api__uses__log-level__default", null);
        }
    }

    // Without Mode cloud the environment's Secrets__ variables are no source over the files.
    [Fact]
    public async Task UsualPortsWithoutCloud()
    {
        await using var builder = await DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>(
            ["--Secrets:quotes-dev=demo-key", "--Workspace:Contract=4", "--Workspace:Name=usual", $"--Workspace:ReposRoot={Path.Combine(SamplesDir, "repos")}",
             "--Workspace:Ports=usual", "--cloud:skip:0=redis-local"]);

        Assert.Equal(5100, Endpoint(builder, "web", "http").Port);
        Assert.Equal("usual", (await Env(builder, "quotes"))["QUOTES_NAMESPACE"]);
        Assert.DoesNotContain(Resource(builder, "redis-local").Annotations, a => a.GetType().Name == "ExplicitStartupAnnotation");
    }

    [Fact]
    public async Task BadPorts()
    {
        var e = await Assert.ThrowsAnyAsync<Exception>(() => DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>(
            ["--Workspace:Contract=4", "--Workspace:Name=x", $"--Workspace:ReposRoot={SamplesDir}", "--Workspace:Ports=other"]));
        Assert.Contains("\"Workspace:Ports\" is \"other\"", e.ToString());
    }

    // A list in "ports" is a pool: a template that uses the endpoint takes a free port of it, shown in the dashboard too.
    [Fact]
    public async Task PoolEndpoint()
    {
        var hub = Directory.CreateTempSubdirectory("stackfork-hub-").FullName;
        var old = Environment.GetEnvironmentVariable("STACKFORK_HOME");
        Environment.SetEnvironmentVariable("STACKFORK_HOME", hub);
        try
        {
            var (first, second) = (FreePort(), FreePort());
            await using var builder = await DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>(
                ["--Secrets:quotes-dev=demo-key", $"--services:api:ports:https:0={first}", $"--services:api:ports:https:1={second}",
                 "--services:api:env:POOL_URL={self.https.url}", "--services:api:env:POOL_PORT={self.https.port}"]);

            var api = Resource(builder, "api");
            Assert.DoesNotContain(api.Annotations.OfType<EndpointAnnotation>(), e => e.Name == "https");
            var env = await Env(builder, "api");
            Assert.Equal($"https://localhost:{first}", env["POOL_URL"]);
            Assert.Equal($"{first}", env["POOL_PORT"]);
            Assert.Contains($"\"resource\":\"api\",\"endpoint\":\"https\"", File.ReadAllText(Path.Combine(hub, "ports", $"{first}.json")));
            Assert.Contains(api.Annotations.OfType<ResourceUrlAnnotation>(), u => u.Url == $"https://localhost:{first}");

            PortClaims.Release(PortClaims.Dir, api);
            Assert.Empty(Directory.GetFiles(Path.Combine(hub, "ports"), "*.json"));
            Assert.DoesNotContain(api.Annotations.OfType<ResourceUrlAnnotation>(), u => u.Url == $"https://localhost:{first}");
        }
        finally
        {
            Environment.SetEnvironmentVariable("STACKFORK_HOME", old);
            Directory.Delete(hub, recursive: true);
        }
    }

    [Fact]
    public async Task ChosenTargets()
    {
        var file = TargetsFile("""{ "API": { "Quotes": "DEV", "log-level": "verbose" } }""");
        await using var builder = await DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>(
            ["--Secrets:quotes-dev=demo-key", "--Workspace:Contract=3", "--Workspace:Name=101-demo",
             $"--Workspace:ReposRoot={Path.Combine(SamplesDir, "repos")}", "--Workspace:PortStart=30000", $"--Workspace:Targets={file}"]);

        var api = await Env(builder, "api");
        Assert.Equal("https://example.com/", api["Quotes__Url"]);
        Assert.Equal("Debug", api["Logging__LogLevel__Default"]);
        Assert.Equal("dev", Current(builder, "api", "quotes"));
    }

    [Fact]
    public async Task MainReadsStackforkTargetsEnv()
    {
        var file = TargetsFile("""{ "api": { "quotes": "dev" } }""");
        Environment.SetEnvironmentVariable("STACKFORK_TARGETS", file);
        try
        {
            await using var builder = await DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>(["--Secrets:quotes-dev=demo-key"]);
            Assert.Equal("https://example.com/", (await Env(builder, "api"))["Quotes__Url"]);
        }
        finally
        {
            Environment.SetEnvironmentVariable("STACKFORK_TARGETS", null);
        }
    }

    [Fact]
    public async Task StaleChoiceStartsOnDefault()
    {
        var file = TargetsFile("""{ "api": { "quotes": "stage" }, "gone": { "x": "y" } }""");
        await using var builder = await DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>(
            ["--Secrets:quotes-dev=demo-key", $"--Workspace:Targets={file}"]);
        Assert.Contains("quotes", (await Env(builder, "api"))["Quotes__Url"]);
        Assert.Equal("local", Current(builder, "api", "quotes"));
    }

    // Without the chosen target the missing secret leaves dev out and with it the switch; chosen, it stays and fails at start.
    [Fact]
    public async Task ChosenTargetMissingSecretIsKept()
    {
        await using (var plain = await DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>([]))
        {
            Assert.DoesNotContain(Resource(plain, "api").Annotations.OfType<ResourceCommandAnnotation>(), c => c.Name == "switch-quotes");
        }
        var file = TargetsFile("""{ "api": { "quotes": "dev" } }""");
        await using var builder = await DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>([$"--Workspace:Targets={file}"]);
        Assert.Equal("dev", Current(builder, "api", "quotes"));
        Assert.Contains(Resource(builder, "api").Annotations.OfType<ResourceCommandAnnotation>(), c => c.Name == "switch-quotes");
    }

    // A dashboard switch is saved to the snapshot's file (it wins over STACKFORK_TARGETS); a value that is no target is refused.
    [Fact]
    public async Task SwitchSavesOnlyATarget()
    {
        var hub = Directory.CreateTempSubdirectory("stackfork-hub-").FullName;
        var old = Environment.GetEnvironmentVariable("STACKFORK_HOME");
        Environment.SetEnvironmentVariable("STACKFORK_HOME", hub);
        var file = TargetsFile("{}");
        var fromEnv = TargetsFile("{}");
        Environment.SetEnvironmentVariable("STACKFORK_TARGETS", fromEnv);
        try
        {
            await using var builder = await DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>(
                ["--Secrets:quotes-dev=demo-key", $"--Workspace:Targets={file}"]);
            await using var app = await builder.BuildAsync();
            var command = Resource(builder, "api").Annotations.OfType<ResourceCommandAnnotation>().Single(c => c.Name == "switch-quotes");
            Task<ExecuteCommandResult> Switch(string value) => command.ExecuteCommand(new ExecuteCommandContext
            {
                Services = app.Services,
                Logger = NullLogger.Instance,
                ResourceName = "api",
                CancellationToken = CancellationToken.None,
                Arguments = new InteractionInputCollection([new InteractionInput { Name = "value", InputType = InputType.Text, Value = value }]),
            });

            Assert.False((await Switch("bogus")).Success);
            Assert.Equal("local", Current(builder, "api", "quotes"));
            Assert.Empty(Chosen.Read(file));

            Assert.True((await Switch("dev")).Success);
            Assert.Equal("dev", Current(builder, "api", "quotes"));
            Assert.Equal("dev", Chosen.Read(file)["api"]["quotes"]);
            Assert.Empty(Chosen.Read(fromEnv));
        }
        finally
        {
            Environment.SetEnvironmentVariable("STACKFORK_TARGETS", null);
            Environment.SetEnvironmentVariable("STACKFORK_HOME", old);
            Directory.Delete(hub, recursive: true);
        }
    }

    // Without the dev secret quotes has one target and no switch, but sfk ls <id> still reads where it points.
    [Fact]
    public async Task StartShowsOneTargetDependencies()
    {
        await using var builder = await DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>([]);
        await using var app = await builder.BuildAsync();
        var notifications = app.Services.GetRequiredService<ResourceNotificationService>();
        await Switches.ShowTargetsAsync(notifications, Resource(builder, "api"));
        Assert.True(notifications.TryGetCurrentState("api", out var state));
        var props = state.Snapshot.Properties.ToDictionary(p => p.Name, p => p.Value);
        Assert.Equal("local", props["target.quotes"]);
        Assert.Equal("quiet", props["target.log-level"]);
    }

    [Fact]
    public void PersistKeepsOnlyWhatDiffersFromTheDefault()
    {
        var file = Path.Combine(Directory.CreateTempSubdirectory("stackfork-targets-").FullName, "sub", "targets.json");
        Chosen.Persist(file, "api", "quotes", "dev", "local");
        Assert.Equal("dev", Chosen.Read(file)["api"]["quotes"]);

        Chosen.Persist(file, "web", "api", "dev", "local");
        Chosen.Persist(file, "API", "QUOTES", "stage", "local");
        var read = Chosen.Read(file);
        Assert.Equal("stage", read["api"]["quotes"]);
        Assert.Single(read["api"]);
        Assert.Equal("dev", read["web"]["api"]);

        Chosen.Persist(file, "api", "quotes", "local", "local");
        read = Chosen.Read(file);
        Assert.False(read.ContainsKey("api"));
        Assert.Equal("dev", read["web"]["api"]);
        Assert.Empty(Directory.GetFiles(Path.GetDirectoryName(file)!, "*.tmp"));
    }

    [Fact]
    public void PersistAtTheSameMomentKeepsEveryChoice()
    {
        var file = Path.Combine(Directory.CreateTempSubdirectory("stackfork-targets-").FullName, "targets.json");
        Parallel.For(0, 32, i => Chosen.Persist(file, $"svc{i}", "quotes", "dev", "local"));
        Assert.Equal(32, Chosen.Read(file).Count);
        Assert.Empty(Directory.GetFiles(Path.GetDirectoryName(file)!, "*.tmp"));
    }

    private static string TargetsFile(string json)
    {
        var file = Path.Combine(Directory.CreateTempSubdirectory("stackfork-targets-").FullName, "targets.json");
        File.WriteAllText(file, json);
        return file;
    }

    private static string? Current(IDistributedApplicationTestingBuilder builder, string resource, string dependency) =>
        Resource(builder, resource).Annotations.OfType<CurrentTargetAnnotation>().Single(a => a.Dependency == dependency).Current();

    private static int FreePort()
    {
        var listener = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0);
        listener.Start();
        var port = ((System.Net.IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return port;
    }

    [Theory]
    [InlineData(null)]
    [InlineData("1")]
    public async Task OldContract(string? contract)
    {
        string[] args = ["--Workspace:Name=101-demo", $"--Workspace:Root={SamplesDir}", "--Workspace:PortStart=30000"];
        if (contract is not null) args = [$"--Workspace:Contract={contract}", .. args];
        var e = await Assert.ThrowsAnyAsync<Exception>(() => DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>(args));
        Assert.Contains("Run `sfk up 101-demo` to rewrite it", e.ToString());
    }

    [Fact]
    public async Task UnknownContract()
    {
        var e = await Assert.ThrowsAnyAsync<Exception>(() => DistributedApplicationTestingBuilder.CreateAsync<Projects.Sample_Stack_AppHost>(
            ["--Workspace:Contract=5", "--Workspace:Name=101-demo", $"--Workspace:ReposRoot={SamplesDir}", "--Workspace:PortStart=30000"]));
        Assert.Contains("Contract 5", e.ToString());
    }

    private static IEnumerable<string> Names(IDistributedApplicationTestingBuilder builder) => builder.Resources.Select(r => r.Name);

    private static IResource Resource(IDistributedApplicationTestingBuilder builder, string name) => builder.Resources.Single(r => r.Name == name);

    private static EndpointAnnotation Endpoint(IDistributedApplicationTestingBuilder builder, string resource, string name) =>
        Resource(builder, resource).Annotations.OfType<EndpointAnnotation>().Single(e => e.Name == name);

    private static async Task<Dictionary<string, string>> Env(IDistributedApplicationTestingBuilder builder, string resource)
    {
        var config = await ExecutionConfigurationBuilder.Create(Resource(builder, resource))
            .WithEnvironmentVariablesConfig()
            .BuildAsync(new DistributedApplicationExecutionContext(DistributedApplicationOperation.Publish), NullLogger.Instance, CancellationToken.None);
        Assert.Null(config.Exception);
        return config.EnvironmentVariablesWithUnprocessed.ToDictionary(e => e.Key, e => e.Value.Item1 switch
        {
            null => "",
            string s => s,
            IManifestExpressionProvider p => p.ValueExpression,
            var v => v.ToString() ?? "",
        });
    }
}
