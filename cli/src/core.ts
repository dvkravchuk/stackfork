import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { int, isObj, opt, parseJsonc, readText, text, warn, writeJson, type Json, type JsonObject } from './output.js';
import { envVar, isCode, isDir, isFile, isUnder, samePath, sleep } from './proc.js';
import { cloudStacks, isCloud } from './cloud.js';

export class Fail extends Error {
  constructor(message: string, readonly code = 'failed') {
    super(message);
  }
}

export type Result = { data: Json; exit?: number };

// remote: owner/name of the repo, so a cloud session finds a clone whose folder has another name.
export type Repo = { folder: string; base: string; copy: string[]; setup: string[]; remote?: string };

// name: the key in config.json; title: stack.jsonc's "name", for display only.
export type StackConfig = {
  name: string;
  title: string;
  file: string;
  root: string;
  stackDir: string;
  appHostRel: string;
  appHostGenerated: boolean;
  secretsFile: string;
  personalFile: string;
  vpn: string | undefined;
  tools: string[];
  required: string[];
  snapshotSkip: string[];
  disposable: string[];
  archive: string[];
  skills: string[];
  idPattern: RegExp;
  idMax: number;
  repos: Repo[];
  rmHooks: { when: string; rm: string }[];
  upHooks: { when: string; up: string }[];
  workspaces: string;
  mainAppHost: string;
  // stack.jsonc's "cloud": default targets (<dep> or <service>.<dep>), services that don't start, tools to install.
  cloud: { targets: Record<string, string>; skip: string[]; tools: string[] };
};

export type Ports = { start: number; windowSize: number; maxWindows: number };

export type Ws = { id: string; root: string; portStart: number; repos: { folder: string; base: string }[] };

export type Stack = { name: string; appHost: string; ws: Ws | undefined };

// stack is "main" (of names the stack) or a workspace id.
export type Running = { stack: string; of: string | undefined; dashboard: string | undefined; pid: number | undefined };

export type Res = { code: number; out: string; err: string };

export class Opts {
  readonly pos: string[] = [];
  private readonly values = new Map<string, string[]>();
  private readonly flags = new Set<string>();

  one(name: string): string | undefined {
    return this.values.get(name)?.at(-1);
  }

  all(name: string): string[] {
    return this.values.get(name) ?? [];
  }

  has(flag: string): boolean {
    return this.flags.has(flag);
  }

  static parse(args: readonly string[], maxPos: number, valued: readonly string[] = [], switches: readonly string[] = []): Opts {
    const o = new Opts();
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!;
      if (valued.includes(a)) {
        if (++i === args.length) throw new Fail(`${a} needs a value`, 'usage');
        o.values.set(a, [...o.all(a), args[i]!]);
      } else if (switches.includes(a)) o.flags.add(a);
      else if (a.startsWith('-') && a.length > 1) throw new Fail(`unknown option ${a} (stackfork --help)`, 'usage');
      else o.pos.push(a);
    }
    if (o.pos.length > maxPos) throw new Fail(`unexpected argument '${o.pos[maxPos]}' (stackfork --help)`, 'usage');
    return o;
  }
}

// Top-level values here use only Node itself: the other modules import this one in a cycle.
export const win = process.platform === 'win32';
export const home = os.homedir();
export const hub = process.env.STACKFORK_HOME
  ? path.resolve(process.env.STACKFORK_HOME)
  : win
    ? path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'stackfork')
    : path.join(home, '.stackfork');
export const claudeDir = (): string => process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
export const runDir = path.join(hub, 'run');
export const appHostsDir = path.join(hub, 'apphosts');
export const cliJs = fileURLToPath(new URL('cli.js', import.meta.url));
// The package folder, one level above dist: the hooks run its code.
export const pkgDir = path.dirname(path.dirname(cliJs));
// The PATH entry that leads to this node, not execPath: Homebrew's execPath is a versioned Cellar folder the next upgrade deletes.
let node: string | undefined;

export function nodeExe(): string {
  if (node !== undefined) return node;
  const real = fs.realpathSync(process.execPath);
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue;
    const file = path.join(dir, win ? 'node.exe' : 'node');
    try {
      if (samePath(fs.realpathSync(file), real)) return (node = file);
    } catch {}
  }
  return (node = process.execPath);
}

