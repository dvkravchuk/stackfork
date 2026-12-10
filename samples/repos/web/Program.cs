var app = WebApplication.CreateBuilder(args).Build();

app.UseDefaultFiles();
app.UseStaticFiles();
app.MapGet("/config.json", () => new { apiUrl = Environment.GetEnvironmentVariable("API_URL") });

app.Run();
