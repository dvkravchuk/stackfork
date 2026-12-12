import fs from 'node:fs';
import path from 'node:path';
import { claudeSessions, openClaude, repointHooks, writeClaudeSettings } from './agent.js';
import { isOn, moduleNamed, needModule } from './modules.js';
import {
  apps, appHostsDir, configFile, portClaims, Fail, hub, fail, interrupted, isId, loadWs, machine, mainCheckout, nameEq, nameKey, Opts, P, portStartOf, ports, readRegistry, registry, reserve, runDir,
  repoPathKeys, safeId, selection, services, snapshotSkip, usesContainers, entryStack, loadedStacks, stackDef, stackNamed, stackOfWs, stacks, state, useStack, win, workspacesAt, wsAt, wss,
  type App, type Repo, type Result, type Running, type Stack, type Ws,
} from './core.js';
import { child, localSettings, toolChecks } from './ext.js';
import { cloudDir, ensureMainAppHost, writeAppHost, writeCloudWorkspace } from './apphost.js';
import { cloudName, isCloud } from './cloud.js';
import { spawn } from 'node:child_process';
import { chosenOf, readChosen, targetsFile, usesOf } from './targets.js';
import { hash, hasJson, int, isObj, jsonFrom, jsonLine, log, objs, opt, out, progress, readText, say, strArr, text, warn, writeJson, type Json, type JsonObject } from './output.js';
import { deleteDir, envVar, firstLine, git, isDir, isFile, isUnder, killTree, must, now, onPath, openUrl, run, samePath, sh, spawnLines, tryRun } from './proc.js';

export async function newCmd(o: Opts): Promise<Result> {
  if (o.pos.length !== 1) throw new Fail('usage: stackfork new <id> [--base <Folder>=<branch>]...', 'usage');
  const id = checkId(o.pos[0]!);
  const ws = path.join(P().workspaces, id);
  if (fs.existsSync(ws)) throw new Fail(`${ws} already exists`, 'exists');

  const bases = new Map(P().repos.map((r) => [r.folder, r.base]));
  for (const b of o.all('--base')) {
    const eq = b.indexOf('=');
    if (eq < 0 || eq === b.length - 1) throw new Fail(`--base takes <Folder>=<branch>, got '${b}'`, 'usage');
    bases.set(findRepo(b.slice(0, eq)).folder, b.slice(eq + 1));
  }
  for (const r of P().repos) {
    const main = mainCheckout(r);
    if (!fs.existsSync(path.join(main, '.git'))) throw new Fail(`${main} is not a git checkout`, 'bad-stack');
  }

  // Tools only: the network checks are doctor's, and new doesn't wait for a VPN.
  const missing = (await Promise.all(toolChecks(P()))).filter(([ok]) => !ok);
  for (const [, what] of missing) warn('tool-missing', what, `FAIL  ${what}`);
  if (missing.length > 0) say('doctor found problems; creating the workspace anyway');

  const added: { main: string; wt: string }[] = [];
  let registered = false;
  let createdDir = false;
  let record: JsonObject;
  state.deferred = true;
  try {
    const port = registry((reg) => allocate(reg, id, ws));
    registered = true;
    fs.mkdirSync(path.join(ws, 'repos'), { recursive: true });
    createdDir = true;
    const portEnd = port + ports().windowSize - 1;
    progress('ports', 'done', { id, portStart: port, portEnd }, `${id}: ports ${port}-${portEnd}`);

    progress('fetch', 'start', { repos: P().repos.map((r) => r.folder) }, `fetching ${P().repos.length} repos`);
    // allSettled: every fetch ends before a failure rolls back.
    const fetched = await Promise.allSettled(P().repos.map((r) => git(mainCheckout(r), 'fetch', 'origin', bases.get(r.folder)!)));
    const failed = fetched.find((f) => f.status === 'rejected');
    if (failed) throw failed.reason;
    progress('fetch', 'done');

    for (const r of P().repos) {
      const main = mainCheckout(r);
      const wt = path.join(ws, 'repos', r.folder);
      const base = bases.get(r.folder)!;
      progress('worktree', 'start', { repo: r.folder, base }, `${r.folder}: worktree at origin/${base}`);
      if (win) await git(main, 'config', 'core.longpaths', 'true');
      added.push({ main, wt });
      await git(main, 'worktree', 'add', '--detach', wt, `origin/${base}`);
      for (const c of r.copy) {
        const src = path.join(main, c);
        if (fs.existsSync(src)) await copyFrom(src, path.join(wt, c));
        else warn('not-found', `${r.folder}: '${c}' from the stack's copy list is not in ${main}, so it was not copied`);
      }
      progress('worktree', 'done', { repo: r.folder });
      if (r.setup.length > 0) {
        progress('setup', 'start', { repo: r.folder });
        await runCommands(`${r.folder} setup`, r.setup, wt, id, ws, port);
        progress('setup', 'done', { repo: r.folder });
      }
    }

    if (machine().agent === 'claude') writeClaudeSettings(id, ws);
    writeJson(path.join(ws, `${id}.code-workspace`), {
      folders: [{ name: id, path: '.' }, ...P().repos.map((r) => ({ path: `repos/${r.folder}` }))],
    });
    const repos: JsonObject = {};
    for (const r of P().repos) repos[r.folder] = { folder: r.folder, base: bases.get(r.folder)!, path: `repos/${r.folder}` };
    record = { id, created: now(), root: ws, stack: path.join(runDir, id), repos };
    writeJson(path.join(ws, 'workspace.json'), record);
    record = { ...record, portStart: port, portEnd };
  } catch (e) {
    state.interrupted = false;
    if (out.json) progress('rollback', 'start', { id });
    else console.error(`stackfork: new ${id} failed; rolling back`);
    for (const { main, wt } of added) await tryRun('git', ['-C', main, 'worktree', 'remove', '--force', wt]);
    if (createdDir) {
      try {
        deleteDir(ws);
      } catch (d) {
        warn('rollback-failed', `could not delete ${ws}: ${(d as Error).message}`, `stackfork: could not delete ${ws}: ${(d as Error).message}`, true);
      }
    }
    if (registered) registry((reg) => delete wss(reg)[id]);
    throw e;
  } finally {
    state.deferred = false;
  }

  say(`created ${ws}`);
  say(`next: stackfork up ${id}, stackfork open ${id}`);
  return { data: record };
}

function allocate(reg: JsonObject, id: string, root: string): number {
  const all = wss(reg);
  if (Object.hasOwn(all, id)) throw new Fail(`workspace ${id} is already registered (stackfork gc drops entries whose folder is gone)`, 'exists');
  const taken = new Set(Object.values(all).map((v) => int(field(v, 'portStart'))));
  const { start, windowSize, maxWindows } = ports();
  let window = -1;
  for (let k = 0; k < maxWindows; k++) {
    if (!taken.has(start + k * windowSize)) {
      window = k;
      break;
    }
  }
  if (window < 0) throw new Fail(`all ${maxWindows} port windows are taken`);
  const port = start + window * windowSize;
  all[id] = { stack: P().name, root, portStart: port, created: now() };
  return port;
}

// cp would put a folder inside an existing dst, so an existing one is merged by the plain copy.
async function copyFrom(src: string, dst: string): Promise<void> {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const cow = process.platform === 'darwin' ? ['-c', '-R'] : process.platform === 'linux' ? ['-R', '--reflink=auto'] : undefined;
  if (cow && !fs.existsSync(dst)) {
    if ((await tryRun('cp', [...cow, src, dst])).code === 0) return;
    if (state.interrupted) throw interrupted();
    fs.rmSync(dst, { recursive: true, force: true });
  }
  fs.cpSync(src, dst, { recursive: true, verbatimSymlinks: true });
}

// Every stack's main is named 'main' in aspire ps; `of` tells them apart.
export const runs = (stack: Stack) => (r: Running) => r.stack === stack.name && (stack.ws !== undefined || r.of === P().name);

// A dry run writes nothing, main's generated AppHost included.
// In a cloud session there are no workspaces: up and down are main's, with or without "main".
const upDownStack = (o: Opts): Stack => {
  const id = o.pos[0] ?? envVar('WS');
  if (isCloud()) {
    if (id !== undefined && id !== 'main') fail(`no workspace '${id}' in a cloud session: the stack runs as main (stackfork up)`, 'cloud');
    return mainStack(!o.has('--dry-run'));
  }
  return id === 'main' ? mainStack(!o.has('--dry-run')) : wsStack(requireWs(o.pos[0]));
};

const psFailed = "'aspire ps' failed; check the aspire CLI (stackfork doctor)";

// main runs from the stack folder on its own ports: no snapshot, not --isolated.
export async function up(o: Opts): Promise<Result> {
  const stack = upDownStack(o);
  const w = stack.ws;
  if (planned(o)) {
    const shown = planResult(await upPlan(stack), o);
    if (shown) return shown;
  }
  if (w) repointHooks(w.root, w.id);
  const all = (await ps()) ?? fail(psFailed, 'aspire-failed');
  const running = all.find(runs(stack));
  if (running) {
    say(`${stack.name} is already running (stackfork down ${stack.name} first to pick up ${P().title} changes)`);
    return links(stack, running.dashboard, false);
  }
  if (w) writeSnapshot(w, stack);
  const cloud = isCloud() ? await cloudPrepare() : undefined;

  progress('aspire-start', 'start');
  // STACKFORK_STACK reaches the AppHost's hooks; STACKFORK_TARGETS is main's only source of its chosen targets.
  // STACKFORK_WORKSPACE is a cloud session's file only; elsewhere it is cleared, so one left in a shell changes nothing.
  must(await run('aspire', startArgs(stack), {
    inherit: true,
    env: {
      STACKFORK_STACK: P().name, STACKFORK_TARGETS: targetsFile(w?.id ?? 'main'), STACKFORK_WORKSPACE: cloud ?? null,
      ...(cloud === undefined ? {} : { ASPIRE_ALLOW_UNSECURED_TRANSPORT: 'true' }),
    },
  }), 'aspire start', 'aspire-failed');
  progress('aspire-start', 'done');
  progress('wait-dashboard', 'start');
  const started = await listed(stack, 10_000);
  if (started) {
    progress('wait-dashboard', 'done', { dashboardUrl: started.dashboard ?? null });
    return links(stack, started.dashboard, true);
  }
  warn('not-listed', "started, but 'aspire ps' doesn't list it yet (stackfork ls)", "started, but 'aspire ps' doesn't list it yet (stackfork ls)");
  return { data: { id: stack.name, started: true, dashboardUrl: null, apps: stackApps(stack) } };
}

