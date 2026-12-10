import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Fail, interrupted, nameKey, state, win, type Res } from './core.js';
import { error, log, out as output } from './output.js';

export type RunOptions = {
  cwd?: string;
  // With --json the output becomes log events instead.
  inherit?: boolean;
  timeoutMs?: number;
  // null or undefined removes the variable.
  env?: Record<string, string | null | undefined>;
  // True once stdout holds all that is needed: the command is killed and the result is exit 0.
  done?: (out: string) => boolean;
};

export async function run(cmd: string, args: readonly string[], { cwd, inherit = false, timeoutMs = -1, env, done }: RunOptions = {}): Promise<Res> {
  const [file, argv, verbatim] = target(which(cmd), args);
  // A timed command gets a process group of its own, so a timeout kills what it started too (Windows: taskkill /T).
  // Out of the terminal's foreground group it would stop on reading the terminal, so its stdin is closed.
  const group = timeoutMs >= 0 && !win;
  const events = inherit && output.json;
  if (events) inherit = false;
  let child: ChildProcess;
  try {
    child = spawn(file, argv, {
      cwd,
      env: env && withEnv(env),
      stdio: inherit ? 'inherit' : [group ? 'ignore' : 'inherit', 'pipe', 'pipe'],
      detached: group,
      windowsVerbatimArguments: verbatim,
      windowsHide: true,
    });
  } catch {
    throw new Fail(`could not start '${cmd}'`);
  }
  const pid = group ? child.pid : undefined;
  if (pid !== undefined) groups.add(pid);
  const source = path.parse(cmd).name;
  const res = await new Promise<Res>((resolve, reject) => {
    let out = '';
    let err = '';
    const lines = { stdout: '', stderr: '' };
    const take = (stream: 'stdout' | 'stderr', d: string, end = false): void => {
      if (!events) return;
      const parts = (lines[stream] + d).split('\n');
      lines[stream] = end ? '' : parts.pop()!;
      for (const l of parts) if (!end || l !== '') log(source, stream, l.replace(/\r$/, ''));
    };
    child.stdout?.setEncoding('utf8').on('data', (d: string) => {
      out += d;
      take('stdout', d);
      if (done?.(out)) {
        done = undefined;
        clearTimeout(timer);
        killTree(child, pid);
        resolve({ code: 0, out, err });
      }
    });
    child.stderr?.setEncoding('utf8').on('data', (d: string) => {
      err += d;
      take('stderr', d);
    });
    const timer = timeoutMs >= 0 ? setTimeout(() => {
      killTree(child, pid);
      child.stdout?.destroy();
      child.stderr?.destroy();
      resolve({ code: -1, out: '', err: `'${cmd}' timed out` });
    }, timeoutMs) : undefined;
    child.on('error', (e) => {
      clearTimeout(timer);
      ungroup(pid);
      reject(isCode(e, 'ENOENT') ? new Fail(`'${cmd}' not found on PATH`, 'tool-missing') : new Fail(`could not start '${cmd}'`));
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      ungroup(pid);
      take('stdout', '', true);
      take('stderr', '', true);
      resolve({ code: code ?? 128 + (signal ? os.constants.signals[signal] : 0), out, err });
    });
  });
  if (state.interrupted) throw interrupted();
  return res;
}

export async function tryRun(cmd: string, args: readonly string[], { cwd, timeoutMs, env, done }: Omit<RunOptions, 'inherit'> = {}): Promise<Res> {
  try {
    return await run(cmd, args, { cwd, timeoutMs, env, done });
  } catch (e) {
    if (e instanceof Fail) return { code: -1, out: '', err: e.message };
    throw e;
  }
}

function withEnv(extra: NonNullable<RunOptions['env']>): NodeJS.ProcessEnv {
  const result = { ...process.env };
  for (const [k, v] of Object.entries(extra)) {
    // Windows variable names ignore case: Path and PATH are one variable.
    for (const key of Object.keys(result)) if (key === k || (win && key.toUpperCase() === k.toUpperCase())) delete result[key];
    if (v !== undefined && v !== null) result[k] = v;
  }
  return result;
}

// A long-running command whose stdout is read line by line; the caller kills it (killTree).
export function spawnLines(cmd: string, args: readonly string[], onLine: (line: string) => void): ChildProcess {
  const [file, argv, verbatim] = target(which(cmd), args);
  const child = spawn(file, argv, { stdio: ['ignore', 'pipe', 'ignore'], windowsVerbatimArguments: verbatim, windowsHide: true });
  createInterface({ input: child.stdout!, crlfDelay: Infinity }).on('line', onLine);
  return child;
}

export function killTree(child: ChildProcess, group?: number): void {
  if (win && child.pid) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else if (group !== undefined) signalGroup(group, 'SIGKILL');
  else child.kill('SIGKILL');
}

const groups = new Set<number>();

function ungroup(pid: number | undefined): void {
  if (pid !== undefined) groups.delete(pid);
}

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {}
}

