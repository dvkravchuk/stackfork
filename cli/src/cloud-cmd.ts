import path from 'node:path';
import { cliJs, fail, humanOnly, P, services, type Opts, type Result, type StackConfig } from './core.js';
import { isCloud, mode } from './cloud.js';
import { child, localSections, localSettings, toolNeeds } from './ext.js';
import { isOn, moduleNamed } from './modules.js';
import { isObj, readText, say, writeJson, type Json, type JsonObject } from './output.js';
import { isFile } from './proc.js';

// stackfork cloud script: the setup script of a cloud environment for this stack.
// stackfork cloud env [--reveal|--write]: the stack's secrets as the environment variables a cloud session reads.
export async function cloudCmd(o: Opts): Promise<Result> {
  const [verb] = o.pos;
  if (verb === 'script') return script();
  if (verb === 'env') return env(o);
  if (verb === undefined) {
    const m = mode();
    say(`mode ${m.mode} (from ${m.source})`);
    return { data: m };
  }
  return fail('usage: stackfork cloud [script | env [--reveal|--write]]', 'usage');
}

const version = (): string => (JSON.parse(readText(path.join(path.dirname(cliJs), '..', 'package.json'))) as { version?: string }).version ?? '0.0.0';

// Tools every cloud image already has (Ubuntu 24.04 with Node, Python, Redis, Postgres, docker): no install line.
const preinstalled = ['git', 'npm', 'node', 'python3', 'redis-server', 'psql', 'postgres', 'docker', 'curl', 'bash', 'sh'];

function script(): Result {
  const s = P();
  const needs = [...toolNeeds(s).keys()];
  const images = Object.values(services(s)).flatMap((v) => (isObj(v) && typeof v.image === 'string' ? [v.image] : []));
  const https = Object.values(services(s)).some((v) => isObj(v) && isObj(v.ports) && v.ports.https !== undefined);
  const others = needs.filter((t) => !['dotnet', 'aspire', 'yarn', ...preinstalled].includes(t));
  const apt = s.cloud.tools.filter((t) => !/\s/.test(t));
  const commands = s.cloud.tools.filter((t) => /\s/.test(t));
  const lines = [
    '#!/bin/bash',
    `# Setup script of a cloud environment for the stackfork stack ${s.title} (stackfork cloud script).`,
    '# It runs as root before each session starts; the environment caches what it installs.',
    "# Network: besides the defaults, allow builds.dotnet.microsoft.com (the .NET SDK) in the environment's allowed domains.",
    'set -euo pipefail',
    '',
    // /usr/share/dotnet is where an app's launcher looks for .NET when DOTNET_ROOT isn't set: the AppHost's does too.
    '# .NET SDK 11, which the Aspire AppHost needs, where an app looks for it without DOTNET_ROOT',
    "if ! dotnet --list-sdks 2>/dev/null | grep -q '^11\\.'; then",
    '  curl -fsSL https://raw.githubusercontent.com/dotnet/install-scripts/main/src/dotnet-install.sh -o /tmp/dotnet-install.sh',
    '  bash /tmp/dotnet-install.sh --channel 11.0 --install-dir /usr/share/dotnet',
    '  ln -sf /usr/share/dotnet/dotnet /usr/local/bin/dotnet',
    'fi',
    '',
    '# The Aspire CLI, from NuGet',
    'command -v aspire >/dev/null || { dotnet tool install --global Aspire.Cli && ln -sf "$HOME/.dotnet/tools/aspire" /usr/local/bin/aspire; }',
    '',
    '# stackfork',
    `command -v sfk >/dev/null || npm install -g stackfork@${version()}`,
    ...(needs.includes('yarn') ? ['', 'command -v yarn >/dev/null || npm install -g yarn'] : []),
    ...(isOn(moduleNamed('playwright'), s) === true ? ['', '# Playwright module', 'command -v playwright-cli >/dev/null || npm install -g @playwright/cli@latest'] : []),
    ...(others.length > 0 || apt.length > 0 ? [
      '',
      `# Tools the stack runs (services.jsonc, stack.jsonc tools${apt.length > 0 ? ', cloud.tools' : ''}); a name that is no apt package needs a line of its own`,
      'apt-get update -qq',
      ...others.map((t) => `command -v ${t} >/dev/null || apt-get install -y -qq ${t}`),
      ...(apt.length > 0 ? [`apt-get install -y -qq ${apt.join(' ')}`] : []),
    ] : []),
    ...(commands.length > 0 ? ['', '# cloud.tools commands', ...commands] : []),
    ...(images.length > 0 ? [
      '',
      '# Container images, pulled once with the environment (sfk up starts dockerd again in each session)',
      'if ! docker info >/dev/null 2>&1; then (dockerd >/var/log/dockerd.log 2>&1 &); for i in $(seq 30); do docker info >/dev/null 2>&1 && break; sleep 1; done; fi',
      ...images.map((i) => `docker pull ${i}`),
    ] : []),
    ...(https ? ['', '# A service on https: a dev certificate', 'dotnet dev-certs https --trust || dotnet dev-certs https'] : []),
    '',
  ];
  const text = lines.join('\n');
  say(text);
  return { data: { stack: s.name, script: text, tools: needs, images } };
}

// Each leaf of the local settings in a section a cloud session reads, as NAME=value (.NET's __ for :).
function leaves(node: Json | undefined, prefix: string, out: [string, string][]): void {
  if (isObj(node)) for (const [k, v] of Object.entries(node)) leaves(v, `${prefix}__${k}`, out);
  else if (Array.isArray(node)) node.forEach((v, i) => leaves(v, `${prefix}__${i}`, out));
  else if (node !== null && node !== undefined) out.push([prefix, String(node)]);
}

function env(o: Opts): Result {
  const s = P();
  if (o.has('--write')) return write(s);
  if (o.has('--reveal')) humanOnly('stackfork cloud env --reveal');
  const all = localSettings();
  const vars: [string, string][] = [];
  for (const section of localSections) {
    const node = child(all, section);
    if (node !== undefined) leaves(node, section, vars);
  }
  for (const [name, value] of vars) say(o.has('--reveal') ? `${name}=${value}` : `${name}=`);
  if (!o.has('--reveal') && vars.length > 0) say(`# names only: stackfork cloud env --reveal adds the values (dev values only: everyone using the environment sees them)`);
  return { data: { stack: s.name, variables: vars.map(([name, value]) => (o.has('--reveal') ? { name, value } : { name })) } };
}

// For an agent whose secrets exist only while its setup script runs (Codex): the environment's variables, written to
// secrets.jsonc for the session.
function write(s: StackConfig): Result {
  if (!isCloud()) fail('stackfork cloud env --write is for a cloud setup script (mode: cloud)', 'usage');
  if (isFile(s.secretsFile)) fail(`${s.secretsFile} exists; it is not overwritten`, 'exists');
  const all = localSettings();
  const out: JsonObject = {};
  for (const section of localSections) {
    const node = child(all, section);
    if (node !== undefined) out[section] = node;
  }
  writeJson(s.secretsFile, out);
  say(`wrote ${s.secretsFile}`);
  return { data: { stack: s.name, file: s.secretsFile } };
}