// aspire ps --follow prints a line per running AppHost at once and on each change; if it dies, plain aspire ps is polled.
function listed(stack: Stack, ms: number): Promise<Running | undefined> {
  return new Promise((resolve) => {
    let ended = false;
    let polling = false;
    const end = (found?: Running): void => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      if (follower.exitCode === null && follower.signalCode === null) killTree(follower);
      resolve(found);
    };
    const follower = spawnLines('aspire', ['ps', '--format', 'Json', '--follow', '--non-interactive', '--nologo'], (line) => {
      const j = jsonLine(line);
      const r = j && toRunning(j);
      if (r && runs(stack)(r)) end(r);
    });
    const poll = async (): Promise<void> => {
      if (polling) return;
      polling = true;
      while (!ended) {
        const r = (await aspirePs())?.find(runs(stack));
        if (r) return end(r);
        await new Promise((next) => setTimeout(next, 1000));
      }
    };
    follower.on('error', poll).on('close', poll);
    const timer = setTimeout(end, ms);
  });
}

const startArgs = (stack: Stack): string[] => ['start', ...(stack.ws ? ['--isolated'] : []), ...appHostArgs(stack.appHost)];

function needStackFiles(): void {
  if (!isDir(P().stackDir)) throw new Fail(`${P().stackDir} not found`, 'bad-stack');
  if (!isFile(P().secretsFile)) throw new Fail(`${P().secretsFile} not found`, 'bad-stack');
}

function writeSnapshot(w: Ws, stack: Stack): void {
  needStackFiles();
  const snapshot = path.join(runDir, w.id);
  progress('mirror', 'start', { snapshot });
  const { copied, removed } = mirror(P().stackDir, snapshot, ['hooks.done', ...(P().appHostGenerated ? [P().appHostRel] : []), ...P().snapshotSkip]);
  progress('mirror', 'done', { snapshot, copied, removed }, `snapshot ${snapshot}: ${copied} copied, ${removed} removed`);
  if (P().appHostGenerated) writeAppHost(stack.appHost, P());
  writeJson(path.join(stack.appHost, 'appsettings.Workspace.json'), {
    Workspace: {
      Contract: 3,
      Name: w.id,
      PortStart: w.portStart,
      ReposRoot: path.join(w.root, 'repos'),
      Secrets: P().secretsFile,
      Personal: P().personalFile,
      Targets: targetsFile(w.id),
    },
    ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE: `${w.portStart + reserve(P())}-${w.portStart + ports().windowSize - 1}`,
  });
}

export async function down(o: Opts): Promise<Result> {
  const stack = upDownStack(o);
  if (o.has('--keep') && !isCloud()) fail('--keep is for a cloud session: elsewhere down never runs rm hooks (stackfork rm does)', 'usage');
  const all = await ps();
  if (planned(o)) {
    const shown = planResult(downPlan(stack, all, o.has('--keep')), o);
    if (shown) return shown;
  }
  if (all && !all.some(runs(stack))) {
    say(`${stack.name} is not running`);
    const cleaned = isCloud() && !o.has('--keep') ? await cloudRmHooks() : undefined;
    return { data: { id: stack.name, wasRunning: false, aspireExit: null, ...(cleaned === undefined ? {} : { rmHooks: cleaned }) } };
  }
  progress('aspire-stop', 'start');
  const code = (await run('aspire', ['stop', ...appHostArgs(stack.appHost)], { inherit: true })).code;
  progress('aspire-stop', 'done', { aspireExit: code });
  // A cloud container just disappears and nobody runs rm: what an up hook made under the session's name on a shared
  // system is cleaned up here, unless --keep.
  const cleaned = isCloud() && !o.has('--keep') && code === 0 ? await cloudRmHooks() : undefined;
  return { data: { id: stack.name, wasRunning: all ? true : null, aspireExit: code, ...(cleaned === undefined ? {} : { rmHooks: cleaned }) }, exit: code === 0 ? 0 : 1 };
}

// The main checkouts a cloud session lacks. A repo with "remote" whose clone has the remote's name gets a link under
// its folder name, so the stack finds it where stack.jsonc says.
export function missingRepos(link = false): string[] {
  return P().repos.flatMap((r) => {
    const dir = mainCheckout(r);
    if (isDir(dir)) return [];
    const clone = r.remote === undefined ? undefined : path.join(P().root, r.remote.split('/')[1]!);
    if (clone !== undefined && isDir(clone)) {
      if (link) fs.symlinkSync(clone, dir, 'dir');
      return [];
    }
    return [r.remote === undefined ? r.folder : `${r.folder} (${r.remote})`];
  });
}

// Before a cloud start: every clone there, Docker's daemon up when a service is a container, the workspace file written.
async function cloudPrepare(): Promise<string> {
  const missing = missingRepos(true);
  if (missing.length > 0) {
    fail(`not cloned in this session: ${missing.join(', ')}; add those repositories to the session (expected under ${P().root})`, 'missing-repos');
  }
  if (usesContainers(P())) await startDocker();
  return writeCloudWorkspace(P());
}

// Cloud images have docker but don't start its daemon. A failure only warns: only container services need it.
async function startDocker(): Promise<void> {
  if ((await tryRun('docker', ['info'], { timeoutMs: 15_000 })).code === 0) return;
  if (!onPath('dockerd')) {
    warn('docker-missing', 'a service is a container, but there is no docker daemon (dockerd) here; container services will not start');
    return;
  }
  progress('dockerd', 'start');
  const logFile = path.join(hub, 'cloud', 'dockerd.log');
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const log = fs.openSync(logFile, 'a');
  spawn('dockerd', [], { detached: true, stdio: ['ignore', log, log] }).unref();
  for (const until = Date.now() + 30_000; Date.now() < until; await new Promise((r) => setTimeout(r, 1000))) {
    if ((await tryRun('docker', ['info'], { timeoutMs: 5_000 })).code === 0) {
      progress('dockerd', 'done');
      return;
    }
  }
  warn('docker-failed', `dockerd did not come up in 30 s (${logFile}); container services will not start`);
}

async function cloudRmHooks(): Promise<JsonObject[]> {
  const file = path.join(cloudDir(P()), 'hooks.done');
  const done = isFile(file) ? readText(file).split(/\r?\n/) : [];
  const hooks = P().rmHooks.filter((h) => done.includes(h.when));
  if (hooks.length === 0) return [];
  progress('rm-hooks', 'start', { id: 'main' });
  const ok = await runCommands('rm hook', hooks.map((h) => h.rm), P().root, cloudName(), P().root, undefined);
  progress('rm-hooks', 'done', { id: 'main' });
  if (ok) fs.rmSync(file, { force: true });
  return hooks.map((h) => ({ when: h.when, rm: h.rm }));
}

type Plan = { command: string; id: string; force: boolean; effects: JsonObject[]; problems: JsonObject[]; notes: JsonObject[] };

const planned = (o: Opts): boolean => o.has('--dry-run') || o.one('--expect') !== undefined;

// A dry run prints the plan; --expect runs only the plan that was shown. The dashboard URL is no part of the plan.
function planResult(p: Plan, o: Opts): Result | undefined {
  const plan = hash(JSON.stringify({ command: p.command, id: p.id, force: p.force, effects: p.effects, problems: p.problems }, (k, v: unknown) => (k === 'dashboardUrl' ? undefined : v)));
  const expect = o.one('--expect');
  if (expect !== undefined && expect !== plan) fail(`plan changed since it was shown (now ${plan}); run sfk ${p.command} ${p.id} --dry-run again`, 'changed');
  if (!o.has('--dry-run')) return undefined;
  const blocked = p.problems.length > 0 && !p.force;
  say(`${p.command} ${p.id} --dry-run:`);
  for (const e of p.effects) say(`  ${text(e.step).padEnd(16)}${text(e.text)}`);
  for (const x of p.problems) say(`  ${(blocked ? 'blocked' : 'lost').padEnd(16)}${text(x.text)}`);
  for (const n of p.notes) say(`  ${'note'.padEnd(16)}${text(n.text)}`);
  if (blocked) say('blocked: --force removes it anyway');
  say(`plan ${plan}`);
  return { data: { command: p.command, id: p.id, dryRun: true, plan, blocked, effects: p.effects, problems: p.problems, notes: p.notes }, exit: blocked ? 1 : 0 };
}

const windowOf = (portStart: number | undefined): JsonObject =>
  ({ portStart: portStart ?? null, portEnd: portStart === undefined ? null : portStart + ports().windowSize - 1 });

