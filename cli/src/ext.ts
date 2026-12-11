import { spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { ensureMainAppHost, writeCloudWorkspace } from './apphost.js';
import { isCloud, mode } from './cloud.js';
import { cliJs, nodeExe, defaultStack, entryStack, hub, loadedStacks, loadStack, P, Fail, fail, pickStack, portClaims, ports, readRegistry, repoPathKeys, runDir, services, stackDef, usesContainers, stackNamed, stackOfWs, stacks, useStack, win, wss, type Opts, type Result, type StackConfig } from './core.js';
import { emit, isObj, objs, opt, out, parseJsonc, readText, say, strArr, strings, text, writeJson, type Json, type JsonObject } from './output.js';
import type { Module } from './modules.js';
import { firstLine, isDir, isFile, onPath, samePath, tryRun, which } from './proc.js';
import { targetsFile } from './targets.js';

// url and health keep {secret:} unfilled for display; filled is for the health check only.
type Ext = {
  name: string; kind: string; host: string; port: number; secret: string; url?: string; health?: string;
  filled?: { url: string; health?: string }; missing: string[];
};

type Check = [ok: boolean, detail: string];

// machine: the tools and aspire doctor; stack: each stack's files, ports, hooks and modules; net: the VPN and every external system.
const parts = ['machine', 'stack', 'net'] as const;
type Part = (typeof parts)[number];

function partsOf(o: Opts): Set<Part> {
  const v = o.one('--only');
  if (v === undefined) return new Set(parts);
  const want = v.split(',').map((p) => p.trim());
  if (!want.every((p): p is Part => (parts as readonly string[]).includes(p))) {
    throw new Fail('--only takes machine, stack or net, or several joined by commas', 'usage');
  }
  return new Set(want);
}

export async function doctor(o: Opts): Promise<Result> {
  const ext = o.one('--ext');
  if (ext !== undefined && (o.has('--follow') || o.has('--cached') || o.has('--cached-only') || (o.one('--only') ?? 'net') !== 'net')) {
    throw new Fail('usage: stackfork doctor --ext <name> [--stack <s>] (one external system, now)', 'usage');
  }
  if (o.has('--follow')) return doctorFollow();
  const want = ext !== undefined ? new Set<Part>(['net']) : partsOf(o);
  const only = o.one('--stack');
  const names = ext !== undefined ? [P().name] : only !== undefined ? [stackNamed(only)] : stacks().size > 0 ? loadedStacks().map((s) => s.name) : [defaultStack()];
  if (o.has('--cached') || o.has('--cached-only')) {
    const r = await cachedDoctor(want, only !== undefined, names);
    if (r !== undefined) return r;
    if (o.has('--cached-only')) return { data: { checks: [], cached: false } };
  }
  const checks: JsonObject[] = [];
  let stack: string | null = null;
  const lines = (part: Part): Line => (status, what, name = what, detail = what, quiet = false, more = {}) => {
    const shown = `${status.padEnd(4)}  ${what}`;
    if (!quiet) say(shown);
    checks.push({ name, status: status.toLowerCase(), detail, stack, part, ...(quiet ? {} : { line: shown }), ...more });
  };

  const aspireRows = want.has('machine') ? aspireDoctor(names.some((n) => usesContainers(stackDef(n)))) : [];
  if (want.has('stack')) for (const n of stacks().keys()) if (only === undefined && !names.includes(n)) lines('stack')('FAIL', `stack ${n} does not load (the warning above)`, 'stack');
  for (const c of want.has('machine') ? toolChecks(...names.map(stackDef)) : []) {
    const [ok, what, tool, more] = await c;
    lines('machine')(ok ? 'ok' : 'FAIL', what, tool, what, false, more);
  }
  if (want.has('machine') && win) {
    const bad = await excludedPortRanges();
    lines('machine')(bad.length === 0 ? 'ok' : 'FAIL', bad.length === 0
      ? 'port windows clear of Windows excluded port ranges'
      : `port windows overlap Windows excluded port ranges ${bad.join(', ')}`, 'excluded-ports');
  }
  for (const row of await aspireRows) lines('machine')(...row);
  for (const name of names) {
    useStack(name);
    stack = name;
    if (names.length > 1) say(`== ${name} (${P().stackDir})`);
    await stackChecks(want.has('stack') ? lines('stack') : undefined, want.has('net') ? lines('net') : undefined, ext);
  }
  return { data: { checks }, exit: checks.some((c) => c.status === 'fail') ? 1 : 0 };
}

type Row = [status: string, what: string, name: string, detail: string];

// aspire doctor's checks of the machine, as aspire-<check> rows. Left out: what the tools rows cover (OS, .NET SDK), the
// editor extension, and the container runtime unless a stack has a container; a newer Aspire is news, not a problem:
// moving up can break a stack. Containers are opt-in, so a runtime that doesn't answer is a warning.
async function aspireDoctor(containers: boolean): Promise<Row[]> {
  const r = await tryRun('aspire', ['doctor', '--format', 'Json', '--non-interactive', '--nologo'], { timeoutMs: 60_000 });
  let j: Json | undefined;
  try {
    j = JSON.parse(r.out) as Json;
  } catch {}
  if (!isObj(j) || !Array.isArray(j.checks)) {
    const why = r.code === 0 ? 'its output is not JSON' : firstLine(r.err || r.out) || `exit ${r.code}`;
    return [['skip', `aspire doctor (${why})`, 'aspire-doctor', why]];
  }
  const rows = objs(j.checks).flatMap((c): Row[] => {
    const name = text(c.name);
    const container = text(c.category) === 'container';
    if (['operating-system', 'dotnet-sdk'].includes(name) || text(c.category) === 'devtools' || (container && !containers)) return [];
    const status = c.status === 'pass' || name === 'cli-version' ? 'ok' : c.status === 'fail' && !container ? 'FAIL' : 'warn';
    const v = isObj(c.metadata) ? c.metadata : {};
    const detail = name === 'cli-version' && typeof v.currentVersion === 'string' && typeof v.latestVersion === 'string'
      ? `Aspire CLI ${v.currentVersion} (latest ${v.latestVersion})`
      : `${text(c.message)}${status !== 'ok' && typeof c.fix === 'string' ? ` (${c.fix})` : ''}`;
    return [[status, `aspire ${name}: ${detail}`, `aspire-${name}`, detail]];
  });
  const found = objs(j.installations);
  if (found.length > 1) {
    const active = found.find((i) => i.pathStatus === 'active');
    const detail = `${found.length} aspire CLIs installed; PATH runs ${text(active?.path) || 'none of them'}`;
    rows.push(['warn', `aspire installations: ${detail}`, 'aspire-installations', detail]);
  }
  return rows;
}

// doctor's answer from doctor.json, as doctor would give it now: the same rows, lines and exit, plus when its oldest
// part ran. undefined: no watcher, or it has not run every part asked for yet.
async function cachedDoctor(want: Set<Part>, oneStack: boolean, names: string[]): Promise<Result | undefined> {
  const file = (await import('./live.js')).watched(doctorFile, doctorLock);
  if (file === undefined || file.error !== undefined || !Array.isArray(file.checks)) return undefined;
  const ran = { machine: file.machineAt, stack: file.stackAt, net: file.at };
  if ([...want].some((p) => typeof ran[p] !== 'number')) return undefined;
  const all = objs(file.checks).filter((c) => want.has(c.part as Part));
  const needs = toolNeeds(...names.map(stackDef));
  const tools = [...needs.keys()];
  // As doctor --stack would: only that stack's tools, in its order; then the Windows ports and aspire doctor's rows.
  const order = (c: JsonObject): number => (c.name === 'stack' ? -1 : tools.includes(text(c.name)) ? tools.indexOf(text(c.name)) : tools.length);
  const isTool = (c: JsonObject): boolean => c.part === 'machine' && c.name !== 'excluded-ports' && !text(c.name).startsWith('aspire-');
  const checks = all.filter((c) => c.stack === null && (c.name === 'stack' ? !oneStack : !isTool(c) || tools.includes(text(c.name))))
    .sort((a, b) => order(a) - order(b))
    .map((c): JsonObject => (c.kind === 'tool' ? { ...c, neededBy: needs.get(text(c.name)) ?? [] } : c));
  const show = (c: JsonObject): void => {
    if (typeof c.line === 'string') say(c.line);
  };
  checks.forEach(show);
  for (const name of names) {
    useStack(name);
    if (names.length > 1) say(`== ${name} (${P().stackDir})`);
    const mine = all.filter((c) => c.stack === name);
    mine.forEach(show);
    checks.push(...mine);
    const theirs = mine.filter((c) => c.part === 'net');
    if (theirs.some((c) => c.name === 'vpn' && c.status === 'fail') && theirs.some((c) => c.status === 'fail' && c.name !== 'vpn' && c.name !== 'local-settings')) say(vpnHint);
  }
  const at = Math.min(...[...want].map((p) => Number(ran[p])));
  return { data: { checks, cached: true, at }, exit: checks.some((c) => c.status === 'fail') ? 1 : 0 };
}

const vpnHint = 'hint: the VPN is down; turn the VPN on and run stackfork doctor again';
const doctorFile = path.join(hub, 'doctor.json');
const doctorLock = path.join(hub, 'doctor.lock');
// How often each part is probed again: the systems sooner while one fails.
const every = { machine: 60 * 60_000, stack: 15 * 60_000, net: 2 * 60_000, failing: 30_000 };

// One per machine (doctor.lock). doctor.json is rewritten after each probe and every 10 s, so a file older than 30 s
// has no watcher. Each probe is a `doctor --only` child: it reads the stack files anew.
async function doctorFollow(): Promise<Result> {
  const { hold, keep, owns } = await import('./live.js');
  fs.mkdirSync(hub, { recursive: true });
  const other = hold(doctorLock);
  if (other !== undefined) {
    say(`already running (pid ${other}): ${doctorFile}`);
    return { data: { follow: 'running', pid: other, doctor: doctorFile } };
  }
  keep(doctorLock);
  const now = Date.now;
  const checks: Record<Part, Json[]> = { machine: [], stack: [], net: [] };
  const at: Record<Part, number> = { machine: 0, stack: 0, net: 0 };
  const due: Record<Part, number> = { machine: 0, stack: 0, net: 0 };
  const errors: Partial<Record<Part, string>> = {};
  let last = '';
  let changedAt = 0;

  const write = (): void => {
    if (!owns(doctorLock)) process.exit(0);
    const view = JSON.stringify([checks, errors]);
    if (view !== last) [last, changedAt] = [view, now()];
    const beatAt = now();
    const error = parts.flatMap((p) => errors[p] ?? []).join('; ');
    writeJson(doctorFile, {
      schema: 1, pid: process.pid, beatAt, changedAt, at: at.net || null, machineAt: at.machine || null, stackAt: at.stack || null,
      checks: parts.flatMap((p) => checks[p]), ...(error !== '' ? { error } : {}),
    });
    fs.utimesSync(doctorLock, beatAt / 1000, beatAt / 1000);
  };
  const probe = async (part: Part): Promise<void> => {
    due[part] = Infinity;
    const r = await tryRun(nodeExe(), [cliJs, 'doctor', '--json', '--only', part], { timeoutMs: 180_000 });
    let result: Json | undefined;
    try {
      result = JSON.parse(r.out.trim().split('\n').at(-1) ?? '') as Json;
    } catch {}
    const list = isObj(result) && isObj(result.data) && Array.isArray(result.data.checks) ? result.data.checks : undefined;
    if (list !== undefined) [checks[part], errors[part]] = [list, undefined];
    else errors[part] = (isObj(result) ? opt(result.message) : undefined) ?? firstLine(r.err || `doctor --only ${part} exited ${r.code}`);
    at[part] = now();
    const failing = part === 'net' && checks.net.some((c) => isObj(c) && c.status === 'fail');
    soon(part, failing ? every.failing : every[part]);
  };
  const soon = (part: Part, ms: number): void => {
    due[part] = Math.min(due[part], now() + ms);
  };

  let busy = false;
  const tick = async (): Promise<void> => {
    const part = parts.find((p) => due[p] <= now());
    if (busy || part === undefined) return;
    busy = true;
    try {
      await probe(part);
      write();
    } finally {
      busy = false;
    }
  };

  write();
  emit('doctor', { path: doctorFile, pid: process.pid });
  say(`doctor: ${doctorFile} (pid ${process.pid})`);
  setInterval(() => void tick(), 1_000);
  setInterval(write, 10_000);

  // A VPN going up or down adds or drops an interface; its routes and DNS settle a moment later.
  const network = (): string => JSON.stringify(Object.entries(os.networkInterfaces())
    .flatMap(([name, list]) => (list ?? []).filter((a) => !a.internal).map((a) => `${name} ${a.address}`)).sort());
  let seen = network();
  setInterval(() => {
    const n = network();
    if (n === seen) return;
    seen = n;
    soon('net', 3_000);
  }, 5_000);
  // ponytail: a stack registered after the start is probed but not watched until the watcher restarts.
  for (const dir of stacks().values()) {
    try {
      fs.watch(dir, (_, name) => {
        if (name && !/\.jsonc?$/i.test(name)) return;
        soon('stack', 1_000);
        soon('net', 1_000);
      }).on('error', () => {});
    } catch {}
  }
  fs.watch(hub, (_, name) => {
    if (name === 'config.json' || name === 'registry.json') soon('stack', 1_000);
  }).on('error', () => {});
  return new Promise<never>(() => {});
}

type Line = (status: string, what: string, name?: string, detail?: string, quiet?: boolean, more?: JsonObject) => void;

type Need = { kind: 'stack' | 'apphost' | 'tools'; stack: string } | { kind: 'service'; name: string; stack: string };

export function toolChecks(...all: StackConfig[]): Promise<[ok: boolean, detail: string, tool: string, more: JsonObject]>[] {
  return [...toolNeeds(...all)].map(async ([tool, neededBy]): Promise<[boolean, string, string, JsonObject]> => {
    const r = await tryRun(tool, ['--version'], { timeoutMs: 30_000 });
    const v = firstLine(r.out);
    const more = { kind: 'tool', path: onPath(tool), version: r.code === 0 ? (/\d+\.\d+(?:\.\d+)*(?:-[0-9A-Za-z.-]+)?/.exec(v)?.[0] ?? null) : null, neededBy };
    if (r.code !== 0) return [false, `${tool} (missing, or '${tool} --version' fails)`, tool, more];
    return [true, v.startsWith(tool) ? v : `${tool} ${v}`, tool, more];
  });
}

export function toolNeeds(...all: StackConfig[]): Map<string, Need[]> {
  const needs = new Map<string, Need[]>();
  const add = (tool: string, need: Need): void => void needs.set(tool, [...(needs.get(tool) ?? []), need]);
  for (const s of all) {
    const stack = s.name;
    const csproj = s.appHostGenerated || (isDir(s.mainAppHost) && fs.readdirSync(s.mainAppHost).some((f) => f.endsWith('.csproj')));
    add('git', { kind: 'stack', stack });
    if (csproj) add('dotnet', { kind: 'apphost', stack });
    add('aspire', { kind: 'stack', stack });
    for (const [name, v] of Object.entries(services(s))) {
      const tool = !isObj(v) ? undefined
        : typeof v.project === 'string' ? 'dotnet'
        : typeof v.yarn === 'string' ? 'yarn'
        : typeof v.npm === 'string' ? 'npm'
        : typeof v.python === 'string' ? (win ? 'python' : 'python3')
        : typeof v.command === 'string' && !/[\\/]/.test(v.command) ? v.command : undefined;
      if (tool !== undefined) add(tool, { kind: 'service', name, stack });
    }
    for (const t of s.tools) add(t, { kind: 'tools', stack });
  }
  return needs;
}

// Each part's rows go to its line; an undefined one is not checked.
// ext: only that external system's row, no VPN and no host rows.
async function stackChecks(stackLine: Line | undefined, netLine: Line | undefined, ext?: string): Promise<void> {
  const net = netLine !== undefined;
  const check = stackLine !== undefined ? stackCheck(P().name, undefined) : undefined;
  const cloud = isCloud();
  const vpnName = ext === undefined ? P().vpn : undefined;
  const vpn = net && vpnName !== undefined && !cloud ? vpnUp(vpnName) : undefined;

  let externals: Ext[] = [];
  let hosts: [string, number][] = [];
  let settingsProblem: string | undefined;
  const file = P().secretsFile;
  try {
    if (net && !isFile(file) && !cloud) settingsProblem = `${file} not found`;
    else if (net) {
      externals = ext === undefined ? extList() : [findExt(extList(), ext)];
      const covered = new Set(externals.map((x) => `${x.host.toLowerCase()}\n${x.port}`));
      hosts = ext !== undefined ? [] : internalHosts().filter(([h, p]) => !covered.has(`${h}\n${p}`));
    }
  } catch (e) {
    const bad = [file, P().personalFile].find((f) => e instanceof Fail && e.message.startsWith(`${f} is not valid JSON`));
    if (bad === undefined) throw e;
    settingsProblem = `${bad} is not valid JSON`;
  }
  const { onModules } = await import('./modules.js');
  const on = onModules(P());
  // Targets off: no login and no host check runs; each external system shows as off.
  const targets = on.some((m) => m.name === 'targets');
  const extChecks = targets ? externals.map(checkExt) : [];
  const hostChecks = targets ? hosts.map(async ([h, p]): Promise<[boolean, string]> => [await tcp(h, p), `${h}:${p}`]) : [];

  if (stackLine !== undefined && check !== undefined) await setupChecks(stackLine, check, on);
  if (netLine === undefined) return;
  const line = netLine;
  const up = await vpn;
  if (cloud && vpnName !== undefined) line('skip', `VPN ${vpnName} (a cloud session has none; what is behind it is out of reach)`, 'vpn');
  else if (vpn !== undefined && up === undefined) line('skip', `VPN ${vpnName} (no VPN check on this OS)`, 'vpn');
  else if (vpn !== undefined) line(up ? 'ok' : 'FAIL', `VPN ${vpnName} ${up ? 'connected' : 'not connected'}`, 'vpn');

  if (settingsProblem !== undefined) line('FAIL', settingsProblem, 'local-settings');
  let hostFailed = false;
  if (!targets) for (const { name } of externals) line('off', `${name.padEnd(30)} targets are off`, name, 'targets are off');
  for (const [i, c] of extChecks.entries()) {
    const name = externals[i]!.name;
    const [status, detail] = await c;
    line(status, `${name.padEnd(30)} ${detail}`, name, detail);
    hostFailed ||= status === 'FAIL';
  }
  for (const c of hostChecks) {
    const [ok, what] = await c;
    line(ok ? 'ok' : 'FAIL', what, what, ok ? 'reachable' : 'unreachable');
    hostFailed ||= !ok;
  }
  if (hostFailed && up === false) say(vpnHint);
  if (hostFailed && cloud) say(cloudNetHint);
}

// A cloud session reaches only the hosts its environment's network allows, over an HTTP(S) proxy: raw TCP is refused.
const cloudNetHint = "hint: a cloud session's network reaches only allowed hosts, over HTTPS; add the host to the environment's allowed domains, "
  + 'run that dependency locally (cloud.targets in stack.jsonc, or stackfork targets), or use a self-hosted environment';

async function setupChecks(line: Line, check: Promise<CheckResult>, on: Module[]): Promise<void> {
  // A cloud session runs main alone on its usual ports, with no workspace hooks: its rows are its mode and its clones.
  const cloud = isCloud();
  if (cloud) {
    const { cloudName } = await import('./cloud.js');
    line('ok', `mode cloud (from ${mode().source}): main on the usual ports, named ${cloudName()}`, 'mode');
    const { missingRepos } = await import('./workspaces.js');
    const missing = missingRepos();
    line(missing.length === 0 ? 'ok' : 'FAIL', missing.length === 0 ? `every repo cloned under ${P().root}` : `not cloned in this session: ${missing.join(', ')}`, 'repos');
  } else {
    const main = mainPorts();
    if (main === undefined) line('skip', 'main ports (no ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE in the AppHost settings)', 'main-ports');
    else line(main[0] ? 'ok' : 'FAIL', main[1], 'main-ports');
    for (const [status, what] of await portPoolChecks()) line(status, what, 'port-pool');
  }

  ensureMainAppHost(P());
  const ref = hostingRef(P().mainAppHost);
  const version = ref && hostingVersion(ref);
  const cli = cliVersion();
  if (ref === undefined) line('skip', 'Stackfork.Hosting (no reference in the AppHost\'s csproj or aspire.config.json)', 'hosting');
  else if (version === undefined) line('FAIL', `Stackfork.Hosting: ${'project' in ref ? ref.project : ''} not found`, 'hosting');
  else if (majorMinor(version) === majorMinor(cli)) line('ok', `Stackfork.Hosting ${version} (stackfork ${cli})`, 'hosting');
  else line('warn', `Stackfork.Hosting ${version}, stackfork ${cli}: a different major.minor can read stack.jsonc differently; update the older one`, 'hosting');
  const c = await check;
  for (const e of c.errors) line('FAIL', `check: ${e}`, 'check', e);
  if (c.errors.length === 0) line('ok', `check: no errors${c.warnings.length > 0 ? ` (${c.warnings.length} warning${c.warnings.length > 1 ? 's' : ''}: stackfork check)` : ''}`, 'check', 'no errors');
  // Each warning reaches --json only: the terminal keeps the count and points at sfk check.
  for (const w of c.warnings) line('warn', `check: ${w}`, 'check', w, true);

  if (!cloud) hooksCheck(line);
  for (const m of on) {
    for (const c of await m.checks(P())) line(c.status === 'ok' ? 'ok' : c.status === 'warn' ? 'warn' : 'FAIL', `${m.title}: ${c.detail}`, `${m.name}:${c.name}`, c.detail);
  }
}

// Every hook in the stack's workspaces runs an existing node and this cli.js.
function hooksCheck(line: Line): void {
  const bad: string[] = [];
  let count = 0;
  for (const [id, e] of Object.entries(wss(readRegistry()))) {
    if (entryStack(e) !== P().name) continue;
    const root = (isObj(e) ? opt(e.root) : undefined) ?? path.join(P().workspaces, id);
    for (const name of ['settings.json', 'settings.local.json']) {
      const file = path.join(root, '.claude', name);
      if (!isFile(file)) continue;
      let j: Json;
      try {
        j = parseJsonc(readText(file), file);
      } catch {
        bad.push(`${file} is not valid JSON`);
        continue;
      }
      for (const h of Object.values(isObj(j) && isObj(j.hooks) ? j.hooks : {}).flatMap(objs).flatMap((m) => objs(m.hooks))) {
        count++;
        const cmd = opt(h.command);
        const js = strArr(h.args).find((a) => path.basename(a) === 'cli.js');
        if (cmd !== undefined && path.isAbsolute(cmd) && !isFile(cmd)) bad.push(`${id}: ${cmd} is gone`);
        else if (js !== undefined && !(isFile(js) && samePath(js, cliJs))) bad.push(`${id}: ${js} is not this stackfork`);
      }
    }
  }
  if (bad.length > 0) line('FAIL', `hooks: ${bad.join('; ')} (stackfork heal)`, 'hooks', `${bad.join('; ')} (stackfork heal)`);
  else line('ok', `hooks: ${count} in the workspaces run this stackfork`, 'hooks');
}

type CheckResult = { errors: string[]; warnings: string[]; explain?: string[] };

export async function checkCmd(o: Opts): Promise<Result> {
  const id = o.pos[0] === 'main' ? undefined : o.pos[0];
  const explain = o.one('--explain');
  const r = await stackCheck(id === undefined ? pickStack() : stackOfWs(id), id, explain);
  for (const l of r.explain ?? []) say(l);
  for (const e of r.errors) say(`error    ${e}`);
  for (const w of r.warnings) say(`warning  ${w}`);
  if (r.errors.length === 0) say(`${id ?? 'main'}: no errors`);
  return { data: { errors: r.errors, warnings: r.warnings, ...(explain === undefined ? {} : { explain: r.explain ?? [] }) }, exit: r.errors.length > 0 ? 1 : 0 };
}

// at: a copy of the stack folder to check instead (config write checks the new text there before it goes live).
export async function stackCheck(name: string, id: string | undefined, explain?: string, at?: string): Promise<CheckResult> {
  const main = stacks().get(name) ?? fail(`no stack '${name}' (stackfork stacks lists them)`, 'no-stack');
  const dir = at ?? (id === undefined ? main : path.join(runDir, id));
  if (!isDir(dir)) throw new Fail(`no snapshot of ${id} in ${runDir} (stackfork up ${id} makes it)`, 'not-found');
  const errors: string[] = [];
  const warnings: string[] = [];
  const attempt = <T>(fn: () => T): T | undefined => {
    try {
      return fn();
    } catch (e) {
      if (!(e instanceof Fail)) throw e;
      errors.push(e.message);
      return undefined;
    }
  };
  const file = path.join(dir, 'stack.jsonc');
  const s = attempt(() => loadStack(name, dir));
  let j: Json | undefined;
  try {
    j = parseJsonc(readText(file), file);
  } catch {}
  if (s !== undefined && isObj(j) && Array.isArray(j.hooks)) {
    const seen = new Map<string, number>();
    j.hooks.forEach((h, i) => {
      const when = isObj(h) ? opt(h.when) : undefined;
      if (when === undefined) return;
      if (seen.has(when)) errors.push(`${file}: "hooks[${i}].when" is "${when}", as is hooks[${seen.get(when)}]`);
      else seen.set(when, i);
    });
  }
  if (s !== undefined) {
    const folders = s.repos.map((r) => r.folder);
    for (const [svc, v] of Object.entries(attempt(() => services(s)) ?? {})) {
      for (const key of repoPathKeys) {
        const p = isObj(v) ? opt(v[key]) : undefined;
        const first = p?.split(/[\\/]/)[0];
        if (first !== undefined && !folders.includes(first)) {
          errors.push(`${path.join(dir, 'services.jsonc')}: services.${svc}.${key} starts with "${first}", which is no repos[].folder in stack.jsonc`);
        }
      }
    }
    attempt(() => externals(dir));
  }

  const mainConfig = dir === main ? s : attempt(() => loadStack(name, main));
  if (mainConfig !== undefined) ensureMainAppHost(mainConfig);
  const appHostRel = s?.appHostRel ?? (isObj(j) ? opt(j.appHost) : undefined);
  const mainHost = mainConfig?.mainAppHost ?? (appHostRel === undefined ? undefined : path.join(main, appHostRel));
  const ref = mainHost === undefined ? undefined : hostingRef(mainHost);
  if (appHostRel === undefined || ref === undefined) {
    const why = `no Stackfork.Hosting reference in ${mainHost ?? 'the AppHost'} (csproj or aspire.config.json)`;
    if (explain !== undefined) errors.push(`--explain needs the stack's Stackfork.Hosting: ${why}`);
    else warnings.push(`the library's sections, services.jsonc and externals.jsonc are not checked: ${why}`);
    return { errors, warnings };
  }
  const targets = mainConfig === undefined ? undefined : targetsFile(id ?? 'main', mainConfig);
  const lib = await libraryCheck(name, dir === main ? mainHost! : path.join(dir, appHostRel), nugetConfig(s?.appHostGenerated ? main : mainHost!), ref, explain, targets);
  return { errors: [...errors, ...lib.errors], warnings: [...warnings, ...lib.warnings], explain: lib.explain };
}

type HostingRef = { project: string } | { version: string };

export function hostingRef(appHost: string): HostingRef | undefined {
  if (!isDir(appHost)) return undefined;
  for (const f of fs.readdirSync(appHost).filter((n) => n.endsWith('.csproj'))) {
    const x = readText(path.join(appHost, f));
    const pkg = /<PackageReference\b[^>]*\bInclude="Stackfork\.Hosting"[^>]*>/i.exec(x)?.[0];
    const version = pkg && /\bVersion="([^"]+)"/i.exec(pkg)?.[1];
    if (version) return { version };
    const project = /<ProjectReference\b[^>]*\bInclude="([^"]*Stackfork\.Hosting\.csproj)"/i.exec(x)?.[1];
    if (project) return { project: path.resolve(appHost, project.replaceAll('\\', '/')) };
  }
  const cfg = path.join(appHost, 'aspire.config.json');
  const j = isFile(cfg) ? parseJsonc(readText(cfg), cfg) : undefined;
  const v = isObj(j) && isObj(j.packages) ? opt(j.packages['Stackfork.Hosting']) : undefined;
  if (v === undefined) return undefined;
  return v.endsWith('.csproj') ? { project: path.resolve(appHost, v) } : { version: v };
}