// The stack files core reads; a workspace session may edit them. Every other file in the stack folder is denied.
export const coreFiles = ['stack.jsonc', 'services.jsonc', 'externals.jsonc', 'secrets.jsonc', 'personal.jsonc', 'secrets.example.jsonc'];

export const snapshotSkip = ['.git', 'bin', 'obj', 'node_modules', '.aspire', '.vs', 'appsettings.Workspace.json', 'secrets.jsonc', 'personal.jsonc', 'appsettings.Local.json'];

// Case-insensitive on Windows and macOS, as their default file systems are.
export function nameEq(a: string, b: string): boolean {
  return nameKey(a) === nameKey(b);
}

export function nameKey(s: string): string {
  return process.platform === 'linux' ? s : s.toUpperCase();
}

// deferred: a command that rolls back (new) is running; Ctrl+C then only sets interrupted, and run() throws.
export const state = { interrupted: false, deferred: false };

export function interrupted(): Fail {
  return new Fail('interrupted', 'interrupted');
}

let current: StackConfig | undefined;

export function P(): StackConfig {
  return (current ??= stackDef(pickStack()));
}

export function useStack(name: string): void {
  current = stackDef(name);
}

export const selection: { flag: string | undefined; folder?: boolean } = { flag: undefined };

let machineJson: JsonObject | undefined;

export function configFile(): string {
  return path.join(hub, 'config.json');
}

export function machine(): JsonObject {
  if (machineJson) return machineJson;
  const file = configFile();
  let j: Json = {};
  if (isFile(file)) {
    try {
      j = JSON.parse(readText(file)) as Json;
    } catch (e) {
      if (e instanceof SyntaxError) throw new Fail(`${file} is not valid JSON`);
      throw e;
    }
  }
  if (!isObj(j)) throw new Fail(`${file} is not a JSON object`);
  return (machineJson = j);
}

// Re-reads config.json under its lock, so two commands that change it at once both keep their change.
export function updateMachine<T>(change: (j: JsonObject) => T): T {
  fs.mkdirSync(hub, { recursive: true });
  return withLock(path.join(hub, 'config.lock'), () => {
    machineJson = undefined;
    const j = machine();
    const result = change(j);
    writeJson(configFile(), j);
    machineJson = j;
    return result;
  });
}

// What changes what the hooks and rules trust (registered stacks, module switches) is the human's to run.
export function humanOnly(what: string): void {
  if (process.env.CLAUDECODE) fail(`${what} is run by the human in a terminal of their own, not inside a Claude session`, 'human-only');
}

// The skills the package ships; `stacks add` links each one.
export const packageSkills = ['stackfork', 'stackfork-init'];

export function stacks(): Map<string, string> {
  const s = machine().stacks;
  const all = new Map(Object.entries(isObj(s) ? s : {}).flatMap(([k, v]): [string, string][] => (typeof v === 'string' ? [[k, path.resolve(expand(v))]] : [])));
  // check and doctor also take a stack folder nobody registered yet, under its folder's name, for this run only.
  if (selection.folder && selection.flag !== undefined) {
    const dir = path.resolve(expand(selection.flag));
    const name = path.basename(dir).toLowerCase();
    if (!all.has(name) && ![...all.values()].some((d) => samePath(d, dir)) && isFile(path.join(dir, 'stack.jsonc'))) all.set(name, dir);
  }
  return isCloud() ? cloudStacks(all) : all;
}

export function defaultStack(): string {
  const all = stacks();
  const d = opt(machine().default);
  if (d !== undefined && all.has(d)) return d;
  return all.keys().next().value ?? fail(isCloud()
    ? `no stack.jsonc in ${process.cwd()}, a folder above it or two levels below it; set STACKFORK_STACK to the stack's folder`
    : `no stack registered (stackfork stacks add <stack folder>)`, 'no-stack');
}

export function ports(): Ports {
  const p = machine().ports;
  const get = (key: string, def: number): number => (isObj(p) ? int(p[key]) : undefined) ?? def;
  return { start: get('start', 23000), windowSize: get('windowSize', 100), maxWindows: get('maxWindows', 70) };
}