async function upPlan(stack: Stack): Promise<Plan> {
  const w = stack.ws;
  const effects: JsonObject[] = [];
  const settings = w && path.join(w.root, '.claude', 'settings.local.json');
  if (w && repointHooks(w.root, w.id, false)) effects.push({ step: 'claude-settings', file: settings!, text: `points the hooks and denies in ${settings} at this stackfork` });
  const running = ((await ps()) ?? fail(psFailed, 'aspire-failed')).find(runs(stack));
  const plan = (more: JsonObject[]): Plan => ({ command: 'up', id: stack.name, force: false, effects: [...effects, ...more], problems: [], notes: [] });
  if (running) return plan([{ step: 'noop', dashboardUrl: running.dashboard ?? null, text: `${stack.name} is already running` }]);
  if (w) {
    needStackFiles();
    const snapshot = path.join(runDir, w.id);
    const first = !isDir(snapshot);
    effects.push({ step: 'mirror', snapshot, first, text: `${first ? 'copies the stack to' : 'refreshes'} the snapshot ${snapshot}` });
  }
  const window = windowOf(w?.portStart);
  effects.push({ step: 'ports', ...window, apps: stackApps(stack), text: w ? `ports ${text(window.portStart)}-${text(window.portEnd)}` : 'the usual ports' });
  const svcs = Object.entries(services(P()));
  // cloud.skip: services that don't start in a cloud session (the AppHost makes them explicit-start).
  const skipped = isCloud() ? P().cloud.skip : [];
  const autoStart = svcs.filter(([name, v]) => isObj(v) && child(v, 'autoStart') === true && !skipped.includes(name)).map(([name]) => name);
  if (isCloud()) {
    const missing = missingRepos();
    effects.push({ step: 'cloud', name: cloudName(), missing, skipped, text: `a cloud session: main named ${cloudName()}${missing.length > 0 ? `; not cloned: ${missing.join(', ')}` : ''}${skipped.length > 0 ? `; not started: ${skipped.join(', ')}` : ''}` });
  }
  effects.push({
    step: 'aspire-start', cmd: ['aspire', ...startArgs(stack)].join(' '), services: svcs.length, autoStart,
    text: `starts the AppHost: ${svcs.length} services, ${autoStart.length === 0 ? 'none' : autoStart.join(', ')} at once`,
  });
  const hooks = upHooks(w?.id ?? 'main', autoStart);
  const runsAt = (h: JsonObject): string => (strArr(h.atStart).length > 0 ? `at start, for ${strArr(h.atStart).join(', ')}`
    : strArr(h.services).length > 0 ? `when ${strArr(h.services).join(' or ')} starts` : 'no service');
  if (hooks.length > 0) effects.push({ step: 'hooks', hooks, text: hooks.map((h) => `${text(h.when)} (${runsAt(h)}): ${text(h.up)}`).join('; ') });
  return plan([]);
}

// The services each hook will start for: those whose dependency starts on the hook's target (StackHooks.cs). A hook runs
// before such a service starts, so at up only for the autoStart ones. Commands stay templates: {cfg:} would expand to secrets.
function upHooks(id: string, autoStart: string[]): JsonObject[] {
  const uses = usesOf(P().stackDir);
  const chosen = readChosen(id);
  return P().upHooks.map((h) => {
    const [dep, target] = h.when.split('=');
    const services = uses.filter((u) => u.dep === dep && (chosenOf(chosen, u) ?? u.default) === target).map((u) => u.service);
    return { when: h.when, up: h.up, services, atStart: services.filter((x) => autoStart.includes(x)) };
  });
}

function downPlan(stack: Stack, all: Running[] | undefined, keep = false): Plan {
  const running = all === undefined ? null : all.some(runs(stack));
  const window = windowOf(stack.ws?.portStart);
  const effects: JsonObject[] = running === false ? [{ step: 'noop', text: `${stack.name} is not running` }] : [{
    step: 'aspire-stop', cmd: ['aspire', 'stop', ...appHostArgs(stack.appHost)].join(' '), running, ...window,
    text: `stops ${stack.name}${stack.ws ? `, frees ports ${text(window.portStart)}-${text(window.portEnd)}` : ''}${running === null ? " (aspire ps failed, so it may not be running)" : ''}`,
  }];
  const notes = stack.ws ? doneRmHooks(stack.ws.id).map((h) => ({ ...h, text: `what "${h.when}" made stays until sfk rm ${stack.name}` })) : [];
  if (isCloud()) {
    const file = path.join(cloudDir(P()), 'hooks.done');
    const done = isFile(file) ? readText(file).split(/\r?\n/) : [];
    for (const h of P().rmHooks.filter((x) => done.includes(x.when))) {
      if (keep) notes.push({ ...h, text: `what "${h.when}" made stays (--keep)` });
      else effects.push({ step: 'rm-hook', when: h.when, rm: h.rm, text: `runs the rm of "${h.when}": ${h.rm}` });
    }
  }
  return { command: 'down', id: stack.name, force: false, effects, problems: [], notes };
}

function links(stack: Stack, dashboard: string | undefined, started: boolean): Result {
  if (dashboard !== undefined) say(`dashboard  ${dashboard}`);
  const all = stackApps(stack);
  for (const a of all) say(`app        ${appLine(a)}`);
  return { data: { id: stack.name, started, dashboardUrl: dashboard ?? null, apps: all } };
}

function appLine(a: App): string {
  return `${a.url} (${a.service})`;
}

function stackApps(stack: Stack): App[] {
  return apps(P(), stack.ws?.portStart, stack.ws?.id);
}

function pickApps(all: App[], service: string | undefined, where: string): App[] {
  if (all.length === 0) throw new Fail(`${where} has no apps (no service in ${path.join(P().stackDir, 'services.jsonc')} has "home")`, 'not-found');
  if (service === undefined) return all;
  const one = all.find((a) => a.service === service);
  if (one === undefined) throw new Fail(`no app '${service}' in ${where} (apps: ${all.map((a) => a.service).join(', ')})`, 'usage');
  return [one];
}

function mirror(src: string, dst: string, skipPaths: string[]): { copied: number; removed: number } {
  let copied = 0;
  let removed = 0;
  const skipped = new Set(skipPaths.map((p) => nameKey(path.normalize(p).replace(/[\\/]+$/, ''))));
  const walk = (from: string, to: string, rel: string): void => {
    const skip = (name: string) => snapshotSkip.some((s) => nameEq(s, name)) || skipped.has(nameKey(path.join(rel, name)));
    fs.mkdirSync(to, { recursive: true });
    const names = new Set<string>();
    for (const name of fs.readdirSync(from)) {
      if (skip(name)) continue;
      names.add(nameKey(name));
      const entry = path.join(from, name);
      const target = path.join(to, name);
      if (isDir(entry)) {
        if (isFile(target)) fs.rmSync(target);
        walk(entry, target, path.join(rel, name));
        continue;
      }
      if (isDir(target)) deleteDir(target);
      const have = fs.statSync(target, { throwIfNoEntry: false });
      const want = fs.statSync(entry);
      // To the millisecond: utimes below sets no finer time than that.
      if (have?.isFile() && have.size === want.size && Math.floor(have.mtimeMs) === Math.floor(want.mtimeMs)) continue;
      fs.copyFileSync(entry, target);
      fs.utimesSync(target, want.atime, want.mtime);
      copied++;
    }
    for (const name of fs.readdirSync(to)) {
      if (skip(name) || names.has(nameKey(name))) continue;
      const entry = path.join(to, name);
      if (isDir(entry)) deleteDir(entry);
      else fs.rmSync(entry);
      removed++;
    }
  };
  walk(src, dst, '');
  return { copied, removed };
}

export async function ls(o: Opts): Promise<Result> {
  if (o.has('--follow')) {
    if (o.pos.length > 0 || o.has('--running') || o.has('--fresh') || o.has('--git') || o.one('--diff') !== undefined || o.one('--stack') !== undefined) throw new Fail('usage: stackfork ls --follow [--json]', 'usage');
    return (await import('./live.js')).follow();
  }
  if (o.pos.length === 1 && o.has('--git')) throw new Fail('usage: stackfork ls <id|main> [--fresh] [--json] (--git is for the list)', 'usage');
  const diff = o.one('--diff');
  if (diff !== undefined) {
    if (o.pos.length !== 1 || o.has('--running') || o.has('--fresh')) throw new Fail('usage: stackfork ls <id|main> --diff <Folder> [--json]', 'usage');
    return repoDiff(o.pos[0]!, diff);
  }
  const live = o.has('--fresh') ? undefined : (await import('./live.js')).liveNow();
  if (o.pos.length === 1) return lsStack(o.pos[0]!, live);
  const only = o.one('--stack');
  const name = only === undefined ? undefined : stackNamed(only);
  const rows = live === undefined ? await lsRows(name) : objs(live.rows).filter((r) => name === undefined || r.stack === name);
  const running = o.has('--running') ? rows.filter((r) => text(r.state) !== 'stopped') : rows;
  const shown = o.has('--git') ? await withRepos(running) : running;

  const stackWidth = stacks().size > 1 ? Math.max(5, ...shown.map((r) => text(r.stack).length)) : 0;
  if (!out.json) for (const r of shown) {
    const id = text(r.id);
    let head = `${id.padEnd(24)} ${text(r.state).padEnd(8)}`;
    if (stackWidth > 0) head += ` ${text(r.stack).padEnd(stackWidth)}`;
    if (id === 'main') head += '  main ports';
    else if (r.portStart !== null) head += `  ports ${text(r.portStart)}-${text(r.portEnd)}`;
    console.log(head.trimEnd());
    for (const a of objs(r.apps)) lsField('app', appLine({ service: text(a.service), url: text(a.url) }));
    lsField('dashboard', opt(r.dashboardUrl));
    lsField('branches', Object.entries(isObj(r.branches) ? r.branches : {}).map(([k, v]) => `${k} ${text(v)}`).join(', '));
    for (const g of objs(r.repos)) lsField('repo', `${text(g.folder)}  ${opt(g.branch) ?? 'detached'}  ${repoLine(g)}`);
  }
  return { data: shown };
}

function repoLine(g: JsonObject): string {
  if (g.error !== undefined) return text(g.error);
  const n = (v: Json | undefined, what: string) => (typeof v === 'number' && v > 0 ? `${v} ${what}` : '');
  return [n(g.changed, 'changed'), n(g.unpushed, 'unpushed'), n(g.ahead, 'ahead'), n(g.behind, 'behind')].filter((x) => x !== '').join(' · ') || 'clean';
}

type RepoDir = { folder: string; base: string; dir: string; gitDir: string };

// Sync: useStack() switches the global P(), so a row's repos are collected before any await.
function rowRepos(r: JsonObject): RepoDir[] | null {
  const id = text(r.id);
  if (r.stack === null || r.state === 'orphan' || r.state === 'unknown') return null;
  useStack(text(r.stack));
  const gitDir = (folder: string) => path.join(mainCheckout(folder), '.git');
  if (id === 'main') return P().repos.map((x) => ({ folder: x.folder, base: x.base, dir: mainCheckout(x), gitDir: gitDir(x.folder) }));
  const w = isId(id) ? loadWs(id) : undefined;
  return (w?.repos ?? []).map((x) => ({ folder: x.folder, base: x.base, dir: path.join(w!.root, 'repos', x.folder), gitDir: gitDir(x.folder) }));
}