// A project without <Version> is MSBuild's 1.0.0.
function hostingVersion(ref: HostingRef): string | undefined {
  if ('version' in ref) return ref.version;
  if (!isFile(ref.project)) return undefined;
  return /<Version>\s*([^<\s]+)\s*<\/Version>/.exec(readText(ref.project))?.[1] ?? '1.0.0';
}

function cliVersion(): string {
  const j = JSON.parse(readText(path.join(path.dirname(cliJs), '..', 'package.json'))) as Json;
  return (isObj(j) ? opt(j.version) : undefined) ?? '0.0.0';
}

const majorMinor = (v: string): string => v.split(/[.+-]/).slice(0, 2).join('.');

function nugetConfig(appHost: string): string | undefined {
  for (let d = path.resolve(appHost); ; d = path.dirname(d)) {
    const f = ['nuget.config', 'NuGet.config', 'NuGet.Config'].map((n) => path.join(d, n)).find(isFile);
    if (f !== undefined || path.dirname(d) === d) return f;
  }
}

// A file-based app, not the AppHost: main may be running from its bin/, and a TypeScript AppHost has no build.
async function libraryCheck(name: string, appHost: string, nuget: string | undefined, ref: HostingRef, explain: string | undefined, targets: string | undefined): Promise<CheckResult> {
  const dir = path.join(hub, 'check', name);
  const app = path.join(dir, 'check.cs');
  const source = ['project' in ref ? `#:project ${ref.project}` : `#:package Stackfork.Hosting@${ref.version}`,
    ...(nuget === undefined ? [] : [`#:property RestoreConfigFile=${nuget}`]),
    'using Aspire.Hosting;',
    'using Stackfork.Hosting;',
    '',
    'DistributedApplication.CreateBuilder(new DistributedApplicationOptions { Args = [], ProjectDirectory = args[0] }).AddStack();',
    ''].join('\n');
  fs.mkdirSync(dir, { recursive: true });
  // One build of check.cs at a time: two dotnet runs in one folder break each other's (MSB4018). The holder keeps the
  // lock fresh, so a build past 30 s is not taken over.
  const lock = path.join(dir, 'check.lock');
  const { hold, owns } = await import('./live.js');
  const until = Date.now() + 300_000;
  while (hold(lock) !== undefined) {
    if (Date.now() >= until) return { errors: [`${lock} is held by another stackfork; try again`], warnings: [] };
    await new Promise((r) => setTimeout(r, 250));
  }
  const beat = setInterval(() => fs.utimesSync(lock, new Date(), new Date()), 10_000);
  // Rewritten only on a change: dotnet keeps the build of an unchanged file.
  if (!isFile(app) || readText(app) !== source) fs.writeFileSync(app, source);
  const result = path.join(dir, `result-${process.pid}.json`);
  fs.rmSync(result, { force: true });
  try {
    const r = await tryRun('dotnet', ['run', '--file', app, '--', appHost], { env: { STACKFORK_CHECK: result, STACKFORK_EXPLAIN: explain ?? null, STACKFORK_TARGETS: targets ?? null, STACKFORK_WORKSPACE: isCloud() ? writeCloudWorkspace(P()) : null }, timeoutMs: 300_000 });
    if (!isFile(result)) {
      const lines = `${r.out}\n${r.err}`.split('\n').map((l) => l.trim()).filter((l) => l !== '');
      const why = lines.find((l) => /\berror\b/i.test(l)) ?? lines.at(-1) ?? `exit ${r.code}`;
      return { errors: [`the stack's check did not run (dotnet run --file ${app}): ${why}`], warnings: [] };
    }
    const j = JSON.parse(readText(result)) as Json;
    if (!isObj(j)) return { errors: [`${result}: not a check result`], warnings: [] };
    return { errors: strArr(j.errors), warnings: strArr(j.warnings), explain: Array.isArray(j.explain) ? strArr(j.explain) : undefined };
  } finally {
    fs.rmSync(result, { force: true });
    clearInterval(beat);
    if (owns(lock)) fs.rmSync(lock, { force: true });
  }
}