// A timed command's own process group misses the terminal's Ctrl+C, so it is passed on.
export function onInterrupt(): void {
  for (const pid of groups) signalGroup(pid, 'SIGINT');
  state.interrupted = true;
  if (state.deferred) return;
  process.exitCode = error(interrupted());
  process.stdout.write('', () => process.exit());
}

// Node can't spawn .cmd/.bat directly (CVE-2024-27980); they go through cmd.exe with every argument quoted and escaped.
export function target(file: string, args: readonly string[]): [string, string[], boolean] {
  if (!win || !/\.(cmd|bat)$/i.test(file)) return [file, [...args], false];
  const line = [file.replace(cmdMeta, '^$1'), ...args.map(cmdArg)].join(' ');
  return [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], true];
}

const cmdMeta = /([()\][%!^"`<>&|;, *?])/g;

// ponytail: escaped once; a .cmd shim that hands %* to another command re-parses metacharacters. Paths and flags
// (what stackfork passes) are safe; double-escape like cross-spawn does if an argument with & or % ever needs it.
function cmdArg(arg: string): string {
  const quoted = `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`;
  return quoted.replace(cmdMeta, '^$1');
}

// Windows: spawn finds only .exe/.com on PATH; yarn and code are .cmd shims there.
export function which(cmd: string): string {
  if (!win || path.isAbsolute(cmd)) return cmd;
  return onPath(cmd) ?? cmd;
}

// The PATH entry that runs cmd, not its realpath; null when no entry has it.
export function onPath(cmd: string): string | null {
  const exts = win ? (env('PATHEXT') ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : [''];
  for (const dir of (env('PATH') ?? '').split(path.delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const file = path.join(dir.replace(/^"|"$/g, ''), cmd + ext);
      if (isFile(file) && canRun(file)) return file;
    }
  }
  return null;
}

function canRun(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

let shPath: string | null | undefined;

// Windows: sh.exe on PATH, else Git for Windows' <Git>\bin\sh.exe found from git.exe in <Git>\cmd, \bin or \mingw64\bin.
export function sh(): string | null {
  if (shPath !== undefined) return shPath;
  if (!win) return (shPath = 'sh');
  const dirs = (env('PATH') ?? '').split(';').filter(Boolean).map((d) => d.replace(/^"|"$/g, ''));
  const found = [...dirs.map((d) => path.join(d, 'sh.exe')),
    ...dirs.filter((d) => isFile(path.join(d, 'git.exe'))).flatMap((d) => [path.resolve(d, '..', 'bin', 'sh.exe'), path.resolve(d, '..', '..', 'bin', 'sh.exe')])]
    .find(isFile);
  return (shPath = found ?? null);
}

export function must(r: Res, what: string, code?: string): Res {
  if (r.code === 0) return r;
  const e = firstLine(r.err);
  throw new Fail(`${what} failed (exit ${r.code})${e ? `: ${e}` : ''}`, code);
}

export async function git(dir: string, ...args: string[]): Promise<string> {
  const r = await run('git', ['-C', dir, ...args]);
  if (r.code === 0) return r.out.trim();
  throw new Fail(`git -C ${dir} ${args.join(' ')}: ${firstLine(r.err)}`, 'git-failed');
}

export function firstLine(s: string): string {
  return s.split('\n').map((l) => l.trim()).find((l) => l !== '') ?? '';
}

export function env(name: string): string | undefined {
  return process.env[name] || undefined;
}

export function envVar(name: string): string | undefined {
  return env(`STACKFORK_${name}`);
}

export function now(): string {
  return new Date().toISOString().slice(0, 19) + 'Z';
}

function pathEq(a: string, b: string): boolean {
  return nameKey(a) === nameKey(b);
}

export function isUnder(p: string, dir: string): boolean {
  const d = path.resolve(dir);
  const full = path.resolve(p);
  return full.length > d.length && pathEq(full.slice(0, d.length), d) && (win ? '\\/' : '/').includes(full[d.length]!);
}

export function samePath(a: string, b: string): boolean {
  return pathEq(path.resolve(a), path.resolve(b));
}

export function isFile(p: string): boolean {
  return fs.statSync(p, { throwIfNoEntry: false })?.isFile() ?? false;
}

export function isDir(p: string): boolean {
  return fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

// Node's rm clears the read-only flag Windows puts on git objects and some npm files, and retries busy ones.
export function deleteDir(dir: string): void {
  if (isDir(dir)) fs.rmSync(dir, { recursive: true, force: true, maxRetries: win ? 3 : 0 });
}

export function isCode(e: unknown, ...codes: string[]): boolean {
  return e instanceof Error && codes.includes((e as NodeJS.ErrnoException).code ?? '');
}

export function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Not cmd /c start: a dashboard URL has & in it. URLs carry tokens, so the opener's stderr, which can quote one, is dropped.
// background: macOS's open -g leaves the app behind the current window.
export async function openUrl(url: string, background = false): Promise<boolean> {
  const [cmd, args] = win ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [...(background ? ['-g'] : []), url]] : ['xdg-open', [url]];
  return (await tryRun(cmd, args, { timeoutMs: 30_000 })).code === 0;
}