export function pickStack(): string {
  const want = selection.flag ?? envVar('STACK');
  if (want !== undefined) return stackNamed(want);
  const all = [...stacks().keys()];
  if (all.length <= 1) return defaultStack();
  const cwd = process.cwd();
  const inside = (dir: string): boolean => samePath(cwd, dir) || isUnder(cwd, dir);
  for (const [id, e] of Object.entries(wss(readRegistry()))) {
    const root = isObj(e) ? opt(e.root) : undefined;
    if (root !== undefined && inside(root)) return stackOfWs(id);
  }
  const def = defaultStack();
  // Stacks can share a root (two AppHosts over the same repos): the default wins a tie.
  for (const dirOf of [(s: StackConfig) => s.stackDir, (s: StackConfig) => s.root]) {
    const hits = loadedStacks().filter((s) => inside(dirOf(s))).map((s) => s.name);
    if (hits.length > 0) return hits.includes(def) ? def : hits[0]!;
  }
  return def;
}

export function stackNamed(want: string): string {
  const all = stacks();
  if (all.has(want)) return want;
  const dir = path.resolve(expand(want));
  for (const [name, d] of all) if (samePath(d, dir)) return name;
  return fail(`no stack '${want}' (stackfork stacks lists them, stackfork stacks add <folder> adds one)`, 'no-stack');
}

export function stackOfWs(id: string, fallback?: string): string {
  const e = wss(readRegistry())[id];
  if (!isObj(e)) return fallback ?? pickStack();
  const s = entryStack(e);
  if (!stacks().has(s)) fail(`workspace ${id} is in stack '${s}', which is not registered (stackfork stacks add <folder> --name ${s})`, 'no-stack');
  return s;
}

// Registry entries from before stacks have no "stack": they belong to the default.
export function entryStack(e: Json | undefined): string {
  return (isObj(e) ? opt(e.stack) : undefined) ?? defaultStack();
}

const loaded = new Map<string, StackConfig>();

export function stackDef(name: string): StackConfig {
  let s = loaded.get(name);
  if (s) return s;
  s = loadStack(name, stacks().get(name) ?? fail(`no stack '${name}' (stackfork stacks lists them)`, 'no-stack'));
  loaded.set(name, s);
  return s;
}

const broken = new Set<string>();

// For a process that outlives changes to config.json and the stack files (ls --follow): read them anew.
export function reload(): void {
  machineJson = current = undefined;
  loaded.clear();
  broken.clear();
}

// A broken stack next to others is skipped with a warning, so it never hides them (the hooks' guards included).
export function loadedStacks(): StackConfig[] {
  return [...stacks().keys()].flatMap((name) => {
    try {
      return [stackDef(name)];
    } catch (e) {
      if (!(e instanceof Fail) || stacks().size === 1) throw e;
      if (!broken.has(name)) warn('bad-stack', `skipped stack '${name}': ${e.message}`, `stackfork: skipped stack '${name}': ${e.message}`, true);
      broken.add(name);
      return [];
    }
  });
}

const cliKeys = ['name', 'root', 'appHost', 'repos', 'workspace', 'vpn', 'tools', 'snapshot', 'rm', 'doctor', 'skills', 'cloud'];
// Stackfork.Hosting's sections: accepted here, read by the library (the CLI reads only each hook's "rm").
const libraryKeys = ['hooks'];

