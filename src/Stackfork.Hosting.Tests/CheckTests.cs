using Aspire.Hosting;
using Xunit;

namespace Stackfork.Hosting.Tests;

// The builder is made the way the CLI's check app makes it.
[Collection(StackforkHome.Name)]
public sealed class CheckTests : IDisposable
{
    private readonly string _stack = Directory.CreateTempSubdirectory("stackfork-check-").FullName;

    public CheckTests()
    {
        var sample = Path.GetFullPath(Path.Combine(Projects.Sample_Stack_AppHost.ProjectPath, "..", "..", "samples", "Sample.Stack"));
        foreach (var file in new[] { "stack.jsonc", "services.jsonc", "externals.jsonc" })
            File.Copy(Path.Combine(sample, file), Path.Combine(_stack, file));
        Directory.CreateDirectory(AppHost);
        File.Copy(Path.Combine(Projects.Sample_Stack_AppHost.ProjectPath, "appsettings.json"), Path.Combine(AppHost, "appsettings.json"));
        Local("""{ "Secrets": { "quotes-dev": "demo-key" } }""");
    }

    private string AppHost => Path.Combine(_stack, "Sample.Stack.AppHost");

    public void Dispose() => Directory.Delete(_stack, recursive: true);

    private void Local(string json) => File.WriteAllText(Path.Combine(_stack, "secrets.jsonc"), json);

    private void Edit(string file, string from, string to)
    {
        var path = Path.Combine(_stack, file);
        var text = File.ReadAllText(path);
        Assert.Contains(from, text);
        File.WriteAllText(path, text.Replace(from, to));
    }

    private CheckResult Run(string? explain = null, string[]? args = null) =>
        Check.Run(DistributedApplication.CreateBuilder(new DistributedApplicationOptions { Args = args ?? [], ProjectDirectory = AppHost }), explain);

    [Fact]
    public void SampleIsClean()
    {
        var result = Run();
        Assert.Empty(result.Errors);
        Assert.Empty(result.Warnings);
        Assert.Null(result.Explain);
    }

    [Fact]
    public void TyposInLibrarySections()
    {
        Edit("services.jsonc", "\"envByTarget\": {", "\"envByTargt\": {");
        Edit("services.jsonc", "\"health\": \"/health\",\n      \"env\"", "\"helth\": \"/health\",\n      \"env\"");
        var errors = Run().Errors;
        Assert.Contains(errors, e => e.Contains("services.api.uses.log-level: unknown key \"envByTargt\""));
        Assert.Contains(errors, e => e.Contains("services.api: unknown key \"helth\""));
    }

    [Fact]
    public void MissingAndUnreferencedSecrets()
    {
        Local("""{ "Secrets": { "nobody-uses-it": "x" } }""");
        var result = Run();
        Assert.Empty(result.Errors);
        Assert.Contains("externals.jsonc: quotes.dev.apiKey: {secret:quotes-dev}: missing Secrets:quotes-dev in secrets.jsonc or personal.jsonc.", result.Warnings);
        Assert.Contains(result.Warnings, w => w.Contains("Secrets:nobody-uses-it: nothing references it"));
    }

    [Fact]
    public void StaleChoicesWarn()
    {
        var file = Path.Combine(_stack, "targets.json");
        File.WriteAllText(file, """{ "api": { "quotes": "stage", "log-level": "VERBOSE" }, "gone": { "x": "y" } }""");
        Environment.SetEnvironmentVariable("STACKFORK_TARGETS", file);
        try
        {
            var result = Run();
            Assert.Empty(result.Errors);
            Assert.Equal(
                [$"{file}: api.quotes: \"stage\" isn't one of its targets (local, dev), so it starts on the default.",
                 $"{file}: gone.x: services.jsonc has no such dependency, so the choice is ignored."],
                result.Warnings);
        }
        finally
        {
            Environment.SetEnvironmentVariable("STACKFORK_TARGETS", null);
        }
    }

    [Fact]
    public void FileThatDoesNotParse()
    {
        File.WriteAllText(Path.Combine(_stack, "externals.jsonc"), "{ \"quotes\": ");
        Assert.Contains(Run().Errors, e => e.Contains("externals.jsonc"));
    }

    [Fact]
    public void SwitchesInStackFileAreRefused()
    {
        Edit("stack.jsonc", "\"hooks\": [", "\"switches\": { \"x\": { \"targets\": { \"a\": { \"v\": \"1\" } } } },\n  \"hooks\": [");
        var errors = Run().Errors;
        Assert.Contains("stack.jsonc: \"switches\" moved to externals.jsonc (shared systems) or a service's uses.envByTarget.", errors);
        Assert.DoesNotContain(errors, e => e.Contains("unknown key \"switches\""));
    }