function mainPorts(): Check | undefined {
  let range: string | undefined;
  ensureMainAppHost(P());
  for (const file of [path.join(P().mainAppHost, 'appsettings.json'), P().personalFile]) {
    try {
      const j = isFile(file) ? parseJsonc(readText(file), file) : undefined;
      const v = isObj(j) ? child(j, 'ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE') : undefined;
      if (typeof v === 'string') range = v;
    } catch (e) {
      if (!(e instanceof Fail)) throw e;
    }
  }
  if (range === undefined) return undefined;
  const { start, windowSize, maxWindows } = ports();
  const end = start + windowSize * maxWindows - 1;
  const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(range);
  if (!m) return [false, `main ports '${range}' (ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE) is not <from>-<to>`];
  const [lo, hi] = [Number(m[1]), Number(m[2])];
  const clear = hi < start || lo > end;
  return [clear, `main ports ${lo}-${hi} ${clear ? 'clear of' : 'overlap'} the workspace pool ${start}-${end}${clear ? '' : ' (ports in config.json)'}`];
}

function extList(withSecrets = false): Ext[] {
  const list = new Map<string, Ext>();
  for (const [key, s] of connectionStrings()) {
    const [host, port] = connectionHosts(s)[0] ?? ['', 0];
    list.set(key, { name: key, kind: kindOf(s), host, port, secret: s, missing: [] });
  }
  const service = (name: string, e: JsonObject, fill: (v: Json | undefined) => string | undefined, missing: string[]): void => {
    const filled = { url: fill(e.url) ?? '', health: fill(e.health) };
    const apiKey = fill(e.apiKey) ?? '';
    const h = /^https?:\/\//i.test(filled.url) ? urlHost(filled.url) : undefined;
    if (h !== undefined) list.set(name, { name, kind: 'service', host: h[0], port: h[1], secret: apiKey, url: opt(e.url), health: opt(e.health), filled, missing });
  };
  for (const [svc, envs] of Object.entries(externals(P().stackDir))) {
    for (const [env, e] of Object.entries(isObj(envs) ? envs : {})) {
      if (env === 'env' || !isObj(e)) continue;
      const missing: string[] = [];
      const fill = (v: Json | undefined): string | undefined => {
        const t = opt(v);
        return t === undefined ? undefined : t.replace(/\{secret:([^{}:]+)\}/g, (token, name: string) => {
          const value = opt(child(secrets(), name));
          if (value !== undefined) return value;
          missing.push(`Secrets:${name}`);
          return token;
        });
      };
      service(`${env}-${svc}`, e, fill, missing);
    }
  }
  if (withSecrets) {
    const named = new Set([...referencedSecrets(P().stackDir)].map((n) => n.toUpperCase()));
    for (const [name, v] of Object.entries(secrets())) {
      if (!named.has(name.toUpperCase()) && typeof v === 'string') {
        list.set(`Secrets:${name}`, { name: `Secrets:${name}`, kind: 'secret', host: '', port: 0, secret: v, missing: [] });
      }
    }
  }
  return [...list.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// Every Secrets entry, referenced or not, as Secrets:<name>.
function secretList(): Ext[] {
  return Object.entries(secrets()).filter(([, v]) => typeof v === 'string').sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, v]) => ({ name: `Secrets:${name}`, kind: 'secret', host: '', port: 0, secret: v as string, missing: [] }));
}