export function loadStack(name: string, dir: string): StackConfig {
  const file = path.join(dir, 'stack.jsonc');
  if (!isFile(file)) throw new Fail(`${file} not found (stack '${name}')`, 'bad-stack');
  const j = parseJsonc(readText(file), file);
  if (!isObj(j)) throw new Fail(`${file} is not a JSON object`, 'bad-stack');
  const known = (o: JsonObject, keys: string[], at: string): void => {
    const k = Object.keys(o).find((key) => !keys.includes(key));
    if (k !== undefined) fail(`${file}: unknown key "${at}${k}"`, 'bad-stack');
  };
  const str = (v: Json | undefined, at: string, def?: string): string =>
    v === undefined && def !== undefined ? def : opt(v) ?? fail(`${file}: "${at}" ${v === undefined ? 'is missing' : 'must be a string'}`, 'bad-stack');
  const list = (v: Json | undefined, at: string): string[] =>
    v === undefined ? [] : Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : fail(`${file}: "${at}" must be a list of strings`, 'bad-stack');
  const items = (v: Json | undefined, at: string, keys: string[]): JsonObject[] =>
    (v === undefined ? [] : Array.isArray(v) ? v : fail(`${file}: "${at}" must be a list`, 'bad-stack')).map((x, i) => {
      if (!isObj(x)) fail(`${file}: "${at}[${i}]" must be an object`, 'bad-stack');
      known(x, keys, `${at}[${i}].`);
      return x;
    });
  const section = (key: string, keys: string[]): JsonObject => {
    const v = j[key];
    if (v === undefined) return {};
    if (!isObj(v)) fail(`${file}: "${key}" must be an object`, 'bad-stack');
    known(v, keys, `${key}.`);
    return v;
  };

  if (j.switches !== undefined) fail(`${file}: "switches" moved to externals.jsonc (shared systems) or a service's uses.envByTarget`, 'bad-stack');
  known(j, [...cliKeys, ...libraryKeys], '');
  const appHostGenerated = j.appHost === undefined;
  const appHostRel = appHostGenerated ? 'AppHost' : str(j.appHost, 'appHost');
  const root = path.resolve(dir, expand(str(j.root, 'root', '..')));
  const repos = items(j.repos, 'repos', ['folder', 'base', 'copy', 'setup', 'remote']).map((r, i): Repo => {
    const folder = str(r.folder, `repos[${i}].folder`);
    if (folder === '' || folder !== path.basename(folder)) fail(`${file}: "repos[${i}].folder" must be a folder name under root`, 'bad-stack');
    const remote = r.remote === undefined ? undefined : str(r.remote, `repos[${i}].remote`);
    if (remote !== undefined && !/^[\w.-]+\/[\w.-]+$/.test(remote)) fail(`${file}: "repos[${i}].remote" must be owner/name`, 'bad-stack');
    return { folder, base: str(r.base, `repos[${i}].base`), copy: list(r.copy, `repos[${i}].copy`), setup: list(r.setup, `repos[${i}].setup`), ...(remote === undefined ? {} : { remote }) };
  });
  const ws = section('workspace', ['idPattern', 'idMax']);
  const idSource = str(ws.idPattern, 'workspace.idPattern', '^[a-z0-9][a-z0-9-]*$');
  let idPattern: RegExp;
  try {
    idPattern = new RegExp(idSource);
  } catch {
    fail(`${file}: "workspace.idPattern" is not a valid regular expression`, 'bad-stack');
  }
  const idMax = ws.idMax === undefined ? 24 : int(ws.idMax) ?? fail(`${file}: "workspace.idMax" must be a whole number`, 'bad-stack');
  const rm = section('rm', ['disposable', 'archive']);
  const cloud = section('cloud', ['targets', 'skip', 'tools']);
  const cloudTargets = cloud.targets === undefined ? {} : isObj(cloud.targets) && Object.values(cloud.targets).every((v) => typeof v === 'string')
    ? (cloud.targets as Record<string, string>) : fail(`${file}: "cloud.targets" must be an object of strings ("<dependency>" or "<service>.<dependency>": target)`, 'bad-stack');
  return {
    name,
    title: str(j.name, 'name'),
    file,
    root,
    stackDir: dir,
    appHostRel,
    appHostGenerated,
    secretsFile: path.join(dir, 'secrets.jsonc'),
    personalFile: path.join(dir, 'personal.jsonc'),
    vpn: j.vpn === undefined ? undefined : str(j.vpn, 'vpn'),
    tools: list(j.tools, 'tools'),
    required: list(section('doctor', ['required']).required, 'doctor.required'),
    snapshotSkip: list(section('snapshot', ['skip']).skip, 'snapshot.skip'),
    disposable: list(rm.disposable, 'rm.disposable'),
    archive: list(rm.archive, 'rm.archive'),
    skills: list(j.skills, 'skills'),
    idPattern,
    idMax,
    repos,
    rmHooks: items(j.hooks, 'hooks', ['when', 'up', 'rm']).flatMap((h, i) => (h.rm === undefined ? [] : [{ when: opt(h.when) ?? '', rm: str(h.rm, `hooks[${i}].rm`) }])),
    // when and up are the library's to check; dry runs read only well-formed ones.
    upHooks: items(j.hooks, 'hooks', ['when', 'up', 'rm']).flatMap((h) => (typeof h.when === 'string' && typeof h.up === 'string' ? [{ when: h.when, up: h.up }] : [])),
    workspaces: path.join(root, '.workspaces'),
    mainAppHost: appHostGenerated ? path.join(appHostsDir, name, 'AppHost') : path.join(dir, appHostRel),
    cloud: { targets: cloudTargets, skip: list(cloud.skip, 'cloud.skip'), tools: list(cloud.tools, 'cloud.tools') },
  };
}