    [Fact]
    public void RunKeys()
    {
        Edit("services.jsonc", "\"project\": \"api/api.csproj\",", "\"project\": \"api/api.csproj\", \"npm\": \"api\",");
        Edit("services.jsonc", "\"project\": \"web/web.csproj\",", "\"project\": \"web/web.csproj\", \"cwd\": \"web\",");
        Edit("services.jsonc", "\"containerPorts\": { \"tcp\": 6379 },", "\"containerPorts\": { \"tcp\": 0 }, \"command\": \"redis-server\",");
        Edit("services.jsonc", "\"project\": \"quotes/quotes.csproj\",", "\"project\": \"quotes/quotes.csproj\", \"containerPorts\": { \"http\": 80 },");
        var errors = Run().Errors;
        Assert.Contains(errors, e => e.Contains("services.api: needs exactly one of \"project\", \"yarn\", \"npm\", \"python\", \"command\", \"image\", \"dockerfile\"."));
        Assert.Contains(errors, e => e.Contains("services.redis-container: needs exactly one of"));
        Assert.Contains(errors, e => e.Contains("services.redis-container: containerPorts.tcp must be a port from 1 to 65535."));
        Assert.Contains(errors, e => e.Contains("services.quotes: \"containerPorts\" needs \"image\" or \"dockerfile\"."));
        Assert.Contains(errors, e => e.Contains("services.web: \"cwd\" needs \"command\"."));
    }

    [Theory]
    [InlineData("switches")]
    [InlineData("Switches")]
    public void EmptySwitchesInStackFileAreRefused(string key)
    {
        Edit("stack.jsonc", "\"hooks\": [", $"\"{key}\": {{}},\n  \"hooks\": [");
        var errors = Run().Errors;
        Assert.Contains(errors, e => e.Contains("\"switches\" moved to externals.jsonc"));
        Assert.DoesNotContain(errors, e => e.Contains("unknown key"));
    }

    [Fact]
    public void ExternalWithItsOwnVariablesAndDefaultEnv()
    {
        Edit("externals.jsonc", "  \"quotes\": {", """
              "rabbit": {
                "env": { "Rabbit:Url": "{url}", "Rabbit:User": "{user}" },
                "local": { "url": "amqp://localhost/{workspace}", "user": "{cs:rabbit-local:user}" },
                "dev": { "url": "{cs:rabbit-dev}", "user": "{cs:rabbit-dev:user}" }
              },
              "quotes": {
            """);
        Edit("services.jsonc", "\"quotes\": { \"default\": \"local\" },", "\"quotes\": { \"default\": \"local\" }, \"rabbit\": { \"default\": \"local\" },");
        Local("""{ "Secrets": { "quotes-dev": "demo-key" }, "ConnectionStrings": { "rabbit-local": "amqp://u:p@localhost", "rabbit-dev": "amqp://u:p@dev" } }""");
        var result = Run("api");
        Assert.Empty(result.Errors);
        Assert.Contains("Rabbit:Url: uses.rabbit → local (default) → {url} → amqp://localhost/{workspace}", result.Explain!);
        Assert.Contains("Rabbit:User: uses.rabbit → dev → {user} → {cs:rabbit-dev:user}", result.Explain!);
    }

    [Fact]
    public void UsesEnvOverridesTheExternalsDefault()
    {
        Edit("services.jsonc", "\"quotes\": { \"default\": \"local\" },", "\"quotes\": { \"default\": \"local\", \"env\": { \"Quotes:Endpoint\": \"{url}\" } },");
        var result = Run("api");
        Assert.Empty(result.Errors);
        Assert.Contains("Quotes:Endpoint: uses.quotes → dev → {url} → https://example.com/", result.Explain!);
        Assert.DoesNotContain(result.Explain!, l => l.StartsWith("Quotes:Url"));
    }

    [Fact]
    public void EnvByTargetAddsTargetsToADependency()
    {
        Edit("services.jsonc", "\"quotes\": { \"default\": \"local\" },", "\"quotes\": { \"default\": \"none\", \"envByTarget\": { \"none\": {} } },");
        var result = Run("api");
        Assert.Empty(result.Errors);
        Assert.Contains("Quotes:ApiKey: uses.quotes → dev → {apiKey} → {secret:quotes-dev}", result.Explain!);
        Assert.DoesNotContain(result.Explain!, l => l.Contains("uses.quotes → none"));

        Edit("services.jsonc", "\"none\": {}", "\"dev\": {}");
        Assert.Contains("services.api.uses.quotes: envByTarget.dev is also a target of quotes.", Run().Errors);
    }

    [Fact]
    public void EnvIsRequiredSomewhere()
    {
        Edit("externals.jsonc", "\"env\": { \"Quotes:Url\": \"{url}\", \"Quotes:ApiKey\": \"{apiKey}\" },", "");
        Assert.Contains(Run().Errors, e => e.StartsWith("services.api.uses.quotes: \"env\" is required"));
    }

