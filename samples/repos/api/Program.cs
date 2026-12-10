using System.Net.Sockets;
using System.Text;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.WithOrigins(builder.Configuration["Cors:Origin"] ?? "").AllowAnyHeader()));
builder.Services.AddHttpClient();
var app = builder.Build();
app.UseCors();

app.MapGet("/health", () => "ok");

app.MapGet("/", async (IConfiguration config, IHttpClientFactory http) =>
{
    var hits = await IncrAsync(config["Redis:ConnectionString"]!, "hits");

    var url = config["Quotes:Url"];
    if (string.IsNullOrEmpty(url)) return Results.Json(new { hits, quotes = "off" });

    var request = new HttpRequestMessage(HttpMethod.Get, url);
    request.Headers.Add("X-Api-Key", config["Quotes:ApiKey"] ?? "");
    try
    {
        using var response = await http.CreateClient().SendAsync(request);
        var body = await response.Content.ReadAsStringAsync();
        return Results.Json(new { hits, quotes = new { url, status = (int)response.StatusCode, body = body[..Math.Min(body.Length, 200)] } });
    }
    catch (HttpRequestException e)
    {
        return Results.Json(new { hits, quotes = new { url, error = e.Message } });
    }
});

app.Run();

// One RESP command over a plain socket, so the sample needs no Redis client package.
static async Task<long> IncrAsync(string hostPort, string key)
{
    var (host, port) = (hostPort.Split(':')[0], int.Parse(hostPort.Split(':')[1]));
    using var client = new TcpClient();
    await client.ConnectAsync(host, port);
    var stream = client.GetStream();
    await stream.WriteAsync(Encoding.ASCII.GetBytes($"INCR {key}\r\n"));
    var reply = new byte[64];
    var read = await stream.ReadAsync(reply);
    return long.Parse(Encoding.ASCII.GetString(reply, 0, read).TrimStart(':').Trim());
}
