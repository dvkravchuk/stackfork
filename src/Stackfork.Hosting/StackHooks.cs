using System.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Stackfork.Hosting;

internal static class StackHooks
{
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(120);
    private static readonly Lock DoneFile = new();

    /// Run after every resource is added. In a workspace a hook's "when" goes into hooks.done before its "up" runs,
    /// failed or not (the resource may still make what "rm" cleans up): the CLI's rm runs only the "rm" of hooks listed there.
    internal static void ApplyStackHooks(this IDistributedApplicationBuilder builder, Catalog catalog)
    {
        var context = builder.Stack();
        var workspace = context.Workspace;
        var environment = new Dictionary<string, string>
        {
            ["STACKFORK_ID"] = workspace?.Name ?? "",
            // The name the CLI knows the stack by; only the CLI can pass it down.
            ["STACKFORK_STACK"] = Environment.GetEnvironmentVariable("STACKFORK_STACK") ?? "",
            ["STACKFORK_ROOT"] = workspace?.Folder ?? catalog.ReposRoot,
            ["STACKFORK_PORT_START"] = workspace is { MovesPorts: true } ? workspace.PortStart.ToString() : "",
            ["STACKFORK_APPHOST_DIR"] = builder.AppHostDirectory,
            ["STACKFORK_STACK_DIR"] = catalog.StackDir,
            ["STACKFORK_SECRETS"] = context.Secrets,
            ["STACKFORK_PERSONAL"] = context.Personal,
        };
        // A cloud stack lists them next to its workspace file, out of the clone; sfk down runs their rm.
        var doneFile = workspace is null ? null
            : workspace.MovesPorts ? Path.Combine(catalog.StackDir, "hooks.done")
            : Path.Combine(Path.GetDirectoryName(StackHost.WorkspaceFileOf(builder.AppHostDirectory))!, "hooks.done");

        foreach (var hook in catalog.Hooks)
        {
            var (dependency, target) = (hook.When.Split('=')[0], hook.When.Split('=')[1]);
            var command = Workspace.ReplaceWorkspaceTokens(hook.Up, workspace?.Name ?? "");
            var gate = new SemaphoreSlim(1, 1);
            var done = false;
            var attempts = 0;

            foreach (var resource in builder.Resources.Where(r => Targets(r, dependency, null)))
            {
                builder.Eventing.Subscribe<BeforeResourceStartedEvent>(resource, async (evt, ct) =>
                {
                    if (done || !Targets(resource, dependency, target)) return;

                    // Resources starting together share one run: whoever waited behind a run, even a
                    // failed one, doesn't repeat it. A later, separate start retries a failure.
                    var seen = attempts;
                    await gate.WaitAsync(ct);
                    try
                    {
                        if (done || attempts != seen) return;
                        attempts++;
                        if (doneFile is not null) MarkDone(doneFile, hook.When);
                        var logger = evt.Services.GetRequiredService<ResourceLoggerService>().GetLogger(resource);
                        string expanded;
                        try
                        {
                            expanded = Templates.ExpandConfig(command, builder.Configuration);
                        }
                        catch (InvalidOperationException e)
                        {
                            logger.LogWarning("Hook \"{When}\" skipped, starting anyway: {Error}", hook.When, e.Message);
                            return;
                        }
                        done = await RunAsync(hook.When, expanded, command, catalog.StackDir, environment, logger, ct);
                    }
                    finally
                    {
                        gate.Release();
                    }
                });
            }
        }
    }

    private static bool Targets(IResource resource, string dependency, string? target) =>
        resource.Annotations.OfType<CurrentTargetAnnotation>()
            .Any(a => a.Dependency == dependency && (target is null || a.Current() == target));

    private static void MarkDone(string file, string when)
    {
        lock (DoneFile)
        {
            if (!File.Exists(file) || !File.ReadAllLines(file).Contains(when)) File.AppendAllLines(file, [when]);
        }
    }

    // Hooks are POSIX sh on every OS. On Windows that's Git for Windows' <Git>\bin\sh.exe, found from the git.exe on
    // PATH: <Git>\cmd\git.exe or <Git>\mingw64\bin\git.exe.
    private static string? Shell()
    {
        if (!OperatingSystem.IsWindows()) return "sh";
        var path = (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries);
        var sh = path.Select(dir => Path.Combine(dir, "sh.exe"))
            .Concat(path.Where(dir => File.Exists(Path.Combine(dir, "git.exe")))
                .SelectMany(dir => new[] { Path.Combine(dir, "..", "bin", "sh.exe"), Path.Combine(dir, "..", "..", "bin", "sh.exe") }))
            .FirstOrDefault(File.Exists);
        return sh is null ? null : Path.GetFullPath(sh);
    }

    // shown: the command as logged, {cfg:} unexpanded, so no setting's value reaches the console log.
    private static async Task<bool> RunAsync(
        string when, string command, string shown, string cwd, Dictionary<string, string> environment, ILogger logger, CancellationToken ct)
    {
        if (Shell() is not { } shell)
        {
            logger.LogWarning("Hook \"{When}\" skipped: no sh (on Windows it comes with Git for Windows)", when);
            return false;
        }

        var start = new ProcessStartInfo(shell, ["-c", command])
        {
            WorkingDirectory = cwd,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        foreach (var (name, value) in environment) start.Environment[name] = value;

        using var process = Process.Start(start)!;
        var stdout = process.StandardOutput.ReadToEndAsync();
        var stderr = process.StandardError.ReadToEndAsync();

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(Timeout);
        var timedOut = false;
        try
        {
            await process.WaitForExitAsync(timeout.Token);
        }
        catch (OperationCanceledException)
        {
            timedOut = true;
            process.Kill(entireProcessTree: true);
        }

        // Bounded: something the hook left running in the background can keep the pipes open.
        string output;
        try
        {
            output = string.Join('\n', (await Task.WhenAll(stdout, stderr).WaitAsync(TimeSpan.FromSeconds(5)))
                .Select(s => s.Trim()).Where(s => s.Length > 0));
        }
        catch (TimeoutException)
        {
            output = "(output not available: the hook's pipes are still open)";
        }

        if (!timedOut && process.ExitCode == 0)
        {
            logger.LogInformation("Hook \"{When}\" ran: {Command}\n{Output}", when, shown, output);
            return true;
        }

        logger.LogWarning("Hook \"{When}\" {Result}, starting anyway: {Command}\n{Output}",
            when, timedOut ? $"timed out after {Timeout.TotalSeconds:0} s" : $"failed (exit {process.ExitCode})", shown, output);
        return false;
    }
}