// ponytail: runs git on every ls --git (well under 1 s for 7 workspaces on a Mac); a watcher cache if Windows makes it slow.
async function withRepos(rows: JsonObject[]): Promise<JsonObject[]> {
  const lists = rows.map(rowRepos);
  const all = lists.flatMap((l) => l ?? []);
  const done: JsonObject[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(8, all.length) }, async () => {
    while (next < all.length) {
      const i = next++;
      done[i] = await repoStatus(all[i]!);
    }
  }));
  let k = 0;
  return rows.map((r, i) => ({ ...r, repos: lists[i] === null ? null : lists[i]!.map(() => done[k++]!) }));
}

function lastFetch(gitDir: string): string | null {
  let wts: string[] = [];
  try {
    wts = fs.readdirSync(path.join(gitDir, 'worktrees')).map((w) => path.join(gitDir, 'worktrees', w));
  } catch {}
  let newest = 0;
  for (const d of [gitDir, ...wts]) {
    try {
      newest = Math.max(newest, fs.statSync(path.join(d, 'FETCH_HEAD')).mtimeMs);
    } catch {}
  }
  return newest ? new Date(newest).toISOString() : null;
}

async function repoStatus(r: RepoDir): Promise<JsonObject> {
  const o: JsonObject = { folder: r.folder, base: r.base, path: r.dir, branch: null, ahead: null, behind: null, changed: 0, unpushed: null, lastCommit: null, fetchedAt: null };
  if (!isDir(r.dir)) return { ...o, error: 'missing' };
  if (!fs.existsSync(path.join(r.dir, '.git'))) return { ...o, error: 'not a git worktree' };
  const g = (...args: string[]) => tryRun('git', ['--no-optional-locks', '-C', r.dir, ...args]);
  const [status, ab, unpushed, last] = await Promise.all([
    g('status', '--porcelain=v2', '--branch', '--ignore-submodules=none'),
    g('rev-list', '--left-right', '--count', `origin/${r.base}...HEAD`),
    g('rev-list', '--count', 'HEAD', '--not', '--remotes'),
    g('log', '-1', '--format=%h%x00%s%x00%cI'),
  ]);
  if (status.code !== 0) return { ...o, error: firstLine(status.err) || `git status exited ${status.code}` };
  const lines = status.out.split('\n').filter((l) => l !== '');
  const head = lines.find((l) => l.startsWith('# branch.head '))?.slice('# branch.head '.length);
  o.branch = head === undefined || head === '(detached)' ? null : head;
  o.changed = lines.filter((l) => !l.startsWith('#')).length;
  const [behind, ahead] = ab.code === 0 ? ab.out.trim().split(/\s+/).map(Number) : [];
  o.behind = behind ?? null;
  o.ahead = ahead ?? null;
  o.unpushed = unpushed.code === 0 ? Number(unpushed.out.trim()) : null;
  const [sha, subject, at] = last.code === 0 ? last.out.trim().split('\0') : [];
  o.lastCommit = sha ? { sha, subject: subject ?? '', at: at ?? '' } : null;
  o.fetchedAt = lastFetch(r.gitDir);
  return o;
}

const patchMax = 200_000;

// A repo's changes against the point where it left origin/<base>: commits, uncommitted edits and untracked files.
async function repoDiff(which: string, folder: string): Promise<Result> {
  if (which !== 'main' && forWs(which) === undefined) fail(`no workspace '${which}'`, 'not-found');
  const r = rowRepos({ id: which, stack: P().name })!.find((x) => x.folder === folder) ?? fail(`no repo '${folder}' in ${which}`, 'not-found');
  if (!isDir(r.dir)) fail(`${r.dir} is missing`, 'not-found');
  const git = ['--no-optional-locks', '-c', 'core.quotePath=false', '-C', r.dir];
  const g = (...args: string[]) => tryRun('git', [...git, ...args]);
  const mb = await g('merge-base', `origin/${r.base}`, 'HEAD');
  if (mb.code !== 0) fail(`${folder}: no merge base with origin/${r.base} (${firstLine(mb.err) || `git exited ${mb.code}`})`, 'git-failed');
  const base = mb.out.trim();
  const d = ['diff', '--no-ext-diff', '--no-color', '--no-renames', base];
  const [num, names, untracked, patch] = await Promise.all([g(...d, '--numstat', '-z'), g(...d, '--name-status', '-z'),
    g('ls-files', '--others', '--exclude-standard', '-z'), tryRun('git', [...git, ...d], { done: (s) => s.length > patchMax })]);
  const bad = [num, names, untracked, patch].find((x) => x.code !== 0);
  if (bad) fail(`${folder}: ${firstLine(bad.err) || `git exited ${bad.code}`}`, 'git-failed');
  const z = (s: string) => s.split('\0').filter((x) => x !== '');
  const ns = z(names.out);
  const status = new Map(ns.flatMap((x, i) => (i % 2 === 0 ? [[ns[i + 1]!, x] as const] : [])));
  const files: JsonObject[] = z(num.out).map((l) => {
    const [a, b, ...p] = l.split('\t');
    const file = p.join('\t');
    return { path: file, status: status.get(file) ?? 'M', added: a === '-' ? null : Number(a), removed: b === '-' ? null : Number(b) };
  });
  for (const file of z(untracked.out)) files.push({ path: file, status: '?', added: null, removed: null });
  for (const f of files) say(`${text(f.status).padEnd(2)} ${`+${f.added ?? '-'} -${f.removed ?? '-'}`.padEnd(12)} ${text(f.path)}`);
  if (files.length === 0) say(`${folder}: no changes against origin/${r.base}`);
  return { data: { id: which, folder, base: r.base, path: r.dir, mergeBase: base, files, patch: patch.out.slice(0, patchMax), truncated: patch.out.length > patchMax } };
}

export async function lsRows(only: string | undefined): Promise<JsonObject[]> {
  let all = await ps();
  if (all === undefined) warn('aspire-failed', "'aspire ps' failed; every stack shows as stopped", "stackfork: 'aspire ps' failed; every stack shows as stopped", true);
  all ??= [];

  const names = only === undefined ? loadedStacks().map((s) => s.name) : [only];
  const rows: JsonObject[] = [];
  for (const name of names) {
    useStack(name);
    const main = all.find((r) => r.stack === 'main' && r.of === name);
    const repos = rowRepos({ id: 'main', stack: name })!;
    rows.push(row('main', name, stateOf(main), main, apps(P()), undefined, undefined, P().root, P().mainAppHost, await branches(repos)));
  }

  const reg = wss(readRegistry());
  for (const [id, entry] of Object.entries(reg).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const stack = entryStack(entry);
    // A removed or broken stack's workspaces still show.
    if (!names.includes(stack)) {
      if (only === undefined) rows.push(row(id, stack, 'unknown', undefined, [], undefined, undefined, opt(field(entry, 'root')), '', {}));
      continue;
    }
    const repos = rowRepos({ id, stack })!;
    const r = all.find((x) => x.stack === id);
    const port = int(field(entry, 'portStart'));
    rows.push(row(id, stack, stateOf(r), r, port === undefined ? [] : apps(P(), port, id), port,
      port === undefined ? undefined : port + ports().windowSize - 1,
      opt(field(entry, 'root')), wsAppHost(id), await branches(repos)));
  }
  if (only === undefined) {
    for (const r of all.filter((x) => x.stack !== 'main' && !Object.hasOwn(reg, x.stack))) {
      rows.push(row(r.stack, null, 'orphan', r, [], undefined, undefined, undefined, wsAppHost(r.stack), {}));
    }
  }
  return rows;
}

function stateOf(run: Running | undefined): string {
  return run === undefined ? 'stopped' : 'running';
}

function row(id: string, stack: string | null, state: string, run: Running | undefined, apps: App[], portStart: number | undefined,
  portEnd: number | undefined, root: string | undefined, appHost: string, branches: JsonObject): JsonObject {
  return {
    id,
    stack,
    state,
    dashboardUrl: run?.dashboard ?? null,
    apps,
    portStart: portStart ?? null,
    portEnd: portEnd ?? null,
    root: root ?? null,
    appHost,
    pid: run?.pid ?? null,
    branches,
  };
}

function lsField(name: string, value: string | undefined): void {
  if (value) console.log(`  ${name.padEnd(10)} ${value}`);
}

async function branches(repos: { folder: string; base: string; dir: string }[]): Promise<JsonObject> {
  const current = await Promise.all(repos.map((r) => currentBranch(r.dir)));
  const o: JsonObject = {};
  repos.forEach((r, i) => {
    const branch = current[i];
    if (branch !== undefined && branch !== r.base) o[r.folder] = branch;
  });
  return o;
}

async function currentBranch(dir: string): Promise<string | undefined> {
  if (!isDir(dir)) return undefined;
  const r = await tryRun('git', ['-C', dir, 'symbolic-ref', '-q', '--short', 'HEAD']);
  return r.code === 0 ? r.out.trim() : undefined;
}

// From live.json while it has the stack's resources: its watcher follows only running stacks, and main of one (mainStack).
async function lsStack(which: string, live: JsonObject | undefined): Promise<Result> {
  const stack = which === 'main' ? mainStack() : wsStack(forWs(which) ?? fail(`no workspace '${which}'`, 'not-found'));
  const row = live && (which !== 'main' || live.mainStack === P().name) ? objs(live.rows).find((r) => r.id === which && r.stack === P().name) : undefined;
  const cached = row && isObj(live!.resources) ? objs(live!.resources[which]) : [];
  const resources = cached.length > 0 ? cached : resourcesJson(await describe(stack), which);
  if (out.json) {
    const self = cached.length > 0 ? row! : (await lsRows(P().name)).find((r) => r.id === which) ?? {};
    return { data: { ...self, resources } };
  }
  const catalog = services(P());
  const width = (head: string, values: string[]): number => Math.max(head.length, ...values.map((v) => v.length));
  const check = (r: JsonObject): string => (isObj(catalog[text(r.name)]) ? opt(r.healthPath) ?? 'none' : '');
  const w = [width('RESOURCE', resources.map((r) => text(r.name))), width('STATE', resources.map((r) => text(r.state))), 9,
    width('REPO', resources.map((r) => text(r.repo))), width('CHECK', resources.map(check))];
  const cols = (...v: string[]): string => v.map((s, i) => s.padEnd(w[i] ?? 0)).join('  ').trimEnd();
  console.log(cols('RESOURCE', 'STATE', 'HEALTH', 'REPO', 'CHECK', 'URLS / TARGETS'));
  const held = portClaims().filter((c) => c.stack === P().name && c.workspace === which);
  for (const r of resources) {
    const pooled = held.find((c) => c.resource === text(r.name))?.url;
    const urls = [...new Set([pooled, ...objs(r.urls).map((u) => text(u.url))])].filter((u) => u !== undefined).join(' ');
    const targets = Object.entries(isObj(r.targets) ? r.targets : {}).map(([k, v]) => `${k}=${text(v)}`).join(' ');
    const flags = [r.otel === true ? 'otel' : '', r.sharedPorts === true ? 'shared-ports' : ''].filter((s) => s !== '').join(' ');
    console.log(cols(text(r.name), text(r.state), text(r.health), text(r.repo), check(r), [urls, targets, flags].filter((s) => s !== '').join('  ')));
  }
  return { data: null };
}

