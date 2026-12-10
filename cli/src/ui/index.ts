import { execFile, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { killTree, openUrl, spawnLines } from '../proc.js';
import { agentCmd } from './agent.js';
import { cliJs, log, serve, tokenFile } from './server.js';

const json = process.argv.includes('--json');

// cli.ts turns only core's Fail into an error line, and the UI imports nothing from core: so it writes its own.
function refuse(code: string, message: string): Promise<never> {
  const exit = code === 'usage' ? 2 : 1;
  if (json) process.stdout.write(JSON.stringify({ schema: 1, type: 'error', code, message }) + '\n', () => process.exit(exit));
  else process.stderr.write(`stackfork: ${message}\n`, () => process.exit(exit));
  return new Promise(() => {});
}

function say(line: string, event: Record<string, unknown>): void {
  if (json) process.stdout.write(JSON.stringify({ schema: 1, type: 'progress', ...event }) + '\n');
  else console.log(line);
}

function savedPort(): Promise<number> {
  return new Promise((resolve) => {
    execFile(process.execPath, [cliJs, 'settings', 'get', 'ui.port', '--json'], { timeout: 30_000 }, (_e, out) => {
      try {
        const v = (JSON.parse(String(out).trim().split('\n').at(-1) ?? '') as { data?: { value?: unknown } }).data?.value;
        resolve(typeof v === 'number' ? v : 7311);
      } catch {
        resolve(7311);
      }
    });
  });
}

// The token of a stackfork UI already answering on the port.
async function running(port: number): Promise<string | undefined> {
  let token: string;
  try {
    token = fs.readFileSync(tokenFile, 'utf8').trim();
  } catch {
    return undefined;
  }
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/hello`, { headers: { 'X-Stackfork-Token': token }, signal: AbortSignal.timeout(3000) });
    return r.ok ? token : undefined;
  } catch {
    return undefined;
  }
}

// ls --follow and doctor --follow while the UI runs, so sfk ls and sfk doctor --cached answer from their files.
// One that exits, or finds another watcher running, starts again a minute after its last start.
function keepWatchers(): void {
  const kids = new Set<ChildProcess>();
  for (const cmd of ['ls', 'doctor']) {
    const start = (): void => {
      const began = Date.now();
      const c = spawnLines(process.execPath, [cliJs, cmd, '--follow', '--json'], () => {});
      kids.add(c);
      let ended = false;
      const end = (): void => {
        if (ended) return;
        ended = true;
        kids.delete(c);
        setTimeout(start, Math.max(0, began + 60_000 - Date.now()));
      };
      c.on('error', end).on('close', end);
    };
    start();
  }
  // SIGTERM lets the ls watcher stop its aspire followers; Windows has no signals, so the whole tree goes.
  process.on('exit', () => {
    for (const c of kids) if (process.platform === 'win32') killTree(c);
    else c.kill('SIGTERM');
  });
  for (const sig of ['SIGTERM', 'SIGHUP'] as const) process.on(sig, () => process.exit(0));
}

export async function uiCmd(rest: string[]): Promise<{ data: unknown; exit?: number }> {
  // Inside Claude it never starts a server and never reads or prints a token.
  if (process.env.CLAUDECODE) return refuse('human-only', 'stackfork ui is run by the human in a terminal of their own, not inside a Claude session');
  if (rest[0] === 'agent') {
    if (rest.length > 2) return refuse('usage', 'usage: stackfork ui agent install|uninstall|status');
    return agentCmd(rest[1], refuse, (line) => json || console.log(line));
  }
  let port: number | undefined;
  let open = true;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--no-open') open = false;
    else if (a === '--port' && /^\d{1,5}$/.test(rest[i + 1] ?? '') && Number(rest[i + 1]) > 0 && Number(rest[i + 1]) < 65536) port = Number(rest[++i]);
    else return refuse('usage', a === '--port' ? '--port needs a port number' : `unexpected argument '${a}' (stackfork ui [--port <n>] [--no-open])`);
  }
  port ??= await savedPort();
  const url = `http://127.0.0.1:${port}/`;
  let token = await running(port);
  const reused = token !== undefined;
  if (token === undefined) {
    try {
      token = await serve(port);
    } catch (e) {
      const taken = (e as NodeJS.ErrnoException).code === 'EADDRINUSE';
      return refuse(taken ? 'exists' : 'failed', taken
        ? `port ${port} is taken by another program (stackfork settings set ui.port <n>, or --port <n>)`
        : `could not start the UI on port ${port}: ${(e as Error).message}`);
    }
    say(`stackfork ui on ${url} (Ctrl+C stops it; jobs it started keep running)`, { step: 'serve', status: 'start', url });
    keepWatchers();
  } else say(`stackfork ui already runs on ${url}`, { step: 'serve', status: 'done', url });
  if (open && !(await openUrl(`${url}#t=${token}`))) {
    log('could not open a browser');
    say('could not open a browser; run stackfork ui again to retry', { step: 'open', status: 'done', ok: false });
  }
  if (reused) return { data: { url, port, reused: true } };
  return new Promise(() => {});
}