// The services.jsonc keys whose value is a path that starts with a repos[].folder.
export const repoPathKeys = ['project', 'yarn', 'npm', 'python', 'dockerfile', 'cwd'];

export const usesContainers = (s: StackConfig): boolean =>
  Object.values(services(s)).some((v) => isObj(v) && (typeof v.image === 'string' || typeof v.dockerfile === 'string'));

export function services(s: StackConfig): JsonObject {
  const file = path.join(s.stackDir, 'services.jsonc');
  if (!isFile(file)) return {};
  const j = parseJsonc(readText(file), file);
  return isObj(j) && isObj(j.services) ? j.services : {};
}

export type App = { service: string; url: string };

// A service holding a port of a pool endpoint ("https": [5000, 5100] in "ports") shows the URL on it.
export function apps(s: StackConfig, portStart?: number, id = 'main'): App[] {
  const claims = portClaims();
  return Object.entries(services(s)).flatMap(([service, v]): App[] => {
    const home = isObj(v) ? opt(v.home) : undefined;
    if (!isObj(v) || home === undefined) return [];
    const held = claims.find((c) => c.stack === s.name && c.workspace === id && c.resource === service && c.url !== undefined);
    if (held?.url !== undefined) return [{ service, url: new URL(home, held.url).href }];
    const ep = isObj(v.ports) && int(v.ports.https) !== undefined ? 'https' : 'http';
    const at = (o: Json | undefined): number | undefined => (isObj(o) ? int(o[ep]) : undefined);
    const offset = at(v.workspacePorts);
    const port = portStart === undefined ? at(v.ports) : offset === undefined ? undefined : portStart + offset;
    return port === undefined ? [] : [{ service, url: new URL(home, `${ep}://localhost:${port}`).href }];
  });
}

export type PortClaim = { port: number; stack: string; workspace: string; resource: string; endpoint: string; pid: number; url?: string };

// <hub>/ports/<port>.json, written by Stackfork.Hosting for a pool endpoint a start used. A gone AppHost pid holds nothing.
export function portClaims(): PortClaim[] {
  const dir = path.join(hub, 'ports');
  if (!isDir(dir)) return [];
  return fs.readdirSync(dir).flatMap((f): PortClaim[] => {
    const port = /^(\d+)\.json$/.exec(f)?.[1];
    if (port === undefined) return [];
    let j: Json;
    try {
      j = JSON.parse(readText(path.join(dir, f))) as Json;
    } catch {
      return [];
    }
    const pid = isObj(j) ? int(j.pid) : undefined;
    if (!isObj(j) || pid === undefined || !alive(pid)) return [];
    const endpoint = text(j.endpoint);
    const url = endpoint === 'http' || endpoint === 'https' ? `${endpoint}://localhost:${port}` : undefined;
    return [{ port: Number(port), stack: text(j.stack), workspace: text(j.workspace), resource: text(j.resource), endpoint, pid, url }];
  });
}

export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return isCode(e, 'EPERM');
  }
}

// One past the largest workspacePorts offset; 10 for a stack without services.jsonc.
export function reserve(s: StackConfig): number {
  const file = path.join(s.stackDir, 'services.jsonc');
  if (!isFile(file)) return 10;
  const offsets = Object.values(services(s)).flatMap((v) => (isObj(v) && isObj(v.workspacePorts) ? Object.values(v.workspacePorts) : []))
    .map(int).filter((n) => n !== undefined);
  return offsets.length === 0 ? 0 : Math.max(...offsets) + 1;
}

export function fail(message: string, code?: string): never {
  throw new Fail(message, code);
}

export function expand(p: string): string {
  return p === '~' ? home : p.startsWith('~/') || p.startsWith('~\\') ? path.join(home, p.slice(2)) : p;
}