// The current stack's view of 'aspire describe' resources, as ls <id> shows them. A switch's default is the running
// snapshot's; its current is what the AppHost shows once the resource started or switched, else what it starts on.
export function resourcesJson(raw: JsonObject[], id: string): JsonObject[] {
  const catalog = services(P());
  const byRaw = new Map(raw.map((r) => [text(r.name), resName(r)]));
  let labels: { uses: ReturnType<typeof usesOf>; chosen: JsonObject } | undefined;
  const load = () => (labels ??= { uses: usesOf(id !== 'main' && isDir(path.join(runDir, id)) ? path.join(runDir, id) : P().stackDir), chosen: readChosen(id) });
  const label = (service: string, dep: string) => {
    const { uses, chosen } = load();
    const u = uses.find((x) => x.service.toLowerCase() === service.toLowerCase() && x.dep.toLowerCase() === dep.toLowerCase());
    return { default: u?.default ?? null, chosen: u ? chosenOf(chosen, u) : null };
  };
  return raw
    .map((r) => {
      const name = resName(r);
      const svc = catalog[name];
      const s = isObj(svc) ? svc : undefined;
      const uses = isObj(s?.uses) ? s.uses : {};
      const cmds = commandsOf(r.commands);
      const kv = new Map(props(r.properties));
      const parent = objs(r.relationships).find((x) => text(x.type) === 'Parent');
      return {
        name,
        type: opt(r.resourceType) ?? null,
        parent: (parent && byRaw.get(text(parent.resourceName))) ?? null,
        state: text(r.state),
        health: opt(r.healthStatus) || null,
        healthReason: Object.entries(isObj(r.healthReports) ? r.healthReports : {}).flatMap(([check, h]) =>
          isObj(h) && opt(h.status) && h.status !== 'Healthy' ? [opt(h.description) ?? opt(h.exceptionMessage) ?? check] : []).join('; ') || null,
        startedAt: opt(r.startTimestamp) ?? null,
        urls: objs(r.urls).map((u) => ({ name: text(u.name), url: text(u.url) })),
        targets: Object.fromEntries([...kv].filter(([k]) => k.startsWith('target.')).map(([k, v]) => [k.slice('target.'.length), v])),
        repo: repoPathKeys.map((k) => opt(s?.[k])).find((p) => p !== undefined)?.split(/[\\/]/)[0] ?? null,
        healthPath: opt(s?.health) ?? null,
        otel: s?.otel === true,
        sharedPorts: s?.sharedPorts === true,
        commands: cmds.filter((c) => text(c.state) === 'Enabled').map((c) => text(c.name)),
        usedBy: load().uses.filter((u) => u.from.toLowerCase() === name.toLowerCase()).map((u) => ({ service: u.service, dep: u.dep })),
        switches: Object.fromEntries(cmds.filter((c) => text(c.name).startsWith('switch-')).map((c) => {
          const dep = text(c.name).slice('switch-'.length);
          const options = objs(c.argumentInputs)[0]?.options;
          const use = uses[dep];
          const shown = kv.get(`target.${dep}`);
          const l = label(name, dep);
          const current = shown === undefined ? l.chosen ?? l.default : shown.replace(/ \(unavailable\)$/, '') || null;
          return [dep, {
            current,
            options: isObj(options) ? Object.keys(options) : [],
            from: (isObj(use) ? opt(use.from) : undefined) ?? dep,
            default: l.default,
            chosen: l.chosen,
            switched: current !== l.default,
            unavailable: shown?.endsWith(' (unavailable)') ?? false,
          }];
        })),
      };
    })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

async function describe(stack: Stack): Promise<JsonObject[]> {
  const all = await ps();
  if (all && all.every((r) => r.stack !== stack.name || (stack.ws === undefined && r.of !== P().name))) throw new Fail(`${stack.name} is not running`, 'not-running');
  const r = await run('aspire', ['describe', '--format', 'Json', ...appHostArgs(stack.appHost)], { done: (s) => hasJson(s, '{') });
  if (r.code !== 0) throw new Fail(`aspire describe failed for ${stack.name}: ${firstLine(r.err) || firstLine(r.out)}`, 'aspire-failed');
  return objs(field(jsonFrom(r.out, '{'), 'resources'));
}

function resName(resource: JsonObject): string {
  return opt(resource.displayName) ?? text(resource.name);
}

// describe gives commands as an object by name; a list of { name, ... } reads the same.
function commandsOf(commands: Json | undefined): JsonObject[] {
  if (isObj(commands)) return Object.entries(commands).flatMap(([name, c]) => (isObj(c) ? [{ ...c, name }] : []));
  return objs(commands);
}

function props(properties: Json | undefined): [string, string][] {
  if (isObj(properties)) return Object.entries(properties).map(([k, v]) => [k, text(v)]);
  return objs(properties).map((p) => [text(p.name), text(p.value)]);
}

// Ids are unique on the machine, so a registered id or main is never read as a resource.
export async function url(o: Opts): Promise<Result> {
  const first = o.pos[0];
  if (first === undefined || first === 'main' || Object.hasOwn(wss(readRegistry()), first)) {
    const stack = resolveStack(first ?? o.one('--ws'));
    const found = pickApps(stackApps(stack), o.pos[1], stack.name);
    if (o.pos[1] !== undefined) {
      say(found[0]!.url);
      return { data: found[0]! };
    }
    const width = Math.max(...found.map((a) => a.service.length));
    for (const a of found) say(`${a.service.padEnd(width)}  ${a.url}`);
    return { data: found };
  }
  const stack = resolveStack(o.one('--ws'));
  const name = first;
  const matches = (await describe(stack)).filter((r) => resName(r) === name || text(r.name) === name);
  if (matches.length === 0) throw new Fail(`no resource '${name}' in ${stack.name}`, 'not-found');
  const urls = matches.flatMap((r) => objs(r.urls));
  const found = o.pos.length === 2 ? urls.find((u) => text(u.name) === o.pos[1]) : urls[0];
  if (found === undefined) {
    throw new Fail(o.pos.length === 2
      ? `${name} has no endpoint '${o.pos[1]}'${urls.length > 0 ? ` (it has ${urls.map((u) => text(u.name)).join(', ')})` : ''}`
      : `${name} has no URL (state ${text(matches[0]!.state)})`, 'not-found');
  }
  say(text(found.url));
  return { data: { url: text(found.url) } };
}

export async function pathCmd(o: Opts): Promise<Result> {
  if (o.pos.length === 0) throw new Fail('usage: stackfork path <Folder> [--ws <id>]', 'usage');
  const stack = resolveStack(o.one('--ws'));
  const repo = findRepo(o.pos[0]!);
  const p = stack.ws ? path.join(stack.ws.root, 'repos', repo.folder) : mainCheckout(repo);
  say(p);
  return { data: { path: p } };
}

// Commands about the machine (ps lists every AppHost) refuse --apphost; checked against aspire 17.0's --help.
const machineWide = ['agent', 'cache', 'certs', 'completions', 'config', 'dashboard', 'docs', 'doctor', 'init', 'integration', 'ls', 'new', 'ps', 'template', 'tray'];

export async function aspire(args: string[]): Promise<number> {
  let ws: string | undefined;
  if (args.length >= 2 && args[0] === '--ws') [ws, args] = [args[1], args.slice(2)];
  if (args.length === 0) throw new Fail('usage: stackfork aspire [--ws <id>] <args...>', 'usage');
  const stack = resolveStack(ws);
  const ours = machineWide.includes(args[0]!) ? ['--non-interactive', '--nologo'] : appHostArgs(stack.appHost);
  const dash = args.indexOf('--');
  const all = dash < 0 ? [...args, ...ours] : [...args.slice(0, dash), ...ours, ...args.slice(dash)];
  // describe and ps print their JSON at once but exit about a second later; other commands' exit codes matter.
  const formats = args.flatMap((a, i) => (a === '--format' ? [args[i + 1]] : a.startsWith('--format=') ? [a.slice(9)] : []));
  const json = (args[0] === 'describe' || args[0] === 'ps') && formats.some((f) => f?.toLowerCase() === 'json') && !args.some((a) => a === '--follow' || a === '-f');
  if (!json) return (await run('aspire', all, { inherit: true })).code;
  const r = await run('aspire', all, { done: (s) => hasJson(s, args[0] === 'ps' ? '[' : '{') });
  process.stderr.write(r.err);
  process.stdout.write(r.out.endsWith('\n') || r.out === '' ? r.out : `${r.out}\n`);
  return r.code;
}

export async function open(args: string[]): Promise<Result> {
  const m = machine();
  const commands = new Map(Object.entries(isObj(m.open) ? m.open : {}).flatMap(([k, v]): [string, string][] => (typeof v === 'string' ? [[k, v]] : [])));
  const own = ['claude', 'dashboard', 'app'];
  const want = new Set<string>();
  let id: string | undefined;
  let session: string | undefined;
  let service: string | undefined;
  let logs: string | undefined;
  const folders = new Map<string, string>();
  let fresh = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const name = a.slice(2);
    if (a === '--new') fresh = true;
    else if (a === '--session') session = args[++i] ?? fail('--session needs a value', 'usage');
    else if (a === '--stack') selection.flag = args[++i] ?? fail('--stack needs a value', 'usage');
    else if (a === '--logs') {
      logs = args[++i];
      if (logs === undefined || logs.startsWith('-')) fail('--logs needs a service', 'usage');
    } else if (a === '--app') {
      want.add('app');
      // The word after --app is its service, unless it names a stack: open --app 101-demo means that workspace's apps.
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('-') && next !== 'main' && !Object.hasOwn(wss(readRegistry()), next)) service = args[++i];
    } else if (a.startsWith('--') && commands.has(name)) {
      want.add(name);
      // As with --app: a following word is a repo folder, unless it names a stack.
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('-') && next !== 'main' && !Object.hasOwn(wss(readRegistry()), next)) folders.set(name, args[++i]!);
    } else if (a.startsWith('--') && own.includes(name)) want.add(name);
    else if (a.startsWith('-')) {
      fail(`unknown option ${a} (open takes ${[...commands.keys(), ...own, 'logs <service>', 'session <id>', 'new'].map((f) => `--${f}`).join(', ')})`, 'usage');
    } else if (id === undefined) id = a;
    else fail(`unexpected argument '${a}' (stackfork --help)`, 'usage');
  }
  if (session !== undefined || fresh) want.add('claude');
  if (want.has('claude')) needModule('sessions');

  const w = (id ?? envVar('WS')) === 'main' ? undefined : requireWs(id);
  const stack = w ? wsStack(w) : mainStack();
  const ran = [...commands.keys()].filter((n) => want.has(n));
  if (w === undefined && ran.length > 0) fail(`open.${ran[0]} is for a workspace, not main`, 'usage');
  for (const f of folders.values()) if (!w!.repos.some((r) => r.folder === f)) fail(`no repo '${f}' in ${w!.id}`, 'not-found');
  const explicit = want.size > 0 || logs !== undefined;
  if (!explicit) {
    if (w) for (const n of commands.keys()) want.add(n);
    if (m.agent === 'claude' && isOn(moduleNamed('sessions')) === true) want.add('claude');
    want.add('dashboard');
  }
  const appList = want.has('app') ? stackApps(stack) : [];
  const chosen = appList.length === 0 ? [] : pickApps(appList, service, stack.name);

  const all = want.has('dashboard') || logs !== undefined ? await ps() : undefined;
  const running = all?.find(runs(stack));
  let logsUrl: string | undefined;
  if (logs !== undefined && running?.dashboard !== undefined) {
    const r = (await describe(stack)).find((x) => resName(x) === logs || text(x.name) === logs) ?? fail(`no resource '${logs}' in ${stack.name}`, 'not-found');
    const u = new URL(running.dashboard);
    u.searchParams.set('returnUrl', `/consolelogs/resource/${encodeURIComponent(text(r.name))}`);
    logsUrl = u.href;
  }
  if (!explicit && running === undefined && want.size === 1) {
    throw new Fail(`nothing to open: ${configFile()} has no "open" commands and no "agent", and ${stack.name} is not running`);
  }

  const opened: { target: string; ok: boolean; detail: string | null }[] = [];
  let exit = 0;
  const done = (target: string, ok: boolean, detail: string | null = null): void => {
    opened.push({ target, ok, detail });
    if (!ok) exit = 1;
    const line = `${target}${detail === null ? '' : ` (${detail})`}`;
    if (ok) say(`opened ${line}`);
    else warn('open-failed', `could not open ${line}`);
  };
  for (const name of commands.keys()) {
    if (!want.has(name) || w === undefined) continue;
    const folder = folders.get(name);
    const ok = await runCommands(`open.${name}`, [commands.get(name)!], w.root, w.id, w.root, w.portStart,
      { STACKFORK_CODE_WORKSPACE: folder === undefined ? path.join(w.root, `${w.id}.code-workspace`) : path.join(w.root, 'repos', folder) });
    done(folder === undefined ? name : `${name} ${folder}`, ok);
  }
  if (want.has('claude')) {
    const r = await openClaude(w ? [w.root] : [P().root, ...P().repos.map(mainCheckout)], session, fresh);
    done('claude', r.ok, r.detail);
  }
  if (want.has('dashboard')) {
    if (running?.dashboard !== undefined) done('dashboard', await openUrl(running.dashboard));
    else {
      const why = all === undefined ? "'aspire ps' failed" : running ? 'it has no dashboard URL yet' : 'not running';
      opened.push({ target: 'dashboard', ok: false, detail: why });
      say(`${stack.name} ${why === 'not running' ? `is not running${w ? ` (stackfork up ${w.id})` : ''}` : `dashboard: ${why}`}`);
      if (explicit && want.size === 1) exit = 1;
    }
  }
  if (logs !== undefined) {
    if (logsUrl !== undefined) done(`logs ${logs}`, await openUrl(logsUrl));
    else {
      opened.push({ target: `logs ${logs}`, ok: false, detail: running ? 'it has no dashboard URL yet' : 'not running' });
      say(`${stack.name} ${running ? 'has no dashboard URL yet' : `is not running${w ? ` (stackfork up ${w.id})` : ''}`}`);
      exit = 1;
    }
  }
  if (want.has('app')) {
    if (appList.length === 0) {
      opened.push({ target: 'app', ok: false, detail: 'no apps' });
      say(`${stack.name} has no apps (no service in ${path.join(P().stackDir, 'services.jsonc')} has "home")`);
      exit = 1;
    }
    for (const a of chosen) done(`app ${a.service}`, await openUrl(a.url));
  }
  return { data: { id: stack.name, opened }, exit };
}