function secrets(): JsonObject {
  const s = child(localSettings(), 'Secrets');
  return isObj(s) ? s : {};
}

export function externals(dir: string): JsonObject {
  const file = path.join(dir, 'externals.jsonc');
  if (!isFile(file)) return {};
  const j = parseJsonc(readText(file), file);
  return isObj(j) ? j : {};
}

const stackFiles = ['stack.jsonc', 'services.jsonc', 'externals.jsonc'];

function referencedSecrets(dir: string): Set<string> {
  const names = new Set<string>();
  for (const f of stackFiles.map((n) => path.join(dir, n)).filter(isFile)) {
    for (const v of strings(parseJsonc(readText(f), f))) for (const m of v.matchAll(/\{secret:([^{}:]+)\}/g)) names.add(m[1]!);
  }
  return names;
}

// By file: doctor goes through every stack.
const settings = new Map<string, JsonObject>();

// secrets.jsonc, and personal.jsonc over it, section by section.
export function localSettings(): JsonObject {
  const file = P().secretsFile;
  const cached = settings.get(file);
  if (cached) return cached;
  // A cloud session has no secrets.jsonc as a rule: its environment's variables give the same tree.
  const cloud = isCloud();
  if (!cloud && !isFile(file)) throw new Fail(`${file} not found`, 'bad-stack');
  const read = (f: string): JsonObject => {
    const j = parseJsonc(readText(f), f);
    return isObj(j) ? j : {};
  };
  const all = isFile(file) ? read(file) : {};
  for (const [key, value] of Object.entries(isFile(P().personalFile) ? read(P().personalFile) : {})) {
    const have = child(all, key);
    all[key] = isObj(have) && isObj(value) ? { ...have, ...value } : value;
  }
  if (cloud) overlayEnv(all);
  settings.set(file, all);
  return all;
}

