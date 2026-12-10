using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using Xunit;

namespace Stackfork.Hosting.Tests;

public sealed class PortClaimsTests : IDisposable
{
    private readonly string _dir = Directory.CreateTempSubdirectory("stackfork-ports-").FullName;
    private readonly int[] _ports = FreePorts(3);

    public void Dispose() => Directory.Delete(_dir, recursive: true);

    private static PortHolder Me(string resource) => new("acme", "w1", resource, "https", Environment.ProcessId);

    private void HeldBy(int port, int pid) =>
        File.WriteAllText(Path.Combine(_dir, $"{port}.json"), $$"""{"stack":"acme","workspace":"main","resource":"shop-web","endpoint":"https","pid":{{pid}}}""");

    [Fact]
    public void FirstFreeThenTheSameForTheSameResource()
    {
        Assert.Equal(_ports[0], PortClaims.Claim(_dir, _ports, Me("web")));
        Assert.Equal(_ports[0], PortClaims.Claim(_dir, _ports, Me("web")));
        Assert.Equal(_ports[1], PortClaims.Claim(_dir, _ports, Me("other")));
        Assert.Contains("\"resource\":\"web\"", File.ReadAllText(Path.Combine(_dir, $"{_ports[0]}.json")));
    }

    [Fact]
    public void ALiveHolderIsSkippedADeadOneIsTakenOver()
    {
        using var other = LiveProcess();
        HeldBy(_ports[0], other.Id);
        HeldBy(_ports[1], DeadPid());
        Assert.Equal(_ports[1], PortClaims.Claim(_dir, _ports, Me("web")));
    }

    [Fact]
    public void APortSomethingListensOnIsSkipped()
    {
        using var listener = new TcpListener(IPAddress.Loopback, _ports[0]);
        listener.Start();
        Assert.Equal(_ports[1], PortClaims.Claim(_dir, _ports, Me("web")));
        Assert.False(File.Exists(Path.Combine(_dir, $"{_ports[0]}.json")));
    }

    [Fact]
    public void AllTakenNamesEveryHolder()
    {
        using var listener = new TcpListener(IPAddress.Loopback, _ports[0]);
        listener.Start();
        using var other = LiveProcess();
        HeldBy(_ports[1], other.Id);
        PortClaims.Claim(_dir, _ports, Me("first"));
        var e = Assert.Throws<InvalidOperationException>(() => PortClaims.Claim(_dir, _ports, Me("web")));
        Assert.Contains($"{_ports[0]}: in use by another process", e.Message);
        Assert.Contains($"{_ports[1]}: acme · main shop-web", e.Message);
        Assert.Contains($"{_ports[2]}: acme · w1 first", e.Message);
    }

    [Fact]
    public void ReleaseFreesOneResourcesReleaseAllEveryPortOfThisProcess()
    {
        var port = PortClaims.Claim(_dir, _ports, Me("web"));
        PortClaims.Claim(_dir, _ports, Me("other"));
        HeldBy(_ports[2], 1);
        PortClaims.Release(_dir, new RepoGroupResource("web"));
        Assert.Equal(port, PortClaims.Claim(_dir, _ports, Me("third")));
        PortClaims.ReleaseAll(_dir);
        Assert.Equal([Path.Combine(_dir, $"{_ports[2]}.json")], Directory.GetFiles(_dir));
    }

    [Theory]
    [InlineData("5000,5100,5200", new[] { 5000, 5100, 5200 })]
    [InlineData("5000,5000", null)]
    [InlineData("", null)]
    [InlineData("0", null)]
    [InlineData("x", null)]
    public void Parse(string list, int[]? expected) =>
        Assert.Equal(expected, PortClaims.Parse(list.Length == 0 ? [] : list.Split(',')));

    private sealed class Live(Process process) : IDisposable
    {
        public int Id => process.Id;
        public void Dispose() { process.Kill(); process.WaitForExit(); process.Dispose(); }
    }

    private static Live LiveProcess() => new(Process.Start(OperatingSystem.IsWindows()
        ? new ProcessStartInfo("ping") { ArgumentList = { "-n", "60", "127.0.0.1" }, RedirectStandardOutput = true }
        : new ProcessStartInfo("sleep") { ArgumentList = { "60" } })!);

    private static int DeadPid()
    {
        using var process = Process.Start(new ProcessStartInfo(OperatingSystem.IsWindows() ? "cmd" : "true") { ArgumentList = { } })!;
        if (OperatingSystem.IsWindows()) process.Kill();
        process.WaitForExit();
        return process.Id;
    }

    // Ports the OS just handed out are almost surely free; none of them is listened on afterwards.
    private static int[] FreePorts(int count)
    {
        var listeners = Enumerable.Range(0, count).Select(_ => new TcpListener(IPAddress.Loopback, 0)).ToList();
        listeners.ForEach(l => l.Start());
        var ports = listeners.Select(l => ((IPEndPoint)l.LocalEndpoint).Port).ToArray();
        listeners.ForEach(l => l.Stop());
        return ports;
    }
}
