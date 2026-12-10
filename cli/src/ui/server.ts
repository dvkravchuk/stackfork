import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allow } from './allow.js';
import { notFound, pageFor } from './pages/index.js';

// core.ts's rule, repeated: the UI imports nothing from core.
export const hub = process.env.STACKFORK_HOME
  ? path.resolve(process.env.STACKFORK_HOME)
  : process.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'stackfork')
    : path.join(os.homedir(), '.stackfork');
export const uiDir = path.join(hub, 'ui');
export const tokenFile = path.join(uiDir, 'token');
export const cliJs = fileURLToPath(new URL('../cli.js', import.meta.url));
const jobsDir = path.join(uiDir, 'jobs');
const LIMIT = 65_536;

type Line = { [key: string]: unknown };

export function log(line: string): void {
  try {
    fs.mkdirSync(uiDir, { recursive: true, mode: 0o700 });
    fs.appendFileSync(path.join(uiDir, 'ui.log'), `${new Date().toISOString()} ${line}\n`);
  } catch {}
}

function childEnv(stack: string | undefined): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.STACKFORK_WS;
  if (stack !== undefined) env.STACKFORK_STACK = stack;
  return env;
}

function lines(text: string): Line[] {
  return text.split('\n').filter((l) => l.trim() !== '').map((l): Line => {
    try {
      const j = JSON.parse(l) as unknown;
      if (j !== null && typeof j === 'object' && !Array.isArray(j)) return j as Line;
    } catch {}
    return { type: 'text', line: l };
  });
}

// ponytail: one 5-minute cap for every read and run; a job has none.
function run(argv: string[], stack: string | undefined, aspire: boolean, stdin?: string): Promise<{ exit: number | null; lines?: Line[]; text?: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cliJs, ...argv, ...(aspire ? [] : ['--json'])],
      { cwd: os.homedir(), env: childEnv(stack), stdio: [stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], windowsHide: true });
    child.stdin?.on('error', () => {});
    child.stdin?.end(stdin);
    let out = '';
    let err = '';
    child.stdout!.on('data', (d: Buffer) => (out += d.toString('utf8')));
    child.stderr!.on('data', (d: Buffer) => (err += d.toString('utf8')));
    const timer = setTimeout(() => child.kill('SIGKILL'), 300_000);
    const end = (exit: number | null): void => {
      clearTimeout(timer);
      resolve(aspire ? { exit, text: out + err } : { exit, lines: [...lines(out), ...lines(err).map((l) => ({ ...l, stream: 'stderr' }))] });
    };
    child.on('error', (e) => {
      err += e.message;
      end(null);
    });
    child.on('close', end);
  });
}

// ui.theme from config.json, read for each page so it opens in the saved theme instead of flashing.
function theme(): string {
  try {
    const t = (JSON.parse(fs.readFileSync(path.join(hub, 'config.json'), 'utf8')) as { ui?: { theme?: unknown } }).ui?.theme;
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch {
    return 'system';
  }
}

function alive(pid: unknown): boolean {
  if (typeof pid !== 'number') return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

// Detached, with its output in a file: a UI restart neither kills a job nor loses what it printed.
// Jobs still running, so a reloaded page can follow them and a second click joins the first run.
function liveJobs(): { n: number; argv: string[]; stack: string | null }[] {
  let names: string[];
  try {
    names = fs.readdirSync(jobsDir).filter((f) => /^\d+\.json$/.test(f));
  } catch {
    return [];
  }
  return names.flatMap((f) => {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(jobsDir, f), 'utf8')) as Line;
      return m.exit === undefined && alive(m.pid) ? [{ n: parseInt(f, 10), argv: m.argv as string[], stack: (m.stack as string | null) ?? null }] : [];
    } catch {
      return [];
    }
  });
}

function startJob(argv: string[], stack: string | undefined): number {
  const same = liveJobs().find((j) => JSON.stringify(j.argv) === JSON.stringify(argv) && j.stack === (stack ?? null));
  if (same) return same.n;
  fs.mkdirSync(jobsDir, { recursive: true, mode: 0o700 });
  let n =Math.max(0, ...fs.readdirSync(jobsDir).map((f) => parseInt(f, 10)).filter(Number.isFinite)) + 1;
  let fd: number;
  for (;;) {
    try {
      fd = fs.openSync(path.join(jobsDir, `${n}.ndjson`), 'wx', 0o600);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      n++;
    }
  }
  const meta = path.join(jobsDir, `${n}.json`);
  const child = spawn(process.execPath, [cliJs, ...argv, '--json'],
    { cwd: os.homedir(), env: childEnv(stack), stdio: ['ignore', fd, fd], detached: true, windowsHide: true });
  fs.closeSync(fd);
  const info = { argv, stack: stack ?? null, pid: child.pid ?? null, started: new Date().toISOString() };
  fs.writeFileSync(meta, JSON.stringify(info));
  child.on('exit', (exit) => fs.writeFileSync(meta, JSON.stringify({ ...info, exit })));
  child.on('error', () => {});
  child.unref();
  log(`job ${n}: ${argv.join(' ')}`);
  return n;
}