function connectionStrings(): [string, string][] {
  const cs = child(localSettings(), 'ConnectionStrings');
  return Object.entries(isObj(cs) ? cs : {}).map(([k, v]): [string, string] => [k, opt(v) ?? '']).filter(([, v]) => v !== '');
}

// ConnectionStrings__Db=..., Secrets__X=..., Personal__X, Services__api__uses__quotes__default: as .NET reads them, over the files.
function overlayEnv(all: JsonObject): void {
  for (const [name, value] of Object.entries(process.env)) {
    const keys = name.split('__');
    if (value === undefined || keys.length < 2 || !localSections.some((x) => x.toUpperCase() === keys[0]!.toUpperCase())) continue;
    let at = all;
    for (const key of keys.slice(0, -1)) {
      const have = child(at, key);
      const name2 = Object.keys(at).find((k) => k.toUpperCase() === key.toUpperCase()) ?? key;
      at = isObj(have) ? have : (at[name2] = {});
    }
    const last = keys.at(-1)!;
    at[Object.keys(at).find((k) => k.toUpperCase() === last.toUpperCase()) ?? last] = value;
  }
}

export const localSections = ['ConnectionStrings', 'Secrets', 'Personal', 'Services'];

export function child(o: JsonObject, key: string): Json | undefined {
  const k = key.toUpperCase();
  return Object.entries(o).find(([name]) => name.toUpperCase() === k)?.[1];
}

function kindOf(s: string): string {
  const l = s.trim().toLowerCase();
  if (l.startsWith('amqp://') || l.startsWith('amqps://') || l.startsWith('rabbitmq://')) return 'rabbitmq';
  if (l.startsWith('mongodb')) return 'mongo';
  if (l.startsWith('redis://') || l.startsWith('rediss://') || /^[\w.\-]+(:\d+\s*(,|$)|\s*,)/.test(l)) return 'redis';
  if (l.includes('endpoint=sb://')) return 'service-bus';
  if (l.includes('accountendpoint=')) return 'cosmos';
  if (l.includes('accountname=') || l.includes('defaultendpointsprotocol=') || l.includes('usedevelopmentstorage=true')) return 'storage';
  // SQL Server puts the port after a comma; only Npgsql has Host= or Port=.
  if (/(^|;)\s*(host|port)\s*=/.test(l)) return 'postgres';
  if (/(^|;)\s*(server|data source)\s*=/.test(l)) return 'sql';
  return 'other';
}

function findExt(all: Ext[], name: string): Ext {
  return all.find((x) => x.name === name) ?? fail(`no external system '${name}' (stackfork ext lists them)`, 'not-found');
}

export async function extCmd(o: Opts): Promise<Result> {
  if (o.pos.length === 0) {
    const reveal = o.has('--reveal');
    const all = o.has('--secrets') ? secretList() : extList(reveal);
    for (const x of all) {
      const shown = reveal && x.secret !== '' ? `  ${x.secret}` : '';
      say(`${x.name.padEnd(34)} ${x.kind.padEnd(12)} ${x.url ?? (x.kind === 'secret' ? '' : `${x.host}:${x.port}`)}${shown}${missingText(x)}`.trimEnd());
    }
    return { data: all.map((x) => withSecret(extJson(x), x, reveal)) };
  }

  const e = findExt([...extList(), ...secretList()], o.pos[0]!);
  const what = e.kind === 'service' ? 'API key' : e.kind === 'secret' ? 'value' : 'connection string';
  if (o.has('--copy')) {
    if (e.secret === '' || e.missing.length > 0) throw new Fail(`${e.name} has no ${what}${missingText(e)}`, 'not-found');
    copy(e.secret);
    say(`copied the ${what} of ${e.name} to the clipboard`);
    return { data: { ...extJson(e), copied: true } };
  }

  // Whatever a command prints can end up in an agent's transcript, so a secret shows only on request.
  const show = o.has('--reveal');
  const secret = e.missing.length > 0 ? `missing ${e.missing.join(', ')}`
    : e.secret === '' ? undefined : show ? e.secret : `(hidden: stackfork ext ${e.name} --reveal, or --copy)`;
  if (!out.json) {
    console.log(`name        ${e.name}`);
    console.log(`kind        ${e.kind}`);
    if (e.kind !== 'secret') console.log(`address     ${e.host}:${e.port}`);
    if (e.url !== undefined) console.log(`url         ${e.url}`);
    if (e.health !== undefined) console.log(`health      ${e.health}`);
    console.log(`${(e.kind === 'service' ? 'key' : e.kind === 'secret' ? 'value' : 'connection').padEnd(11)} ${secret ?? '(none)'}`);
  }
  return { data: withSecret(extJson(e), e, show) };
}

function missingText(e: Ext): string {
  return e.missing.length === 0 ? '' : `  missing ${e.missing.join(', ')}`;
}

function extJson(e: Ext): JsonObject {
  return { name: e.name, kind: e.kind, host: e.host, port: e.port, url: e.url ?? null, health: e.health ?? null, missing: e.missing, hasSecret: e.secret !== '' };
}

function withSecret(j: JsonObject, e: Ext, show: boolean): JsonObject {
  j[e.kind === 'service' ? 'apiKey' : e.kind === 'secret' ? 'value' : 'connectionString'] = show && e.secret !== '' && e.missing.length === 0 ? e.secret : null;
  return j;
}

