var app = WebApplication.CreateBuilder(args).Build();

// Each stack reads its own folder: the stack's hook creates it before the first start.
var ns = Environment.GetEnvironmentVariable("QUOTES_NAMESPACE") is { Length: > 0 } name ? name : "main";
var file = Path.Combine(Path.GetTempPath(), "sample-stack", ns, "quote.txt");

app.MapGet("/health", () => "ok");
app.MapGet("/quote", () => File.Exists(file)
    ? Results.Text($"[{ns}] {File.ReadAllText(file).Trim()}")
    : Results.NotFound($"{file} doesn't exist: the hook hasn't run."));

app.Run();
