import { spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { alive, defaultStack, hub, loadedStacks, reload, stacks, stale, useStack, type Result } from './core.js';
import { emit, isObj, jsonLine, say, text, writeJson, type Json, type JsonObject } from './output.js';
import { isCode, killTree, onInterrupt, sleep, spawnLines } from './proc.js';
import { appHostArgs, lsRows, ps, resourcesJson } from './workspaces.js';

const liveFile = path.join(hub, 'live.json');
const lockFile = path.join(hub, 'live.lock');
const pidsFile = path.join(hub, 'live.pids');

type Describer = { appHost: string; stack: string; raw: Map<string, JsonObject>; stop: () => void };

// One per machine (live.lock). live.json is rewritten on each change and every 10 s, so a file older than 30 s has no watcher.
export async function follow(): Promise<Result> {
  fs.mkdirSync(hub, { recursive: true });
  const other = hold(lockFile);
  if (other !== undefined) {
    say(`already running (pid ${other}): ${liveFile}`);
    return { data: { follow: 'running', pid: other, live: liveFile } };
  }
  emit('live', { path: liveFile, pid: process.pid });
  say(`live: ${liveFile} (pid ${process.pid})`);
  reap();
  const children = new Set<ChildProcess>();
  const savePids = (): void => {
    if (owns(lockFile)) fs.writeFileSync(pidsFile, [...children].map((c) => c.pid).join('\n'));
  };
  keep(lockFile, () => {
    for (const c of children) killTree(c);
    if (owns(lockFile)) fs.rmSync(pidsFile, { force: true });
  });

  // A died follower restarts after 1 s, doubling up to 30 s; one that ran a minute starts over at 1 s.
  const watch = (args: string[], onLine: (line: string) => void, onEnd = (): void => {}): (() => void) => {
    let child: ChildProcess | undefined;
    let timer: NodeJS.Timeout | undefined;
    let fails = 0;
    let stopped = false;
    const start = (): void => {
      const began = Date.now();
      const c = (child = spawnLines('aspire', args, onLine));
      children.add(c);
      savePids();
      let ended = false;
      const end = (): void => {
        if (ended) return;
        ended = true;
        children.delete(c);
        savePids();
        child = undefined;
        onEnd();
        fails = Date.now() - began > 60_000 ? 1 : fails + 1;
        if (!stopped) timer = setTimeout(start, Math.min(30_000, 500 * 2 ** fails));
      };
      c.on('error', end).on('close', end);
    };
    start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (child) {
        children.delete(child);
        killTree(child);
      }
    };
  };

  let rows: JsonObject[] = [];
  const describers = new Map<string, Describer>();
  let last = '';
  let changedAt = 0;

  const sync = (): void => {
    const want = new Map(rows.filter((r) => r.state === 'running' && (r.id !== 'main' || r.stack === defaultStack())).map((r) => [text(r.id), r]));
    for (const [id, d] of describers) {
      if (text(want.get(id)?.appHost) === d.appHost) continue;
      d.stop();
      describers.delete(id);
    }
    for (const [id, r] of want) {
      if (describers.has(id)) continue;
      const raw = new Map<string, JsonObject>();
      const appHost = text(r.appHost);
      const stop = watch(['describe', '--follow', '--format', 'Json', ...appHostArgs(appHost)], (line) => {
        const j = jsonLine(line);
        if (j === undefined) return;
        raw.set(text(j.name), j);
        poke(false);
      }, () => {
        raw.clear();
        poke(false);
      });
      describers.set(id, { appHost, stack: text(r.stack), raw, stop });
    }
  };

  // Also the beat, so it runs while a recompute waits on a slow aspire or git: a lock 30 s old is taken over.
  const write = (): void => {
    if (!owns(lockFile)) process.exit(0);
    const now = Date.now();
    fs.utimesSync(lockFile, now / 1000, now / 1000);
    if (!ready && error === undefined) return;
    const resources: JsonObject = {};
    if (error === undefined) for (const [id, d] of describers) {
      useStack(d.stack);
      resources[id] = resourcesJson([...d.raw.values()], id);
    }
    const data = error === undefined ? { rows, resources, mainStack: describers.get('main')?.stack ?? null } : { error };
    const view = JSON.stringify(data);
    if (view !== last) {
      last = view;
      changedAt = now;
    }
    writeJson(liveFile, { schema: 1, pid: process.pid, beatAt: now, changedAt, ...data });
  };
  const complain = (e: unknown): void => console.error(`stackfork: ${e instanceof Error ? e.message : String(e)}`);
  const beat = (): void => {
    try {
      write();
    } catch (e) {
      complain(e);
    }
  };

  let timer: NodeJS.Timeout | undefined;
  let busy = false;
  let again = false;
  let rowsDirty = true;
  let ready = false;
  // Set while aspire ps fails or a stack does not load: readers then compute, and get the warning.
  let error: string | undefined;
  const poke = (rowsToo: boolean): void => {
    rowsDirty ||= rowsToo;
    if (busy) again = true;
    else timer ??= setTimeout(() => void flush(), 100);
  };
  const flush = async (): Promise<void> => {
    timer = undefined;
    busy = true;
    again = false;
    if (rowsDirty) {
      rowsDirty = false;
      try {
        reload();
        if ((await ps(true)) === undefined) throw new Error("'aspire ps' failed");
        const next = await lsRows(undefined);
        if (loadedStacks().length < stacks().size) throw new Error('a stack does not load');
        [rows, error, ready] = [next, undefined, true];
        sync();
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        complain(e);
      }
    }
    beat();
    busy = false;
    if (again) poke(false);
  };

  setInterval(beat, 10_000);
  await flush();

  watch(['ps', '--format', 'Json', '--follow', '--non-interactive', '--nologo'], () => poke(true));
  fs.watch(hub, (_, name) => {
    if (!name || name.startsWith('registry.json') || name.startsWith('config.json')) poke(true);
  }).on('error', () => {});
  setInterval(() => poke(true), 30_000);
  return new Promise<never>(() => {});
}