function readJob(n: number, from: number): Line | undefined {
  const file = path.join(jobsDir, `${n}.ndjson`);
  if (!fs.existsSync(file)) return undefined;
  const text = fs.readFileSync(file, 'utf8');
  // The last line can still be half written.
  const all = lines(text.slice(0, text.lastIndexOf('\n') + 1));
  let meta: Line = {};
  try {
    meta = JSON.parse(fs.readFileSync(path.join(jobsDir, `${n}.json`), 'utf8')) as Line;
  } catch {}
  const last = all.at(-1)?.type;
  const done = last === 'result' || last === 'error' || meta.exit !== undefined || !alive(meta.pid);
  return { argv: meta.argv ?? null, lines: all.slice(from), next: all.length, done, exit: meta.exit ?? null };
}

export async function serve(port: number): Promise<string> {
  const token = crypto.randomBytes(24).toString('hex');
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  const reads = new Map<string, ReturnType<typeof run>>();

  const server = http.createServer((req, res) => {
    const send = (code: number, body: unknown, type = 'application/json'): void => {
      res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    const origin = req.headers.origin;
    if (!hosts.includes(req.headers.host ?? '') || (origin !== undefined && !hosts.some((h) => origin === `http://${h}`))) return send(403, { error: 'not a local request' });
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      const ctx = { theme: theme(), home: os.homedir(), hub };
      const html = pageFor(url.pathname, ctx);
      return html === undefined ? send(404, notFound(ctx), 'text/html') : send(200, html, 'text/html');
    }
    if (!url.pathname.startsWith('/api/')) return send(404, { error: 'not found' });
    const given = Buffer.from(String(req.headers['x-stackfork-token'] ?? ''));
    if (given.length !== token.length || !crypto.timingSafeEqual(given, Buffer.from(token))) return send(403, { error: 'missing or wrong token' });
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (d: Buffer) => {
      size += d.length;
      if (size <= LIMIT) chunks.push(d);
    });
    req.on('end', () => {
      void (async () => {
        if (size > LIMIT) return send(413, { error: 'The UI sends at most 64 KB; edit a bigger file in your editor.' });
        const job = /^\/api\/jobs\/(\d+)$/.exec(url.pathname);
        if (req.method === 'GET' && url.pathname === '/api/hello') return send(200, { ok: true });
        if (req.method === 'GET' && url.pathname === '/api/jobs') return send(200, liveJobs());
        if (req.method === 'GET' && job) {
          const r = readJob(Number(job[1]), Math.max(0, Number(url.searchParams.get('from')) || 0));
          return r === undefined ? send(404, { error: `no job ${job[1]}` }) : send(200, r);
        }
        if (req.method !== 'POST' || url.pathname !== '/api/sfk') return send(404, { error: `no ${req.method} ${url.pathname}` });
        let body: { argv?: unknown; stdin?: unknown; stack?: unknown };
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as typeof body;
          if (body === null || typeof body !== 'object') throw new SyntaxError();
        } catch {
          return send(400, { error: 'the body is not a JSON object' });
        }
        const stack = body.stack ?? undefined;
        if (stack !== undefined && (typeof stack !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(stack))) return send(400, { error: 'stack is not a stack name' });
        const ok = allow(body.argv);
        // stdin only for config write and config secret, which always get one: an empty file is never written by accident.
        const why = typeof ok === 'string' ? ok
          : ok.stdin !== (body.stdin !== undefined) ? (ok.stdin ? 'this command needs its text in stdin' : 'this command takes no stdin')
          : body.stdin !== undefined && typeof body.stdin !== 'string' ? 'stdin must be a string' : undefined;
        if (why !== undefined) {
          log(`refused: ${JSON.stringify(body.argv)} (${why})`);
          return send(403, { error: why, code: 'not-allowed' });
        }
        const argv = body.argv as string[];
        const { kind, aspire } = ok as Exclude<typeof ok, string>;
        const stdin = body.stdin as string | undefined;
        if (kind === 'job') return send(200, { job: startJob(argv, stack) });
        const key = JSON.stringify([argv, stack]);
        let p = kind === 'read' ? reads.get(key) : undefined;
        if (p === undefined) {
          const t = Date.now();
          p = run(argv, stack, aspire, stdin);
          if (kind === 'read') {
            reads.set(key, p);
            void p.finally(() => reads.delete(key));
          }
          void p.then((r) => log(`${argv.join(' ')}${stack ? ` (stack ${stack})` : ''}: exit ${r.exit}, ${Date.now() - t} ms`));
        }
        send(200, await p);
      })().catch((e: unknown) => {
        log(`error: ${e instanceof Error ? e.stack : String(e)}`);
        if (!res.headersSent) send(500, { error: e instanceof Error ? e.message : String(e) });
      });
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  fs.mkdirSync(uiDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(tokenFile, token, { mode: 0o600 });
  fs.chmodSync(tokenFile, 0o600);
  log(`listening on 127.0.0.1:${port} (pid ${process.pid})`);
  return token;
}