export async function sessionsCmd(o: Opts): Promise<Result> {
  needModule('sessions');
  const w = (o.pos[0] ?? envVar('WS')) === 'main' ? undefined : requireWs(o.pos[0]);
  const base = w ? w.root : P().root;
  const { sessions, skipped } = claudeSessions(w ? [w.root] : P().repos.map(mainCheckout));
  const shown = o.has('--archived') ? sessions : sessions.filter((s) => !s.archived);
  const idWidth = Math.max(0, ...shown.map((s) => s.id.length));
  for (const s of shown) {
    const folder = samePath(s.cwd, base) ? '.' : isUnder(s.cwd, base) ? path.relative(base, s.cwd) : s.cwd;
    const asked = s.waiting === null ? '' : [s.waiting.tool, s.waiting.detail].filter(Boolean).join(' · ');
    const asks = s.waiting === null ? '' : s.waiting.for !== 'permission prompt' ? `  waits: ${s.waiting.for}` : `  waits for permission${asked ? `: ${asked}` : ''}`;
    say(`${s.id.padEnd(idWidth)}  ${s.source.padEnd(7)}  ${localTime(s.lastActivityAt)}  ${folder}  ${s.title}${s.archived ? ' (archived)' : ''}${asks}`.trimEnd());
  }
  if (shown.length === 0) say(`no Claude sessions in ${w ? w.root : 'the main checkouts'}`);
  if (skipped > 0) warn('not-parsed', `${skipped} session file(s) could not be read and were skipped`);
  return { data: { sessions: shown } };
}