    [Fact]
    public void VariableATargetLacks()
    {
        Edit("externals.jsonc", "\"Quotes:ApiKey\": \"{apiKey}\"", "\"Quotes:ApiKey\": \"{apiKey}\", \"Quotes:Region\": \"{region}\"");
        Edit("externals.jsonc", "\"health\": \"/\"", "\"health\": \"/\", \"region\": \"eu\"");
        Assert.Contains("externals.jsonc: quotes.env.Quotes:Region: {region} isn't set by target local.", Run().Errors);
    }

    [Fact]
    public void ExplainShowsTemplatesNotValues()
    {
        var result = Run("api");
        Assert.Contains("Quotes:Url: uses.quotes → local (default) → {url} → {quotes.url} → {self.http.url}/quote", result.Explain!);
        Assert.Contains("Quotes:ApiKey: uses.quotes → dev → {apiKey} → {secret:quotes-dev}", result.Explain!);
        Assert.Contains("Logging:LogLevel:Default: uses.log-level → quiet (default) → Warning", result.Explain!);
        Assert.DoesNotContain(result.Explain!, l => l.Contains("demo-key"));
        Assert.Contains("--explain: no service \"nope\" in services.jsonc.", Run("nope").Errors);
    }

    [Theory]
    [InlineData("", "bus")]
    [InlineData("auth", "bus-ws-auth")]
    [InlineData("auth-x", "bus-ws-auth_x")]
    [InlineData("99998-reorg", "bus-ws-99998_reorg")]
    public void WsTokenHasNoHyphenInTheId(string workspace, string expected) =>
        Assert.Equal(expected, Workspace.ReplaceWorkspaceTokens("bus{-ws}", workspace));

    [Fact]
    public void WsTokenIsKnown()
    {
        Edit("services.jsonc", "\"Cors:Origin\": ", "\"Quotes:Bus\": \"quotes{-ws}\", \"Cors:Origin\": ");
        var result = Run("api");
        Assert.Empty(result.Errors);
        Assert.Contains(result.Explain!, l => l.StartsWith("Quotes:Bus:") && l.EndsWith("quotes{-ws}"));
    }

    [Fact]
    public void PortListIsChecked()
    {
        Edit("services.jsonc", "\"ports\": { \"http\": 5101 }", "\"ports\": { \"http\": 5101, \"https\": [5000, 5000], \"admin\": \"x\" }");
        Edit("services.jsonc", "\"ports\": { \"http\": 5102 }", "\"ports\": { \"http\": 5102, \"https\": [5100, 12000] }");
        Edit("services.jsonc", "\"ports\": { \"http\": 5100 }", "\"ports\": { \"http\": 5100, \"https\": [5300, 5301] }");
        Edit("services.jsonc", "\"workspacePorts\": { \"http\": 0 }", "\"workspacePorts\": { \"http\": 0, \"https\": 1 }");
        var errors = Run(args: ["--ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE=10000-22999"]).Errors;
        Assert.Contains(errors, e => e.Contains("services.api.ports.https: a port, or a list of distinct ports, from 1 to 65535."));
        Assert.Contains(errors, e => e.Contains("services.api.ports.admin: a port, or a list of distinct ports, from 1 to 65535."));
        Assert.Contains(errors, e => e.Contains("services.quotes.ports.https: 5100 is also services.web.ports.http."));
        Assert.Contains(errors, e => e.Contains("services.quotes.ports.https: 12000 is inside ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE 10000-22999."));
        Assert.Contains(errors, e => e.Contains("services.web.ports.https: a list is the same in every stack, so \"workspacePorts\" can't move it."));
    }

    [Fact]
    public void CheckTakesNoPoolPort()
    {
        var hub = Directory.CreateTempSubdirectory("stackfork-hub-").FullName;
        var old = Environment.GetEnvironmentVariable("STACKFORK_HOME");
        Environment.SetEnvironmentVariable("STACKFORK_HOME", hub);
        try
        {
            Edit("services.jsonc", "\"ports\": { \"http\": 5101 }", "\"ports\": { \"http\": 5101, \"https\": [5501, 5502] }");
            Edit("services.jsonc", "\"Cors:Origin\": ", "\"Pool\": \"{self.https.url}\", \"Cors:Origin\": ");
            var result = Run("api");
            Assert.Empty(result.Errors);
            Assert.Contains(result.Explain!, l => l.StartsWith("Pool:") && l.EndsWith("{self.https.url}"));
            Assert.False(Directory.Exists(Path.Combine(hub, "ports")));
        }
        finally
        {
            Environment.SetEnvironmentVariable("STACKFORK_HOME", old);
            Directory.Delete(hub, recursive: true);
        }
    }
}

// Tests that set STACKFORK_HOME, a process-wide variable, run one at a time, so none reads another's (or the real hub).
[CollectionDefinition(StackforkHome.Name)]
public sealed class StackforkHome
{
    public const string Name = "STACKFORK_HOME";
}
