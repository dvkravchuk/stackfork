using System.Text.RegularExpressions;
using Microsoft.Extensions.Configuration;

namespace Stackfork.Hosting;

internal sealed record Scope(IDistributedApplicationBuilder Builder, Catalog Catalog, string? Self,
    IReadOnlyDictionary<string, Variable>? Vars = null);

// A target variable ({url}, {cs}, ...) is expanded in its own scope: the {self} of a "local" url is the dependency.
internal sealed record Variable(string Template, Scope Scope);

internal static partial class Templates
{
    // A string, an endpoint expression (the whole template) or a ReferenceExpression; null when it names a service this
    // checkout doesn't have. A missing value throws, so the resource fails to start with its name.
    internal static object? Expand(string template, Scope scope)
    {
        var text = new System.Text.StringBuilder();
        var expression = new ReferenceExpressionBuilder();
        object? single = null;
        var providers = 0;
        var end = 0;
        foreach (Match match in Token().Matches(template))
        {
            Literal(template[end..match.Index]);
            switch (Resolve(match.Groups[1].Value, scope))
            {
                case null:
                    return null;
                case string value:
                    Literal(value);
                    break;
                case var provider:
                    expression.AppendValueProvider(provider);
                    single = provider;
                    providers++;
                    break;
            }
            end = match.Index + match.Length;
        }
        Literal(template[end..]);

        return providers switch
        {
            0 => text.ToString(),
            1 when text.Length == 0 => single,
            _ => expression.Build(),
        };

        void Literal(string literal)
        {
            text.Append(literal);
            // AppendLiteral goes into a string.Format template as is.
            expression.AppendLiteral(literal.Replace("{", "{{").Replace("}", "}}"));
        }
    }

    private static object? Resolve(string token, Scope scope)
    {
        var builder = scope.Builder;
        var config = builder.Configuration;
        var workspace = builder.Stack().Workspace?.Name ?? "";
        switch (token)
        {
            case "stack.dir": return scope.Catalog.StackDir;
            case "workspace": return workspace;
            case "-workspace": return workspace.Length == 0 ? "" : $"-{workspace}";
            case "-ws": return Workspace.WsSuffix(workspace);
        }

        switch (token.Split(':'))
        {
            case ["secret", var name]:
                return config[$"Secrets:{name}"]
                    ?? throw new InvalidOperationException($"{{secret:{name}}}: Secrets:{name} isn't in secrets.jsonc.");
            case ["cfg", ..]:
                return ConfigValue(token["cfg:".Length..], config);
            case ["cs", var name]:
                return config[$"ConnectionStrings:{name}"]
                    ?? throw new InvalidOperationException($"{{cs:{name}}}: ConnectionStrings:{name} isn't in secrets.jsonc.");
            case ["cs", var name, var part]:
                return UserInfo(name, part, config);
        }

        var parts = token.Split('.');
        if (parts.Length == 1)
        {
            var variable = scope.Vars?.GetValueOrDefault(token)
                ?? throw new InvalidOperationException($"{{{token}}}: no such variable here.");
            return Expand(variable.Template, variable.Scope);
        }

        var target = parts[0] == "self" ? scope.Self! : parts[0];
        if (builder.Resources.FirstOrDefault(r => r.Name == target) is not IResourceWithEndpoints resource) return null;
        var self = scope with { Self = target, Vars = null };
        var service = scope.Catalog.Services.GetValueOrDefault(target);
        return parts switch
        {
            [_, "url"] => Expand(service?.Url ?? DefaultUrl(resource), self),
            [_, "apiKey"] => Expand(service?.ApiKey ?? "", self),
            [_, var endpoint, var property] when service?.PortPools.GetValueOrDefault(endpoint) is { } pool =>
                PortClaims.Value(builder, resource, endpoint, pool, Enum.Parse<EndpointProperty>(property, ignoreCase: true)),
            [_, var endpoint, var property] => resource.Annotations.OfType<EndpointAnnotation>().Any(e => e.Name == endpoint)
                ? resource.GetEndpoint(endpoint).Property(Enum.Parse<EndpointProperty>(property, ignoreCase: true))
                : throw new InvalidOperationException($"{{{token}}}: {target} has no \"{endpoint}\" endpoint."),
            _ => throw new InvalidOperationException($"unknown token {{{token}}}."),
        };
    }