function localTime(iso: string | null): string {
  if (iso === null) return '?'.padEnd(16);
  const d = new Date(iso);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export async function rm(o: Opts): Promise<Result> {
  if (o.pos.length === 0) throw new Fail('usage: stackfork rm <id> [--force] [--dry-run] [--expect <plan>]', 'usage');
  useStack(stackOfWs(o.pos[0]!));
  const id = checkId(o.pos[0]!);
  const root = path.join(P().workspaces, id);
  const cwd = process.cwd();
  if (samePath(cwd, root) || isUnder(cwd, root)) throw new Fail(`run 'stackfork rm ${id}' from outside ${root}`, 'usage');
  const snapshot = path.join(runDir, id);
  const registered = Object.hasOwn(wss(readRegistry()), id);
  if (!registered && !isDir(root) && !isDir(snapshot)) throw new Fail(`no workspace '${id}'`, 'not-found');

  const ws = loadWs(id);
  const worktrees = (ws?.repos ?? P().repos).map((r) => ({ folder: r.folder, base: r.base, dir: path.join(root, 'repos', r.folder) })).filter((x) => isDir(x.dir));
  const force = o.has('--force');
  // --force skips the checks, but a plan lists what it loses.
  const problems = planned(o) || !force ? await rmProblems(id, root, worktrees, force) : [];
  if (problems.length > 0 && !force && !o.has('--dry-run')) throw new Fail(`not removing ${id}: ${problems.map((p) => text(p.text)).join('; ')} (--force removes it anyway)`, 'dirty');

  const keep = patterns(P().archive);
  const saved = isDir(root) ? fs.readdirSync(root).filter((n) => keep.some((d) => d.test(n))) : [];
  const running = isDir(snapshot) && ((await ps()) ?? fail("'aspire ps' failed, so it is unknown whether the stack is running", 'aspire-failed')).some((r) => r.stack === id);
  const portStart = ws?.portStart ?? portStartOf(id);
  const trees: { folder: string; dir: string; alive: boolean; branch: string | undefined; args: string[] }[] = [];
  for (const { folder, dir } of worktrees) {
    const alive = await live(dir);
    // git refuses a worktree with a modules folder (a submodule checked out now or before) unless forced; the checks above cover it.
    const forced = alive && (force || isDir(path.resolve(dir, await git(dir, 'rev-parse', '--git-path', 'modules'))));
    trees.push({ folder, dir, alive, branch: alive ? await currentBranch(dir) : undefined, args: ['-C', mainCheckout(folder), 'worktree', 'remove', ...(forced ? ['--force'] : []), dir] });
  }
  const archiveDir = path.join(hub, 'archive', id);
  const window = windowOf(portStart);

  if (planned(o)) {
    const effects: JsonObject[] = [];
    if (saved.length > 0) effects.push({ step: 'archive', names: saved, to: archiveDir, text: `copies ${saved.join(', ')} to ${archiveDir}` });
    if (running) effects.push({ step: 'aspire-stop', cmd: ['aspire', 'stop', ...appHostArgs(wsAppHost(id))].join(' '), running: true, ...window, text: `stops ${id}` });
    for (const t of trees.filter((x) => x.alive)) {
      effects.push({
        step: 'worktree', folder: t.folder, path: t.dir, branch: t.branch ?? null, force: t.args.includes('--force'), cmd: ['git', ...t.args].join(' '),
        text: `removes the worktree ${t.dir}${t.branch === undefined ? '' : `; branch ${t.branch} stays`}`,
      });
    }
    const hooks = doneRmHooks(id);
    if (hooks.length > 0) {
      effects.push({ step: 'rm-hooks', hooks, ...(sh() ? {} : { skipped: 'no sh' }), text: `${hooks.map((h) => `${h.when}: ${h.rm}`).join('; ')}${sh() ? '' : ' (skipped: no sh)'}` });
    }
    const paths = [snapshot, root].filter(isDir);
    if (paths.length > 0) effects.push({ step: 'delete', paths, text: `deletes ${paths.join(', ')}` });
    if (registered) effects.push({ step: 'registry', ...window, text: `drops ${id} from the registry${portStart === undefined ? '' : `, freeing ports ${text(window.portStart)}-${text(window.portEnd)}`}` });
    const shown = planResult({ command: 'rm', id, force, effects, problems, notes: [] }, o);
    if (shown) return shown;
  }

  const archive = saved.length > 0 ? path.join(archiveDir, now().replaceAll(':', '-')) : null;
  if (archive !== null) {
    fs.mkdirSync(archive, { recursive: true });
    for (const n of saved) fs.cpSync(path.join(root, n), path.join(archive, n), { recursive: true });
    say(`archived ${saved.map((n) => (isDir(path.join(root, n)) ? `${n}/` : n)).join(', ')} to ${archive}`);
  }

  if (running) {
    progress('aspire-stop', 'start');
    must(await run('aspire', ['stop', ...appHostArgs(wsAppHost(id))], { inherit: true }), 'aspire stop', 'aspire-failed');
    progress('aspire-stop', 'done');
  }

  const kept: { folder: string; branch: string }[] = [];
  const removed: string[] = [];
  for (const t of trees.filter((x) => x.alive)) {
    progress('worktree', 'start', { repo: t.folder });
    if (t.branch !== undefined) kept.push({ folder: t.folder, branch: t.branch });
    const r = await run('git', t.args);
    if (r.code !== 0 && (await live(t.dir))) throw new Fail(`${t.folder}: git worktree remove failed: ${firstLine(r.err)}`, 'git-failed');
    removed.push(t.dir);
    progress('worktree', 'done', { repo: t.folder });
  }
  await runRmHooks(id, root, portStart);
  progress('delete', 'start');
  for (const dir of [snapshot, root]) {
    if (!isDir(dir)) continue;
    deleteDir(dir);
    removed.push(dir);
  }
  for (const t of trees.filter((x) => !x.alive)) await tryRun('git', ['-C', mainCheckout(t.folder), 'worktree', 'remove', t.dir]);
  if (registered) registry((reg) => delete wss(reg)[id]);
  progress('delete', 'done');
  say(`removed ${id}`);
  if (kept.length > 0) say(`branches kept: ${kept.map((k) => `${k.folder} ${k.branch}`).join(', ')}`);
  return { data: { id, removed, kept, archived: archive } };
}

// What rm without --force refuses to lose: kind uncommitted, unpushed, ignored, extra, submodule, nested-worktree or not-worktree; with --force a git failure is kind git-failed.
async function rmProblems(id: string, root: string, worktrees: { folder: string; base: string; dir: string }[], force: boolean): Promise<JsonObject[]> {
  const problems: JsonObject[] = [];
  const gitFailed = (repo: string, why: string): void => {
    if (!force) throw new Fail(`${repo}: ${why}`, 'git-failed');
    problems.push({ folder: repo, kind: 'git-failed', text: `${repo}: ${why}` });
  };
  const some = (list: string[]): JsonObject => ({ count: list.length, sample: list.slice(0, 5) });
  const junk = patterns([...generic, ...P().disposable]);
  for (const { folder: repo, base, dir } of worktrees) {
    if (!(await live(dir))) {
      problems.push({ folder: repo, kind: 'not-worktree', text: `${repo} is no longer a git worktree (an earlier rm stopped partway)` });
      continue;
    }
    const st = await repoStatus({ folder: repo, base, dir, gitDir: path.join(mainCheckout(repo), '.git') });
    if (st.error !== undefined) {
      gitFailed(repo, text(st.error));
      continue;
    }
    const changed = int(st.changed) ?? 0;
    const unpushed = int(st.unpushed);
    if (unpushed === undefined) gitFailed(repo, 'could not count its commits on no remote branch (git rev-list failed)');
    if (changed > 0) problems.push({ folder: repo, kind: 'uncommitted', count: changed, text: `${repo} has uncommitted changes` });
    if (unpushed !== undefined && unpushed > 0) problems.push({ folder: repo, kind: 'unpushed', count: unpushed, text: `${repo} has commits on no remote branch` });
    const sub = await tryRun('git', ['-C', dir, 'submodule', 'foreach', '--recursive', '--quiet', submoduleCheck]);
    if (sub.code !== 0) problems.push({ folder: repo, kind: 'submodule', text: `${repo}: could not check its submodules: ${firstLine(sub.err)}` });
    else if (sub.out.trim() !== '') problems.push({ folder: repo, kind: 'submodule', text: `${repo} has a submodule with commits on no remote branch or a stash` });
    const nested = (await worktreeList(mainCheckout(repo))).filter((w) => isUnder(w.path, dir)).map((w) => w.path);
    if (nested.length > 0) problems.push({ folder: repo, kind: 'nested-worktree', ...some(nested), text: `${repo} holds other worktrees: ${nested.join(', ')}` });
    const copies = P().repos.find((r) => r.folder === repo)?.copy ?? [];
    const ig = await tryRun('git', ['-C', dir, '--no-optional-locks', 'status', '--porcelain', '--ignored=matching']);
    if (ig.code !== 0) {
      gitFailed(repo, firstLine(ig.err) || `git status exited ${ig.code}`);
      continue;
    }
    const ignored = ig.out.split('\n')
      .filter((l) => l.startsWith('!! ')).map((l) => trimQuotes(l.slice(3).trim()).replace(/\/+$/, ''))
      .filter((p) => !copies.includes(p) && !p.split('/').some((s) => junk.some((d) => d.test(s))));
    if (ignored.length > 0) {
      problems.push({ folder: repo, kind: 'ignored', ...some(ignored), text: `${repo} has ignored files that are not build output: ${ignored.slice(0, 5).join(', ')}${ignored.length > 5 ? ` and ${ignored.length - 5} more` : ''}` });
    }
  }
  const known = ['workspace.json', `${id}.code-workspace`, '.claude', 'repos', 'targets.json'];
  const ours = patterns(['.DS_Store', ...P().disposable, ...P().archive]);
  const extra = isDir(root) ? fs.readdirSync(root).filter((n) => !known.includes(n) && !ours.some((d) => d.test(n))) : [];
  const claudeDir = path.join(root, '.claude');
  if (isDir(claudeDir)) {
    const made = ['settings.local.json', '.DS_Store'];
    extra.push(...filesUnder(claudeDir).filter((f) => !made.includes(f)).map((f) => `.claude/${f.replaceAll('\\', '/')}`));
  }
  const reposDir = path.join(root, 'repos');
  if (isDir(reposDir)) {
    extra.push(...fs.readdirSync(reposDir).filter((n) => n !== '.DS_Store' && !worktrees.some((w) => w.folder === n)).map((n) => `repos/${n}`));
  }
  if (extra.length > 0) problems.push({ kind: 'extra', ...some(extra), text: `the folder also holds ${extra.join(', ')}` });
  return problems;
}

async function live(dir: string): Promise<boolean> {
  return isFile(path.join(dir, '.git')) && (await tryRun('git', ['-C', dir, 'rev-parse', '--git-dir'])).code === 0;
}

const submoduleCheck = 'git log --oneline -1 HEAD --branches --not --remotes; git stash list';

// rm deletes ignored paths with these names in a worktree without asking; anything else stops it without --force.
const generic = ['node_modules', 'bin', 'obj', 'packages', 'vendor', '.venv', '__pycache__', '.angular', 'dist', 'target', 'bundle', 'types',
  'TestResults', 'coverage', 'logs', '.aspire', '.vs', '.idea', '.vscode', '*.user', '*.log', '.DS_Store', '.tags', '.tags.tmp'];

function patterns(names: string[]): RegExp[] {
  return names
    .map((d) => new RegExp(`^${d.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.')}$`, 'is'));
}

function trimQuotes(s: string): string {
  return s.replace(/^"+|"+$/g, '');
}

function filesUnder(dir: string): string[] {
  return isDir(dir) ? fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => isFile(path.join(dir, f))) : [];
}

async function worktreeList(main: string): Promise<{ path: string; prunable: boolean }[]> {
  const list: { path: string; prunable: boolean }[] = [];
  for (const line of (await tryRun('git', ['-C', main, 'worktree', 'list', '--porcelain'])).out.split('\n').map((l) => l.replace(/\r+$/, ''))) {
    if (line.startsWith('worktree ')) list.push({ path: line.slice(9), prunable: false });
    else if (line.startsWith('prunable') && list.length > 0) list.at(-1)!.prunable = true;
  }
  return list;
}