export function registry<T>(change: (reg: JsonObject) => T): T {
  fs.mkdirSync(hub, { recursive: true });
  return withLock(path.join(hub, 'registry.lock'), () => {
    const reg = readRegistry();
    const result = change(reg);
    writeJson(path.join(hub, 'registry.json'), reg);
    return result;
  });
}

export function readRegistry(): JsonObject {
  const file = path.join(hub, 'registry.json');
  const j = isFile(file) ? (JSON.parse(readText(file)) as Json) : null;
  return isObj(j) ? j : { workspaces: {} };
}

export function wss(reg: JsonObject): JsonObject {
  const w = reg.workspaces;
  return isObj(w) ? w : (reg.workspaces = {});
}

// Node has no exclusive open, so the lock is an O_EXCL file holding the owner's pid. One whose owner is gone is
// taken over, and so is one older than 30 s: owners hold it for milliseconds, and a dead owner's pid may be reused.
function withLock<T>(file: string, fn: () => T): T {
  for (const until = Date.now() + 10_000; ; sleep(100)) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: 'wx' });
      break;
    } catch (e) {
      if (!isCode(e, 'EEXIST')) throw e;
      if (stale(file)) {
        fs.rmSync(file, { force: true });
        continue;
      }
      if (Date.now() >= until) throw new Fail(`${file} is held by another stackfork; try again`);
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(file, { force: true });
  }
}

// ponytail: two runs that find the same stale lock at once can both take it; it needs a crashed owner first.
export function stale(file: string): boolean {
  try {
    const age = Date.now() - fs.statSync(file).mtimeMs;
    const pid = Number(fs.readFileSync(file, 'utf8'));
    // No pid: an owner between create and write, or an empty file left behind.
    if (!Number.isInteger(pid) || pid <= 0) return age > 10_000;
    if (age > 30_000) return true;
    process.kill(pid, 0);
    return false;
  } catch (e) {
    return isCode(e, 'ESRCH', 'ENOENT');
  }
}

// Whatever the stack's pattern: the id is a folder name and goes unquoted into hook commands.
export const safeId = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function isId(s: string): boolean {
  return s !== 'main' && safeId.test(s) && s.length <= P().idMax && P().idPattern.test(s);
}

// By each value's folder, whatever the key: older files key repos by a repo key.
export function loadWs(id: string): Ws | undefined {
  const root = path.join(P().workspaces, id);
  const file = path.join(root, 'workspace.json');
  if (!isFile(file)) return undefined;
  const j = JSON.parse(readText(file)) as Json;
  if (!isObj(j)) throw new Fail(`${file} is not a JSON object`);
  const repos = Object.values(isObj(j.repos) ? j.repos : {})
    .map((v) => ({ folder: text(isObj(v) ? v.folder : undefined), base: text(isObj(v) ? v.base : undefined) }))
    .filter((r) => r.folder !== '' && r.folder === path.basename(r.folder));
  const portStart = portStartOf(id) ?? fail(`no port window for ${id} in ${path.join(hub, 'registry.json')}`);
  return { id, root, portStart, repos };
}

export function portStartOf(id: string): number | undefined {
  const e = wss(readRegistry())[id];
  const p = isObj(e) ? int(e.portStart) : undefined;
  if (p !== undefined) return p;
  const file = path.join(runDir, id, P().appHostRel, 'appsettings.Workspace.json');
  const j = isFile(file) ? (JSON.parse(readText(file)) as Json) : undefined;
  return isObj(j) && isObj(j.Workspace) ? int(j.Workspace.PortStart) : undefined;
}

// Also makes the workspace's stack the current one.
export function wsAt(p: string): Ws | undefined {
  for (const { name, workspaces: dir } of loadedStacks()) {
    if (!isUnder(p, dir)) continue;
    // Sliced, not path.relative: the path may differ from the stack's in case.
    const id = path.resolve(p).slice(path.resolve(dir).length + 1).split(win ? /[\\/]/ : '/')[0]!;
    useStack(stackOfWs(id, name));
    return isId(id) ? loadWs(id) : undefined;
  }
  return undefined;
}

export function workspacesAt(p: string): string | undefined {
  return loadedStacks().map((s) => s.workspaces).find((d) => samePath(p, d) || isUnder(p, d));
}

export function mainCheckout(r: Repo | string): string {
  return path.join(P().root, typeof r === 'string' ? r : r.folder);
}
