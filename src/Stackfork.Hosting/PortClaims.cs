using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Stackfork.Hosting;

internal sealed record PortHolder(string Stack, string Workspace, string Resource, string Endpoint, int Pid);

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(PortHolder))]
internal sealed partial class PortJson : JsonSerializerContext;

// A "ports" entry with a list ("https": [5000, 5100]) is a pool endpoint, the same in main and every workspace: the first
// port of the list no live AppHost holds and nothing listens on. A start takes it when one of its templates uses the
// endpoint ({self.https.url}), so a target that doesn't use it takes nothing. <hub>/ports/<port>.json names the holder
// for the CLI; a file whose AppHost pid is gone holds nothing. The resource keeps the port across restarts until a
// switch-<dependency> gives it back, and the AppHost gives back all of its ports when it ends cleanly.
internal static class PortClaims
{
    private static readonly Lock Gate = new();
    private static readonly ConcurrentDictionary<(IResource, string), ResourceUrlAnnotation> Shown = new();
    private static int _releaseOnExit;

    // The CLI's hub: STACKFORK_HOME, else %LOCALAPPDATA%\stackfork or ~/.stackfork.
    internal static string Dir =>
        Path.Combine(Environment.GetEnvironmentVariable("STACKFORK_HOME") is { Length: > 0 } hub ? Path.GetFullPath(hub)
            : OperatingSystem.IsWindows() ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "stackfork")
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".stackfork"), "ports");

    internal static int[]? Parse(IReadOnlyCollection<string?> values)
    {
        var ports = values.Select(p => int.TryParse(p, out var n) && n is > 0 and <= 65535 ? n : 0).ToArray();
        return ports.Length == 0 || ports.Contains(0) || ports.Distinct().Count() != ports.Length ? null : ports;
    }

    // {<service>.<endpoint>.<property>} of a pool endpoint.
    internal static string Value(IDistributedApplicationBuilder builder, IResource resource, string endpoint, int[] pool, EndpointProperty property)
    {
        // A manifest, a test build or sfk check starts nothing, so it holds nothing and touches no file.
        var publish = builder.ExecutionContext.IsPublishMode || Check.Requested() is not null;
        var port = publish ? pool[0] : Claim(Dir, pool, Me(builder, resource.Name, endpoint));
        var scheme = endpoint is "http" or "https" ? endpoint : "tcp";
        var url = $"{scheme}://localhost:{port}";
        if (!publish) Show(resource, endpoint, url);
        return property switch
        {
            EndpointProperty.Url => url,
            EndpointProperty.Host => "localhost",
            EndpointProperty.IPV4Host => "127.0.0.1",
            EndpointProperty.Port or EndpointProperty.TargetPort => port.ToString(),
            EndpointProperty.HostAndPort => $"localhost:{port}",
            EndpointProperty.Scheme => scheme,
            _ => throw new InvalidOperationException($"{resource.Name}.{endpoint}: a pool endpoint has no {property}."),
        };
    }

    internal static int Claim(string dir, int[] ports, PortHolder me)
    {
        lock (Gate)
        {
            Directory.CreateDirectory(dir);
            foreach (var port in ports)
            {
                if (Read(dir, port) is { } held && held == me) return port;
            }

            var taken = new List<string>();
            foreach (var port in ports)
            {
                if (TryTake(dir, port, me) is { } holder)
                {
                    taken.Add($"{port}: {holder.Stack} · {holder.Workspace} {holder.Resource}");
                }
                else if (Listening(port))
                {
                    File.Delete(FileOf(dir, port));
                    taken.Add($"{port}: in use by another process");
                }
                else
                {
                    // aspire stop and sfk down end the AppHost cleanly; a killed one leaves files its dead pid frees.
                    if (Interlocked.Exchange(ref _releaseOnExit, 1) == 0) AppDomain.CurrentDomain.ProcessExit += (_, _) => ReleaseAll(dir);
                    return port;
                }
            }

            throw new InvalidOperationException(
                $"{me.Resource}.{me.Endpoint}: every port of {string.Join(", ", ports)} is taken. {string.Join("; ", taken)}. "
                + $"Free one: sfk down <workspace> there, or switch it to a target that doesn't use {me.Resource}.{me.Endpoint}.");
        }
    }

    internal static void Release(string dir, IResource resource)
    {
        lock (Gate)
        {
            Delete(dir, held => held.Resource == resource.Name);
        }
        foreach (var key in Shown.Keys.Where(k => k.Item1 == resource))
        {
            if (Shown.TryRemove(key, out var shown)) resource.Annotations.Remove(shown);
        }
    }

    internal static void ReleaseAll(string dir)
    {
        lock (Gate)
        {
            Delete(dir, _ => true);
        }
    }

    // The dashboard reads a resource's URL annotations at each state update, so the URL shows there while it is held.
    private static void Show(IResource resource, string endpoint, string url)
    {
        if (Shown.TryGetValue((resource, endpoint), out var shown) && shown.Url == url) return;
        var annotation = new ResourceUrlAnnotation { Url = url };
        if (Shown.TryRemove((resource, endpoint), out var old)) resource.Annotations.Remove(old);
        Shown[(resource, endpoint)] = annotation;
        resource.Annotations.Add(annotation);
    }

    internal static PortHolder Me(IDistributedApplicationBuilder builder, string resource, string endpoint) => new(
        Environment.GetEnvironmentVariable("STACKFORK_STACK") is { Length: > 0 } stack ? stack : builder.Configuration["name"] ?? "",
        builder.Stack().Workspace?.Name ?? "main", resource, endpoint, Environment.ProcessId);

    // Only this process's files.
    private static void Delete(string dir, Func<PortHolder, bool> which)
    {
        if (!Directory.Exists(dir)) return;
        foreach (var file in Directory.GetFiles(dir, "*.json"))
        {
            if (int.TryParse(Path.GetFileNameWithoutExtension(file), out var port) && Read(dir, port) is { } held
                && held.Pid == Environment.ProcessId && which(held))
                File.Delete(file);
        }
    }

    // null: taken now. Otherwise who holds it.
    private static PortHolder? TryTake(string dir, int port, PortHolder me)
    {
        for (var attempt = 0; attempt < 3; attempt++)
        {
            if (Write(dir, port, me)) return null;
            var held = Read(dir, port);
            if (held is not null && Alive(held.Pid)) return held;
            // ponytail: two AppHosts that find the same dead holder can both delete; the later one may drop the other's
            // fresh claim. Kestrel's bind error then names the port.
            File.Delete(FileOf(dir, port));
        }
        return Read(dir, port) ?? new PortHolder("?", "?", "?", "?", 0);
    }

    private static string FileOf(string dir, int port) => Path.Combine(dir, $"{port}.json");

    private static PortHolder? Read(string dir, int port)
    {
        try
        {
            return JsonSerializer.Deserialize(File.ReadAllText(FileOf(dir, port)), PortJson.Default.PortHolder);
        }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    // Written whole, then moved in: a reader never sees half a file, and a move without overwrite fails if it exists.
    private static bool Write(string dir, int port, PortHolder holder)
    {
        var temp = Path.Combine(dir, $".{port}.{Environment.ProcessId}.{Guid.NewGuid():N}.tmp");
        File.WriteAllText(temp, JsonSerializer.Serialize(holder, PortJson.Default.PortHolder));
        try
        {
            File.Move(temp, FileOf(dir, port));
            return true;
        }
        catch (IOException) when (File.Exists(FileOf(dir, port)))
        {
            File.Delete(temp);
            return false;
        }
    }

    private static bool Alive(int pid)
    {
        try
        {
            using var process = Process.GetProcessById(pid);
            return !process.HasExited;
        }
        catch (Exception e) when (e is ArgumentException or InvalidOperationException)
        {
            return false;
        }
        catch (System.ComponentModel.Win32Exception)
        {
            return true;
        }
    }

    // Connect, not bind: a listener on *:<port> (macOS AirPlay on 5000) may not stop a bind on 127.0.0.1.
    internal static bool Listening(int port) => new[] { IPAddress.Loopback, IPAddress.IPv6Loopback }.Any(address =>
    {
        try
        {
            using var client = new TcpClient(address.AddressFamily);
            return client.ConnectAsync(address, port).Wait(TimeSpan.FromMilliseconds(300)) && client.Connected;
        }
        catch (Exception)
        {
            return false;
        }
    });
}