export async function gc(o: Opts): Promise<Result> {
  const only = o.one('--stack');
  const names = only === undefined ? loadedStacks().map((s) => s.name) : [stackNamed(only)];
  const goneOf = (all: JsonObject) => Object.entries(all)
    .map(([id, v]) => ({ id, stack: entryStack(v), root: opt(field(v, 'root')), port: int(field(v, 'portStart')) }))
    .filter((g) => names.includes(g.stack))
    .map((g) => ({ ...g, root: g.root ?? path.join(stackDef(g.stack).workspaces, g.id) }))
    .filter((g) => !isDir(g.root));
  // A gone workspace's entry stays until its rm hooks can run: its stack stopped, and aspire ps saying so.
  const running = goneOf(wss(readRegistry())).length > 0 ? (await ps())?.map((r) => r.stack) : undefined;
  const dropped = registry((reg) => {
    const all = wss(reg);
    const gone = goneOf(all);
    for (const g of gone) {
      if (running === undefined || running.includes(g.id)) {
        warn('hook-skipped', `kept registry entry ${g.id} (folder gone): its stack may still be running, so its rm hooks wait for the next gc`);
      } else delete all[g.id];
    }
    return gone.filter((g) => !Object.hasOwn(all, g.id));
  });
  const removed = dropped.map((g) => g.id);
  const pruned: string[] = [];
  const snapshots: string[] = [];
  const data = { removed, pruned, snapshots };
  for (const { id, stack, root, port } of dropped) {
    progress('registry', 'done', { id }, `dropped registry entry ${id} (folder gone)`);
    useStack(stack);
    await runRmHooks(id, root, port);
  }

  for (const name of names) {
    useStack(name);
    for (const repo of P().repos.filter((r) => isDir(mainCheckout(r)))) {
      for (const { path: wt } of (await worktreeList(mainCheckout(repo))).filter((w) => w.prunable && isUnder(w.path, P().workspaces))) {
        const r = await tryRun('git', ['-C', mainCheckout(repo), 'worktree', 'remove', wt]);
        if (r.code === 0) {
          pruned.push(wt);
          progress('prune', 'done', { repo: repo.folder, path: wt }, `${repo.folder}: pruned ${wt}`);
        } else warn('git-failed', `${repo.folder}: ${firstLine(r.err)}`, `${repo.folder}: ${firstLine(r.err)}`);
      }
    }
  }

  if (!isDir(runDir)) return { data };
  const all = await ps();
  if (all === undefined) {
    warn('aspire-failed', "'aspire ps' failed; snapshots left alone", "stackfork: 'aspire ps' failed; snapshots left alone", true);
    return { data, exit: 1 };
  }
  const reg = wss(readRegistry());
  for (const id of fs.readdirSync(runDir).filter((n) => isDir(path.join(runDir, n)))) {
    if (Object.hasOwn(reg, id)) continue;
    if (all.some((r) => r.stack === id)) {
      warn('running', `kept snapshot ${id}: its stack is running (aspire stop --apphost ${wsAppHost(id)})`,
        `kept snapshot ${id}: its stack is running (aspire stop --apphost ${wsAppHost(id)})`);
      continue;
    }
    deleteDir(path.join(runDir, id));
    snapshots.push(id);
    progress('snapshot', 'done', { id }, `removed orphaned snapshot ${id}`);
  }
  return { data };
}

// A failing command warns and never stops the command that ran it.
export async function runCommands(what: string, commands: readonly string[], cwd: string, id: string, root: string, portStart: number | undefined,
  extra: Record<string, string> = {}): Promise<boolean> {
  if (commands.length === 0) return true;
  const shell = sh();
  if (!shell) {
    warn('tool-missing', `no sh (it comes with Git for Windows), so ${commands.length} ${what} command(s) did not run`);
    return false;
  }
  let ok = true;
  const appHost = wsAppHost(id);
  const vars: Record<string, string | undefined> = {
    STACKFORK_ID: id,
    STACKFORK_STACK: P().name,
    STACKFORK_ROOT: root,
    STACKFORK_PORT_START: portStart?.toString(),
    STACKFORK_APPHOST_DIR: isDir(appHost) ? appHost : undefined,
    STACKFORK_SECRETS: P().secretsFile,
    STACKFORK_PERSONAL: P().personalFile,
    ...extra,
  };
  for (const command of commands) {
    let line: string;
    try {
      line = expandTokens(command, id);
    } catch (e) {
      if (!(e instanceof Fail || e instanceof SyntaxError)) throw e;
      warn('hook-skipped', `${what} skipped (${e.message}): ${command}`);
      ok = false;
      continue;
    }
    const r = await tryRun(shell, ['-c', line], { cwd, timeoutMs: 120_000, env: vars });
    if (state.interrupted) throw interrupted();
    for (const [stream, t] of [['stdout', r.out], ['stderr', r.err]] as const) {
      if (t.trim() === '') continue;
      if (out.json) for (const l of t.trimEnd().split('\n')) log(what, stream, l.replace(/\r$/, ''));
      else if (r.code !== 0) console.log(t.trimEnd());
    }
    if (r.code !== 0) {
      warn('hook-failed', `${what} failed (exit ${r.code}): ${command}`);
      ok = false;
    }
  }
  return ok;
}

// Only the rm of a hook whose up ran: the AppHost lists those hooks' "when" in the snapshot's hooks.done.
function doneRmHooks(id: string): { when: string; rm: string }[] {
  const file = path.join(runDir, id, 'hooks.done');
  const done = isFile(file) ? readText(file).split(/\r?\n/) : [];
  return P().rmHooks.filter((h) => done.includes(h.when)).map(({ when, rm }) => ({ when, rm }));
}

async function runRmHooks(id: string, root: string, portStart: number | undefined): Promise<void> {
  const commands = doneRmHooks(id).map((h) => h.rm);
  if (commands.length === 0) return;
  progress('rm-hooks', 'start', { id });
  await runCommands('rm hook', commands, path.join(runDir, id), id, root, portStart);
  progress('rm-hooks', 'done', { id });
}

export function expandTokens(command: string, id: string): string {
  return command.replaceAll('{-workspace}', `-${id}`).replaceAll('{-ws}', `-ws-${id.replaceAll('-', '_')}`).replaceAll('{workspace}', id).replace(/\{cfg:([^{}]+)\}/g, (_, keys: string) => {
    let node: Json | undefined = localSettings();
    for (const key of keys.split(':')) node = isObj(node) ? child(node, key) : undefined;
    if (node === undefined || node === null || typeof node === 'object') throw new Fail(`no ${keys} in ${P().secretsFile} or ${P().personalFile}`, 'not-found');
    return String(node);
  });
}

function field(n: Json | undefined, key: string): Json | undefined {
  return isObj(n) ? n[key] : undefined;
}

export function checkId(s: string): string {
  if (isId(s)) return s;
  throw new Fail(s === 'main' ? `invalid workspace id 'main': it names the main stack`
    : !safeId.test(s) ? `invalid workspace id '${s}': only letters, digits, '.', '_' and '-', starting with a letter or digit`
    : `invalid workspace id '${s}': want ${P().idPattern.source} and at most ${P().idMax} chars (workspace in ${P().file})`, 'invalid-id');
}

export function resolveWs(id: string | undefined): Ws | undefined {
  id ??= envVar('WS');
  if (id !== undefined) return forWs(id) ?? fail(`no workspace '${id}' in ${P().workspaces}`, 'not-found');
  const cwd = process.cwd();
  const w = wsAt(cwd);
  if (w) return w;
  const dir = workspacesAt(cwd);
  return dir === undefined ? undefined : fail(`${cwd} is inside ${dir} but in no workspace`, 'not-found');
}

// useStack first: the id is checked against that stack's idPattern.
function forWs(id: string): Ws | undefined {
  useStack(stackOfWs(id));
  return loadWs(checkId(id));
}

export function requireWs(id: string | undefined): Ws {
  return resolveWs(id) ?? fail('no workspace resolved (pass <id>, set STACKFORK_WS, or run inside a workspace)', 'usage');
}

export function resolveStack(id: string | undefined): Stack {
  if ((id ?? envVar('WS')) === 'main') return mainStack();
  const w = resolveWs(id);
  return w ? wsStack(w) : mainStack();
}

export function mainStack(ensure = true): Stack {
  if (ensure) ensureMainAppHost(P());
  return { name: 'main', appHost: P().mainAppHost, ws: undefined };
}

export function wsStack(w: Ws): Stack {
  return { name: w.id, appHost: wsAppHost(w.id), ws: w };
}

export function wsAppHost(id: string): string {
  return path.join(runDir, id, P().appHostRel);
}

export function appHostArgs(appHost: string): string[] {
  return ['--apphost', appHost, '--non-interactive', '--nologo'];
}

export function findRepo(name: string): Repo {
  const n = name.toUpperCase();
  return P().repos.find((r) => r.folder.toUpperCase() === n)
    ?? fail(`unknown repo '${name}' (one of ${P().repos.map((r) => r.folder).join(', ')})`, 'not-found');
}

let psCache: Promise<Running[] | undefined> | undefined;

// One 'aspire ps' per command; up, waiting for its stack to appear, calls aspirePs itself, and ls --follow forgets it.
export function ps(fresh = false): Promise<Running[] | undefined> {
  if (fresh) psCache = undefined;
  return (psCache ??= aspirePs());
}

// aspire prints the array at once but exits about 0.7 s later, so it is killed once the array is whole.
export async function aspirePs(): Promise<Running[] | undefined> {
  const r = await tryRun('aspire', ['ps', '--format', 'json', '--non-interactive', '--nologo'], { timeoutMs: 60_000, done: (s) => hasJson(s, '[') });
  if (r.code !== 0) return undefined;
  let node: Json;
  try {
    node = jsonFrom(r.out, '[');
  } catch (e) {
    if (e instanceof SyntaxError) return undefined;
    throw e;
  }
  const items = Array.isArray(node) ? node : isObj(node) ? Object.values(node).find(Array.isArray) : undefined;
  return objs(items).flatMap((a) => toRunning(a) ?? []);
}

function toRunning(a: JsonObject): Running | undefined {
  const at = stackOf(text(a.appHostPath));
  return at === undefined ? undefined : { ...at, dashboard: opt(a.dashboardUrl), pid: int(a.appHostPid) };
}

function stackOf(appHostPath: string): { stack: string; of: string | undefined } | undefined {
  if (appHostPath === '') return undefined;
  const p = path.resolve(appHostPath);
  for (const [name, dir] of stacks()) if (samePath(p, dir) || isUnder(p, dir)) return { stack: 'main', of: name };
  if (isUnder(p, appHostsDir)) return { stack: 'main', of: p.slice(path.resolve(appHostsDir).length + 1).split(/[\\/]/)[0]! };
  return isUnder(p, runDir) ? { stack: p.slice(path.resolve(runDir).length + 1).split(/[\\/]/)[0]!, of: undefined } : undefined;
}