function copy(text: string): void {
  const [cmd, args] = process.platform === 'darwin' ? ['pbcopy', []] : win ? ['clip', []]
    : process.env.WAYLAND_DISPLAY ? ['wl-copy', []] : ['xclip', ['-selection', 'clipboard']];
  // xclip forks a daemon that would otherwise keep the caller's stdout open.
  const r = spawnSync(which(cmd), args, { input: text, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
  if (r.error) throw new Fail(`could not start '${cmd}'`);
  if (r.status !== 0) throw new Fail(`'${cmd}' failed`);
}

// An unreachable local system is "off", not a failure: a local broker is optional, and a stack's Redis lives only while it runs.
async function checkExt(e: Ext): Promise<[string, string]> {
  const label = e.url === undefined ? `${e.host}:${e.port}` : e.url.replace(/\/+$/, '');
  if (e.host === '') return ['FAIL', `${label}  no host in it`];
  // A named SQL instance without a port is found through the SQL Browser, not on 1433.
  const namedInstance = e.kind === 'sql' && /(^|;)\s*(server|data source)\s*=\s*(tcp:)?[^;,]+\\[^;,]+\s*(;|$)/i.test(e.secret);
  if (e.missing.length > 0) return ['FAIL', `${label}  ${(await tcp(e.host, e.port)) ? 'reachable' : 'unreachable'}, missing ${e.missing.join(', ')}`];
  if (!namedInstance && !(await tcp(e.host, e.port))) return [isLocalHost(e.host) && !P().required.includes(e.name) ? 'off' : 'FAIL', `${label}  unreachable`];
  try {
    const [ok, detail] = await withTimeout(login(e), 20_000);
    return [ok ? 'ok' : 'FAIL', `${label}  ${detail}`];
  } catch (ex) {
    if (ex instanceof TimedOut) return ['FAIL', `${label}  no answer in 20 s`];
    return ['FAIL', `${label}  ${firstLine(message(ex))}`];
  }
}

// fetch hides the reason behind "fetch failed".
function message(ex: unknown): string {
  const e = ex instanceof AggregateError ? ex.errors[0] : ex;
  if (!(e instanceof Error)) return String(e);
  return e.message === 'fetch failed' && e.cause instanceof Error ? e.cause.message : e.message;
}

class TimedOut extends Error {}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new TimedOut('The operation has timed out.')), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

async function login(e: Ext): Promise<Check> {
  switch (e.kind) {
    case 'sql': return sqlLogin(e.secret);
    case 'postgres': return postgresLogin(e.secret);
    case 'rabbitmq': return rabbitLogin(e.secret);
    case 'service-bus': return serviceBusLogin(e.secret);
    case 'redis': return redisLogin(e.host, e.port, e.secret);
    case 'service': if (e.filled?.health) return httpHealth(new URL(e.filled.health, e.filled.url));
    // falls through
    default: return [true, 'reachable'];
  }
}

// A library's parse error quotes the part it choked on, which can be the password.
const unparsable = "connection string doesn't parse";

// The parser takes anything; callers check keys and values, as SqlClient and Npgsql refuse unknown or bad ones.
async function adoPairs(cs: string): Promise<Map<string, string> | undefined> {
  const { parse } = await import('@tediousjs/connection-string');
  try {
    return new Map(parse(cs).entries());
  } catch {
    return undefined;
  }
}

const isInt = (s: string | undefined): boolean => s === undefined || /^\s*[+-]?\d+\s*$/.test(s);
const isTrue = (s: string | undefined): boolean => /^\s*(true|yes)\s*$/i.test(s ?? '');

// ponytail: Microsoft.Data.SqlClient's keywords and synonyms by hand; one it adds later reads as "doesn't parse" until listed here.
const sqlKeys = new Set(['application intent', 'applicationintent', 'application name', 'app', 'asynchronous processing', 'async',
  'attachdbfilename', 'extended properties', 'initial file name', 'attestation protocol', 'authentication', 'column encryption setting',
  'command timeout', 'connect retry count', 'connectretrycount', 'connect retry interval', 'connectretryinterval', 'connect timeout',
  'connection timeout', 'timeout', 'current language', 'language', 'data source', 'addr', 'address', 'server', 'network address',
  'enclave attestation url', 'encrypt', 'enlist', 'failover partner', 'failover partner spn', 'failoverpartnerspn',
  'host name in certificate', 'hostnameincertificate', 'server certificate', 'servercertificate', 'initial catalog', 'database',
  'integrated security', 'trusted_connection', 'ip address preference', 'ipaddresspreference', 'load balance timeout',
  'connection lifetime', 'max pool size', 'min pool size', 'multiple active result sets', 'multipleactiveresultsets',
  'multi subnet failover', 'multisubnetfailover', 'packet size', 'password', 'pwd', 'persist security info', 'persistsecurityinfo',
  'pool blocking period', 'poolblockingperiod', 'pooling', 'replication', 'server spn', 'serverspn', 'transaction binding',
  'transparent network ip resolution', 'transparentnetworkipresolution', 'trust server certificate', 'trustservercertificate',
  'type system version', 'user id', 'uid', 'user', 'user instance', 'workstation id', 'wsid']);

// ponytail: SQL logins only (what the stacks use); Authentication=Active Directory... and Integrated Security log in as SQL and fail.
async function sqlLogin(cs: string): Promise<Check> {
  const p = await adoPairs(cs);
  const get = (...keys: string[]): string | undefined => keys.map((k) => p?.get(k)).find((v) => v !== undefined);
  const encrypt = get('encrypt')?.trim().toLowerCase();
  const trust = get('trustservercertificate', 'trust server certificate');
  const source = (get('data source', 'server', 'address', 'addr', 'network address') ?? '').replace(/^\s*tcp:/i, '').split(',');
  if (!p || [...p.keys()].some((k) => !sqlKeys.has(k)) || !isInt(source[1])
    || (trust !== undefined && !/^\s*(true|false|yes|no)\s*$/i.test(trust))
    || (encrypt !== undefined && !['true', 'false', 'yes', 'no', 'mandatory', 'optional', 'strict'].includes(encrypt))) return [false, unparsable];

  const [host = '', instance] = source[0]!.split('\\').map((s) => s.trim());
  const { Connection } = await import('tedious');
  const connect = (encrypt: boolean | 'strict', trustServerCertificate: boolean) => new Promise<Check>((resolve, reject) => {
    const c = new Connection({
      server: host === '(local)' || host === '.' ? 'localhost' : host,
      authentication: { type: 'default', options: { userName: get('user id', 'uid', 'user') ?? '', password: get('password', 'pwd') ?? '' } },
      options: {
        port: source.length > 1 ? Number(source[1]) : instance ? undefined : 1433,
        instanceName: source.length > 1 ? undefined : instance,
        database: get('initial catalog', 'database'),
        encrypt,
        trustServerCertificate,
        connectTimeout: 8000,
      },
    });
    let number: number | undefined;
    c.on('errorMessage', (t) => (number = t.number));
    c.on('error', () => {});
    c.connect((err) => {
      c.close();
      if (!err) resolve([true, 'login ok']);
      else if (number === 18456) resolve([false, 'login failed (user or password)']);
      else reject(err);
    });
  });
  // The services' own (older) clients don't encrypt unless told to; neither does this check. As with SqlClient's
  // Optional, a server that insists still gets TLS, without a certificate check.
  if (encrypt === undefined || ['false', 'no', 'optional'].includes(encrypt)) {
    try {
      return await connect(false, isTrue(trust));
    } catch (e) {
      if ((e as { code?: string }).code !== 'EENCRYPT') throw e;
      return connect(true, true);
    }
  }
  return connect(encrypt === 'strict' ? 'strict' : true, isTrue(trust));
}

// ponytail: Npgsql's keywords by hand, compared without spaces as Npgsql takes both spellings; a newer one reads as "doesn't parse".
const pgKeys = new Set(['host', 'server', 'port', 'database', 'db', 'username', 'userid', 'uid', 'password', 'psw', 'pwd', 'passfile',
  'applicationname', 'enlist', 'multiplexing', 'noresetonclose', 'loadbalancehosts', 'hostrecheckseconds', 'targetsessionattributes',
  'sslmode', 'trustservercertificate', 'sslcertificate', 'sslkey', 'sslpassword', 'rootcertificate', 'checkcertificaterevocation',
  'channelbinding', 'sslnegotiation', 'persistsecurityinfo', 'kerberosservicename', 'krbsrvname', 'includerealm', 'includeerrordetail',
  'logparameters', 'pooling', 'minimumpoolsize', 'minpoolsize', 'maximumpoolsize', 'maxpoolsize', 'connectionidlelifetime',
  'connectionpruninginterval', 'connectionlifetime', 'loadbalancetimeout', 'timeout', 'commandtimeout', 'cancellationtimeout',
  'keepalive', 'tcpkeepalive', 'tcpkeepalivetime', 'tcpkeepaliveinterval', 'readbuffersize', 'writebuffersize',
  'socketreceivebuffersize', 'socketsendbuffersize', 'maxautoprepare', 'autoprepareminusages', 'notypeloading',
  'servercompatibilitymode', 'options', 'arraynullabilitymode', 'searchpath', 'clientencoding', 'encoding', 'timezone', 'requireauth',
  'gssencryptionmode', 'internalcommandtimeout', 'replicationmode']);

async function postgresLogin(cs: string): Promise<Check> {
  const pairs = await adoPairs(cs);
  const p = new Map([...(pairs ?? [])].map(([k, v]) => [k.replace(/\s/g, ''), v]));
  const get = (...keys: string[]): string | undefined => keys.map((k) => p.get(k)).find((v) => v !== undefined);
  if (!pairs || [...p.keys()].some((k) => !pgKeys.has(k)) || !isInt(get('port'))) return [false, unparsable];
  const first = (get('host', 'server') ?? '').split(',')[0]!.trim();
  const colon = first.lastIndexOf(':');
  const inline = colon > 0 && /^\d+$/.test(first.slice(colon + 1));
  const sslMode = (get('sslmode') ?? 'prefer').trim().toLowerCase();

  const { default: pg } = await import('pg');
  const connect = async (ssl: false | { rejectUnauthorized: boolean }): Promise<Check> => {
    const c = new pg.Client({
      host: inline ? first.slice(0, colon) : first,
      port: inline ? Number(first.slice(colon + 1)) : Number(get('port') ?? 5432),
      database: get('database', 'db'),
      user: get('username', 'userid', 'uid'),
      password: get('password', 'psw', 'pwd'),
      ssl,
      connectionTimeoutMillis: 8000,
    });
    c.on('error', () => {});
    try {
      await c.connect();
      return [true, 'login ok'];
    } catch (e) {
      const { code, message } = e as { code?: string; message: string };
      if (code === '28P01') return [false, 'login failed (user or password)'];
      // 28000 is also a firewall or pg_hba refusal; its text names the host and user, never the password.
      if (code === '28000') return [false, `login refused (${message})`];
      throw e;
    } finally {
      await c.end().catch(() => {});
    }
  };
  if (sslMode === 'disable') return connect(false);
  if (sslMode === 'verify-ca' || sslMode === 'verify-full') return connect({ rejectUnauthorized: true });
  if (sslMode === 'require') return connect({ rejectUnauthorized: false });
  // Npgsql's default, Prefer: TLS when the server has it, else plain.
  try {
    return await connect({ rejectUnauthorized: false });
  } catch (e) {
    if ((e as Error).message !== 'The server does not support SSL connections') throw e;
    return connect(false);
  }
}

async function rabbitLogin(cs: string): Promise<Check> {
  const s = cs.trim().replace(/^rabbitmq:\/\//i, 'amqp://');
  let target: URL;
  try {
    target = new URL(s);
  } catch {
    return [false, unparsable];
  }
  const userInfo = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)@/i.exec(s)?.[1] ?? '';
  // MassTransit-style rabbitmq:// URIs keep the credentials elsewhere.
  if (userInfo === '') return [true, 'reachable (no credentials in it)'];
  // RabbitMQ.Client takes user:password and nothing more.
  if (userInfo.split(':').length > 2 || !/^amqps?:$/.test(target.protocol)) return [false, unparsable];
  const [user = '', password = ''] = userInfo.split(':').map(unescape);
  const amqp = await import('amqplib');
  try {
    const c = await withTimeout(amqp.connect({
      protocol: target.protocol.slice(0, -1),
      hostname: target.hostname.replace(/^\[|\]$/g, ''),
      port: target.port ? Number(target.port) : target.protocol === 'amqps:' ? 5671 : 5672,
      username: user,
      password,
      vhost: target.pathname.length > 1 ? unescape(target.pathname.slice(1)) : '/',
    }, { timeout: 8000 }), 10_000);
    c.on('error', () => {});
    await c.close().catch(() => {});
    return [true, 'login ok'];
  } catch (e) {
    const m = (e as Error).message;
    if (/^Handshake terminated by server: 403 /.test(m)) return [false, 'login failed (user or password)'];
    const reply = /^Handshake terminated by server: .*? with message "(.*)"$/s.exec(m);
    // A refused vhost comes back as a close in place of open-ok, which amqplib reports without its reply text.
    if (reply || m.includes('<ConnectionClose ')) return [false, `refused (${reply?.[1] ?? 'closed by the broker'})`];
    throw e;
  }
}

// Leaves a broken escape as it is, where decodeURIComponent throws.
function unescape(s: string): string {
  return s.replace(/(%[0-9a-f]{2})+/gi, (m) => {
    try {
      return decodeURIComponent(m);
    } catch {
      return m;
    }
  });
}

// encodeURIComponent leaves !'()* unescaped.
function escapeData(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

// A key without Manage rights gets a 401 that names the missing claim, which still proves the key itself.
async function serviceBusLogin(cs: string): Promise<Check> {
  const p = new Map<string, string>();
  for (const part of cs.split(';').filter((x) => x !== '')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    if (p.has(key.toLowerCase())) throw new Error(`An item with the same key has already been added. Key: ${key}`);
    p.set(key.toLowerCase(), part.slice(i + 1).trim());
  }
  const endpoint = p.get('endpoint');
  const keyName = p.get('sharedaccesskeyname');
  const key = p.get('sharedaccesskey');
  if (endpoint === undefined || keyName === undefined || key === undefined) return [true, 'reachable (no SAS key in it)'];
  const ns = new URL(endpoint).hostname;
  // A key scoped to one entity (EntityPath) only signs for that entity.
  const entity = (p.get('entitypath') ?? '').replace(/^\/+|\/+$/g, '');
  const resource = escapeData(`https://${ns}/${entity}`.toLowerCase());
  const expiry = Math.floor(Date.now() / 1000) + 300;
  const sig = createHmac('sha256', Buffer.from(key, 'utf8')).update(`${resource}\n${expiry}`, 'utf8').digest('base64');
  const res = await fetch(entity === '' ? `https://${ns}/$Resources/topics?api-version=2017-04&$top=1` : `https://${ns}/${entity}?api-version=2017-04`, {
    headers: { Authorization: `SharedAccessSignature sr=${resource}&sig=${escapeData(sig)}&se=${expiry}&skn=${keyName}` },
    signal: AbortSignal.timeout(10_000),
  });
  const body = await res.text();
  if (res.status === 200) return [true, 'key ok'];
  if (res.status === 401) return body.toLowerCase().includes('claim') ? [true, 'key ok (no Manage right to list topics)'] : [false, 'key rejected'];
  return [false, `HTTP ${res.status}`];
}

async function redisLogin(host: string, port: number, cs: string): Promise<Check> {
  if (/(^|,)\s*ssl\s*=\s*true/i.test(cs) || cs.toLowerCase().startsWith('rediss://')) return [true, 'reachable (TLS, no login checked)'];
  const option = (key: string): string => new RegExp(`(?:^|,)\\s*${key}\\s*=\\s*([^,]*)`, 'i').exec(cs)?.[1] ?? '';
  let [user, password] = [option('user'), option('password')];
  const info = /^redis:\/\/([^/?#]*)@/i.exec(cs.trim())?.[1];
  if (info) {
    const colon = unescape(info).indexOf(':');
    [user, password] = colon >= 0 ? [unescape(info).slice(0, colon), unescape(info).slice(colon + 1)] : ['', unescape(info)];
  }

  const socket = await connect(host, port);
  if (socket === undefined) return [false, 'unreachable'];
  try {
    let buf = '';
    let ended = false;
    let error: Error | undefined;
    let wake: (() => void) | undefined;
    socket.setEncoding('utf8');
    socket.on('data', (d: string) => ((buf += d), wake?.()));
    socket.on('end', () => ((ended = true), wake?.()));
    socket.on('error', (e) => ((error = e), wake?.()));
    const readLine = async (): Promise<string> => {
      for (;;) {
        const i = buf.indexOf('\n');
        if (i >= 0) {
          const l = buf.slice(0, i).replace(/\r$/, '');
          buf = buf.slice(i + 1);
          return l;
        }
        if (error) throw error;
        if (ended) {
          const rest = buf;
          buf = '';
          return rest;
        }
        await new Promise<void>((r) => (wake = r));
      }
    };
    const send = async (...parts: string[]): Promise<string> => {
      socket.write(`*${parts.length}\r\n${parts.map((x) => `$${Buffer.byteLength(x)}\r\n${x}\r\n`).join('')}`);
      return withTimeout(readLine(), 3000);
    };
    if (password !== '') {
      const auth = await (user === '' ? send('AUTH', password) : send('AUTH', user, password));
      if (auth !== '+OK') return [false, `login failed (${auth.replace(/^-+/, '')})`];
    }
    const pong = await send('PING');
    return pong === '+PONG' ? [true, password === '' ? 'PING ok' : 'login ok'] : [false, pong.replace(/^-+/, '')];
  } finally {
    socket.destroy();
  }
}

async function httpHealth(uri: URL): Promise<Check> {
  const res = await fetch(uri, { signal: AbortSignal.timeout(10_000) });
  await res.body?.cancel();
  const code = res.status;
  if (code >= 200 && code < 300) return [true, `${uri.pathname} ${code}`];
  if (code === 401 || code === 403) return [true, `${uri.pathname} ${code} (up, the path needs auth)`];
  return [false, `${uri.pathname} ${code}`];
}

async function vpnUp(name: string): Promise<boolean | undefined> {
  if (process.platform === 'darwin') return firstLine((await tryRun('scutil', ['--nc', 'status', name])).out) === 'Connected';
  if (!win) {
    const nm = await tryRun('nmcli', ['-t', '-f', 'NAME', 'connection', 'show', '--active']);
    return nm.code === 0 ? nm.out.split('\n').some((l) => l.trim().replaceAll('\\:', ':') === name) : undefined;
  }
  if ((await tryRun('rasdial', [])).out.split('\n').some((l) => l.trim().toUpperCase() === name.toUpperCase())) return true;
  // rasdial prints in the OEM code page, so a name with non-ASCII letters is matched only here, with UTF-8 output.
  const status = await tryRun('powershell', ['-NoProfile', '-Command',
    `[Console]::OutputEncoding=[Text.Encoding]::UTF8; (Get-VpnConnection -Name '${name.replaceAll("'", "''")}' -ErrorAction SilentlyContinue).ConnectionStatus`]);
  return status.out.trim() === 'Connected';
}

async function excludedPortRanges(): Promise<string[]> {
  const all = await windowsExcluded();
  if (all === undefined) return ['(netsh failed)'];
  const { start, windowSize, maxWindows } = ports();
  const lo = start;
  const hi = start + windowSize * maxWindows - 1;
  return all.filter(([start, end]) => start <= hi && end >= lo).map(([start, end]) => `${start}-${end}`);
}

async function windowsExcluded(): Promise<(readonly [number, number])[] | undefined> {
  const r = await tryRun('netsh', ['interface', 'ipv4', 'show', 'excludedportrange', 'protocol=tcp']);
  if (r.code !== 0) return undefined;
  return [...r.out.matchAll(/^\s*(\d+)\s+(\d+)/gm)].map((m) => [Number(m[1]), Number(m[2])] as const);
}

// Each pool endpoint ("https": [5000, 5100] in a service's "ports"): who holds each port (Stackfork.Hosting's <hub>/ports),
// or what else does.
async function portPoolChecks(): Promise<[string, string][]> {
  const pools = Object.entries(services(P())).flatMap(([name, v]) => (isObj(v) && isObj(v.ports) ? Object.entries(v.ports) : [])
    .filter(([, list]) => Array.isArray(list)).map(([endpoint, list]) => ({ where: `${name}.${endpoint}`, ports: (list as Json[]).map(Number) })));
  if (pools.length === 0) return [];
  const claims = portClaims();
  const excluded = win ? (await windowsExcluded()) ?? [] : [];
  return Promise.all(pools.map(async ({ where, ports }): Promise<[string, string]> => {
    const states = await Promise.all(ports.map(async (p): Promise<[boolean, string]> => {
      const c = claims.find((x) => x.port === p);
      if (c !== undefined) return [false, `${p} ${c.stack} · ${c.workspace} ${c.resource}`];
      if (excluded.some(([lo, hi]) => p >= lo && p <= hi)) return [false, `${p} excluded by Windows`];
      return (await tcp('127.0.0.1', p)) ? [false, `${p} in use by another process`] : [true, `${p} free`];
    }));
    return [states.some(([free]) => free) ? 'ok' : 'warn', `port pool ${where}: ${states.map(([, what]) => what).join(', ')}`];
  }));
}

function internalHosts(): [string, number][] {
  const found = connectionStrings().flatMap(([, v]) => connectionHosts(v));
  const files = stackFiles.map((n) => path.join(P().stackDir, n)).filter(isFile);
  for (const s of [localSettings(), ...files.map((f) => parseJsonc(readText(f), f))].flatMap(strings)) {
    const l = s.toLowerCase();
    const h = l.startsWith('http://') || l.startsWith('https://') ? urlHost(s) : undefined;
    if (h && !h[0].includes('{')) found.push(h);
  }
  const distinct = new Map<string, [string, number]>();
  for (const [host, port] of found) {
    if (!isLocalHost(host)) distinct.set(`${host.toLowerCase()}\n${port}`, [host.toLowerCase(), port]);
  }
  return [...distinct.values()].sort(([a, ap], [b, bp]) => (a < b ? -1 : a > b ? 1 : ap - bp));
}

function tryInt(s: string | undefined): number | undefined {
  if (s === undefined || !/^\s*[+-]?\d+\s*$/.test(s)) return undefined;
  const n = Number(s);
  return n >= -2147483648 && n <= 2147483647 ? n : undefined;
}

function connectionHosts(s: string): [string, number][] {
  const url = urlHost(s);
  if (url) return [url];
  const redis = /^\s*([\w.-]+):(\d{1,5})\s*(,|$)/.exec(s);
  if (redis) return [[redis[1]!, Number(redis[2])]];
  // A Redis host without a port, then options ("localhost,abortConnect=false").
  const bareRedis = s.includes(';') ? null : /^\s*([\w.-]+)\s*,/.exec(s);
  if (bareRedis) return [[bareRedis[1]!, 6379]];
  if (/UseDevelopmentStorage\s*=\s*true/i.test(s)) return [['127.0.0.1', 10000]];

  const pairs = new Map<string, string>();
  for (const part of s.split(';').filter((x) => x !== '')) {
    const i = part.indexOf('=');
    if (i >= 0) pairs.set(part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim());
  }
  const result: [string, number][] = [];
  for (const [key, value] of pairs) {
    if (['server', 'data source', 'address', 'addr', 'network address'].includes(key)) {
      const hostPort = value.replace(/^tcp:/i, '').split(',');
      const name = hostPort[0]!.split('\\')[0]!.trim();
      // Npgsql also takes Server= with a separate Port=.
      result.push([name === '(local)' || name === '.' ? 'localhost' : name,
        (hostPort.length > 1 ? tryInt(hostPort[1]) : undefined) ?? tryInt(pairs.get('port')) ?? 1433]);
    } else if (key === 'host') {
      const first = value.split(',')[0]!.trim();
      const colon = first.lastIndexOf(':');
      const inline = colon > 0 ? tryInt(first.slice(colon + 1)) : undefined;
      result.push(inline !== undefined ? [first.slice(0, colon), inline] : [first, tryInt(pairs.get('port')) ?? 5432]);
    } else if (key.endsWith('endpoint')) {
      const endpoint = urlHost(value);
      if (endpoint) result.push(endpoint);
    }
  }
  const account = pairs.get('accountname');
  const suffix = pairs.get('endpointsuffix');
  if (account !== undefined && suffix !== undefined && !pairs.has('blobendpoint')) result.push([`${account}.blob.${suffix}`, 443]);
  return result;
}

const schemePorts: Record<string, number> = {
  http: 80, https: 443, amqp: 5672, amqps: 5671, sb: 5671, mongodb: 27017, 'mongodb+srv': 27017, redis: 6379, rediss: 6380, rabbitmq: 5672,
};

function urlHost(s: string): [string, number] | undefined {
  const m = /^(?<scheme>[a-z][a-z0-9+.-]*):\/\/(?:[^/?#]*@)?(?<host>\[[^\]]+\]|[^:/?#,;]+)(?::(?<port>\d{1,5}))?/i.exec(s.trim());
  if (!m) return undefined;
  const port = m.groups!.port !== undefined ? Number(m.groups!.port) : schemePorts[m.groups!.scheme!.toLowerCase()];
  return port === undefined ? undefined : [m.groups!.host!.replace(/^[[\]]+|[[\]]+$/g, ''), port];
}

function isLocalHost(host: string): boolean {
  const h = host.toLowerCase();
  return ['localhost', '127.0.0.1', '::1', '0.0.0.0', '.', '(local)', 'host.docker.internal'].includes(h)
    || h.startsWith('(localdb)') || h.endsWith('.localhost');
}

async function tcp(host: string, port: number): Promise<boolean> {
  const socket = await connect(host, port);
  socket?.destroy();
  return socket !== undefined;
}

// The connect timer starts once the name resolves: Node resolves names on libuv's 4 threads, and doctor starts every
// probe at once, so the wait for a thread alone can outlast a connect timeout and show a working host as unreachable.
function connect(host: string, port: number): Promise<net.Socket | undefined> {
  return new Promise((resolve) => {
    let socket: net.Socket;
    try {
      socket = net.connect({ host, port });
    } catch {
      // net.connect throws on a port past 65535.
      resolve(undefined);
      return;
    }
    let timer: NodeJS.Timeout | undefined;
    const arm = (ms: number): void => {
      clearTimeout(timer);
      timer = setTimeout(() => done(false), ms);
    };
    const looked = (): void => arm(3000);
    const ok = (): void => done(true);
    const bad = (): void => done(false);
    const done = (connected: boolean): void => {
      clearTimeout(timer);
      socket.off('lookup', looked).off('connect', ok).off('error', bad);
      if (!connected) socket.destroy();
      resolve(connected ? socket : undefined);
    };
    arm(net.isIP(host) ? 3000 : 15_000);
    socket.once('lookup', looked).once('connect', ok).once('error', bad);
  });
}