    private static string DefaultUrl(IResourceWithEndpoints resource) =>
        resource.Annotations.OfType<EndpointAnnotation>().Any(e => e.Name == "https") ? "{self.https.url}" : "{self.http.url}";

    internal static string? Error(string token, IReadOnlyCollection<string> services, IReadOnlyCollection<string>? vars)
    {
        if (token is "stack.dir" or "workspace" or "-workspace" or "-ws") return null;
        switch (token.Split(':'))
        {
            case ["secret", { Length: > 0 }]:
            case ["cs", { Length: > 0 }]:
            case ["cs", { Length: > 0 }, "user" or "password"]:
                return null;
            case ["cfg", ..] when token.Length > "cfg:".Length:
                return token.StartsWith("cfg:Secrets:", StringComparison.OrdinalIgnoreCase)
                    ? $"{{{token}}}: a secret goes through {{secret:}}, not {{cfg:}}."
                    : null;
        }

        var parts = token.Split('.');
        if (parts.Length == 1)
        {
            return vars?.Contains(token) == true ? null
                : vars is null ? $"unknown token {{{token}}}."
                : $"unknown variable {{{token}}}: this target has {string.Join(", ", vars.Select(v => $"{{{v}}}"))}.";
        }
        if (parts[0] != "self" && !services.Contains(parts[0])) return $"{{{token}}}: no service \"{parts[0]}\".";
        return parts switch
        {
            [_, "url" or "apiKey"] => null,
            [_, { Length: > 0 }, var property] when Enum.TryParse<EndpointProperty>(property, ignoreCase: true, out _) => null,
            _ => $"unknown token {{{token}}}: use {{<service>.url|apiKey}} or {{<service>.<endpoint>.<port|targetPort|host|url>}}.",
        };
    }

    // The value isn't expanded again.
    private static string ConfigValue(string path, IConfiguration config)
    {
        if (path.StartsWith("Secrets:", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException($"{{cfg:{path}}}: a secret goes through {{secret:}}, not {{cfg:}}.");
        var found = config[path];
        if (string.IsNullOrEmpty(found)) throw new InvalidOperationException($"{{cfg:{path}}}: {path} isn't set in secrets.jsonc or personal.jsonc.");
        if (found.Contains('{')) throw new InvalidOperationException($"{{cfg:{path}}}: the value can't contain \"{{\".");
        return found;
    }

    // RabbitMQ's amqp:// carries the user and password.
    private static string UserInfo(string name, string part, IConfiguration config)
    {
        if (!Uri.TryCreate(config[$"ConnectionStrings:{name}"], UriKind.Absolute, out var uri) || uri.UserInfo.Length == 0)
            throw new InvalidOperationException($"{{cs:{name}:{part}}}: ConnectionStrings:{name} isn't a URI with a user and password.");
        var userInfo = uri.UserInfo.Split(':', 2);
        return Uri.UnescapeDataString(part == "user" ? userInfo[0] : userInfo.ElementAtOrDefault(1) ?? "");
    }

    // Hook commands: {cfg:} only, so no secret lands on a command line.
    internal static string ExpandConfig(string value, IConfiguration config) =>
        ConfigToken().Replace(value, match => ConfigValue(match.Groups[1].Value, config));

    [GeneratedRegex(@"\{([^{}]+)\}")]
    internal static partial Regex Token();

    [GeneratedRegex(@"\{cfg:([^{}]+)\}")]
    private static partial Regex ConfigToken();
}