// live.json while a watcher keeps it: ls answers from it.
export function liveNow(): JsonObject | undefined {
  const j = watched(liveFile, lockFile);
  return j?.error === undefined ? j : undefined;
}

// A watcher's file, while its lock names the live process that wrote it and its beat is under 30 s old.
export function watched(file: string, lock: string): JsonObject | undefined {
  const pid = Number(readOr(lock));
  if (!(pid > 0) || pid === process.pid || !alive(pid)) return undefined;
  let j: Json;
  try {
    j = JSON.parse(readOr(file)) as Json;
  } catch {
    return undefined;
  }
  return isObj(j) && j.schema === 1 && j.pid === pid && Date.now() - Number(j.beatAt) < 30_000 ? j : undefined;
}

// A one-per-machine watcher's lock. undefined: taken; else the live owner's pid.
export function hold(file: string): number | undefined {
  for (;;) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: 'wx' });
      return undefined;
    } catch (e) {
      if (!isCode(e, 'EEXIST')) throw e;
    }
    // ponytail: two that find the same stale lock can both take it; the loser exits at its first write (owns).
    if (stale(file)) {
      fs.rmSync(file, { force: true });
      continue;
    }
    const pid = Number(readOr(file));
    if (pid > 0) return pid;
    sleep(50);
  }
}

// The watcher keeps its lock until it exits: on a signal, or once the process that started it is gone.
export function keep(lock: string, onExit: () => void = () => {}): void {
  process.removeListener('SIGINT', onInterrupt);
  process.on('exit', () => {
    onExit();
    if (owns(lock)) fs.rmSync(lock, { force: true });
  });
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => process.exit(0));
  // The reader may close its end after the first line.
  process.stdout.on('error', () => {});
  const parent = process.ppid;
  setInterval(() => {
    if (process.ppid !== parent || !alive(parent)) process.exit(0);
  }, 2_000);
}

// A watcher killed hard leaves its aspire followers running; the next one stops those it saved.
// ponytail: ps names the process, so on Windows they stay; a Win32_Process CommandLine check if that matters.
function reap(): void {
  for (const pid of readOr(pidsFile).split('\n').map(Number).filter((p) => p > 0)) {
    const ps = spawnSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5_000 });
    if (!/aspire.*\s--follow(\s|$)/.test(ps.stdout ?? '')) continue;
    try {
      process.kill(pid, 'SIGKILL');
    } catch {}
  }
}

export function owns(file: string): boolean {
  return Number(readOr(file)) === process.pid;
}

function readOr(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

