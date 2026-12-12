import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cloudName, isCloud } from './cloud.js';
import { cliJs, hub, ports, type StackConfig } from './core.js';
import { readText } from './output.js';
import { isFile } from './proc.js';

// A stack without "appHost" in stack.jsonc is config files only: its Aspire AppHost is written here, into the snapshot
// of a workspace or a folder of its own for main. stackfork.json tells the library where main's stack files are.
const aspire = '17.0.1';

function hostingProject(): string | undefined {
  const local = path.resolve(path.dirname(cliJs), '..', '..', 'src', 'Stackfork.Hosting', 'Stackfork.Hosting.csproj');
  return isFile(local) ? local : undefined;
}

function cliVersion(): string {
  return (JSON.parse(readText(path.join(path.dirname(cliJs), '..', 'package.json'))) as { version?: string }).version ?? '0.0.0';
}

function csproj(s: StackConfig): string {
  const project = hostingProject();
  const id = crypto.createHash('md5').update(s.name).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  return `<Project Sdk="Microsoft.NET.Sdk">

  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net11.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
    <UserSecretsId>${id}</UserSecretsId>
  </PropertyGroup>

  <ItemGroup>
    <PackageReference Include="Aspire.Hosting.AppHost" Version="${aspire}" />
    ${project === undefined ? `<PackageReference Include="Stackfork.Hosting" Version="${cliVersion()}" />` : `<ProjectReference Include="${project}" />`}
  </ItemGroup>

</Project>
`;
}

const launch = {
  $schema: 'https://json.schemastore.org/launchsettings.json',
  profiles: {
    https: {
      commandName: 'Project', dotnetRunMessages: true, launchBrowser: true, applicationUrl: 'https://localhost:17196;http://localhost:15228',
      environmentVariables: {
        ASPNETCORE_ENVIRONMENT: 'Development', DOTNET_ENVIRONMENT: 'Development',
        ASPIRE_DASHBOARD_OTLP_ENDPOINT_URL: 'https://localhost:21011', ASPIRE_RESOURCE_SERVICE_ENDPOINT_URL: 'https://localhost:22056',
      },
    },
    http: {
      commandName: 'Project', dotnetRunMessages: true, launchBrowser: true, applicationUrl: 'http://localhost:15228',
      environmentVariables: {
        ASPNETCORE_ENVIRONMENT: 'Development', DOTNET_ENVIRONMENT: 'Development',
        ASPIRE_DASHBOARD_OTLP_ENDPOINT_URL: 'http://localhost:19199', ASPIRE_RESOURCE_SERVICE_ENDPOINT_URL: 'http://localhost:20079',
      },
    },
  },
};

// Rewritten only on a change, so dotnet keeps the build.
function write(file: string, content: string): void {
  if (isFile(file) && readText(file) === content) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const json = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;

// Without a nuget.config of the stack's own, restore would also use the machine's feeds, private ones included.
const nugetOrg = `<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <packageSources>
    <clear />
    <add key="nuget.org" value="https://api.nuget.org/v3/index.json" />
  </packageSources>
</configuration>
`;

// stackDir: main's stack folder; a snapshot is the AppHost's parent and needs none.
export function writeAppHost(dir: string, s: StackConfig, stackDir?: string): void {
  const own = path.join(s.stackDir, 'nuget.config');
  write(path.join(dir, 'nuget.config'), isFile(own) ? readText(own) : nugetOrg);
  write(path.join(dir, 'AppHost.csproj'), csproj(s));
  write(path.join(dir, 'AppHost.cs'), 'using Stackfork.Hosting;\n\nDistributedApplication.CreateBuilder(args).AddStack().Build().Run();\n');
  write(path.join(dir, 'aspire.config.json'), json({ appHost: { path: 'AppHost.csproj' } }));
  write(path.join(dir, 'Properties', 'launchSettings.json'), json(isCloud() ? cloudLaunch : launch));
  write(path.join(dir, 'appsettings.json'), json({
    Logging: { LogLevel: { Default: 'Information', 'Microsoft.AspNetCore': 'Warning', 'Aspire.Hosting.Dcp': 'Warning' } },
    ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE: `10000-${ports().start - 1}`,
  }));
  if (stackDir !== undefined) write(path.join(dir, 'stackfork.json'), json({ StackDir: stackDir }));
}

// In a cloud session the http profile comes first, so the AppHost needs no trusted dev certificate on Linux.
const cloudLaunch = {
  $schema: launch.$schema,
  profiles: {
    http: { ...launch.profiles.http, launchBrowser: false, environmentVariables: { ...launch.profiles.http.environmentVariables, ASPIRE_ALLOW_UNSECURED_TRANSPORT: 'true' } },
    https: { ...launch.profiles.https, launchBrowser: false },
  },
};

// A cloud session's stack is main under a name (Contract 4: the usual ports, Mode cloud), its file kept out of the clone;
// the AppHost finds it through STACKFORK_WORKSPACE, and lists the hooks whose up ran in hooks.done next to it.
export const cloudDir = (s: StackConfig): string => path.join(hub, 'cloud', s.name);

export function writeCloudWorkspace(s: StackConfig): string {
  const file = path.join(cloudDir(s), 'appsettings.Workspace.json');
  write(file, json({ Workspace: { Contract: 4, Name: cloudName(), ReposRoot: s.root, Ports: 'usual', Mode: 'cloud' } }));
  return file;
}

export function ensureMainAppHost(s: StackConfig): void {
  if (!s.appHostGenerated) return;
  writeAppHost(s.mainAppHost, s, s.stackDir);
}
