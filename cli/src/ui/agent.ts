import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tryRun } from '../proc.js';
import { cliJs, hub } from './server.js';

// sfk ui agent install|uninstall|status: a launchd agent that keeps sfk ui --no-open running after login (macOS).
const label = 'dev.stackfork.ui';
const plist = (): string => path.join(os.homedir(), 'Library', 'LaunchAgents', `${label}.plist`);
const domain = (): string => `gui/${process.getuid?.() ?? 0}`;

// The PATH entry that leads to this node, as core's nodeExe picks it: Homebrew's execPath is a versioned Cellar
// folder that the next upgrade deletes.
function nodeExe(): string {
  const real = fs.realpathSync(process.execPath);
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue;
    try {
      if (fs.realpathSync(path.join(dir, 'node')) === real) return path.join(dir, 'node');
    } catch {}
  }
  return process.execPath;
}

const xml = (s: string): string => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

function plistText(): string {
  const env: Record<string, string> = { PATH: process.env.PATH ?? '/usr/bin:/bin' };
  if (process.env.STACKFORK_HOME) env.STACKFORK_HOME = process.env.STACKFORK_HOME;
  const log = path.join(hub, 'ui', 'agent.log');
  // KeepAlive only after a failure: a second sfk ui finds the first one running and exits 0, and stays down.
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key>
  <array>${[nodeExe(), cliJs, 'ui', '--no-open'].map((a) => `<string>${xml(a)}</string>`).join('')}</array>
  <key>EnvironmentVariables</key>
  <dict>${Object.entries(env).map(([k, v]) => `<key>${k}</key><string>${xml(v)}</string>`).join('')}</dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`;
}

async function status(): Promise<{ installed: boolean; loaded: boolean; pid: number | null; plist: string }> {
  const r = await tryRun('launchctl', ['print', `${domain()}/${label}`], { timeoutMs: 30_000 });
  const pid = /^\s*pid = (\d+)/m.exec(r.out)?.[1];
  return { installed: fs.existsSync(plist()), loaded: r.code === 0, pid: pid === undefined ? null : Number(pid), plist: plist() };
}

export async function agentCmd(verb: string | undefined, fail: (code: string, message: string) => Promise<never>, say: (line: string) => void): Promise<{ data: unknown; exit?: number }> {
  if (!['install', 'uninstall', 'status'].includes(verb ?? '')) return fail('usage', 'usage: stackfork ui agent install|uninstall|status');
  if (process.platform !== 'darwin') return fail('not-supported', 'the UI agent is a launchd agent: macOS only');
  if (verb === 'status') {
    const s = await status();
    say(`${label}: ${!s.installed ? 'not installed' : s.loaded ? `loaded${s.pid ? `, pid ${s.pid}` : ', not running'}` : 'installed, not loaded'} (${s.plist})`);
    return { data: s };
  }
  // bootout first: a loaded agent keeps its old arguments until it is unloaded.
  await tryRun('launchctl', ['bootout', `${domain()}/${label}`], { timeoutMs: 30_000 });
  if (verb === 'uninstall') {
    fs.rmSync(plist(), { force: true });
    say(`${label} removed`);
    return { data: await status() };
  }
  fs.mkdirSync(path.dirname(plist()), { recursive: true });
  fs.mkdirSync(path.join(hub, 'ui'), { recursive: true, mode: 0o700 });
  fs.writeFileSync(plist(), plistText(), { mode: 0o644 });
  const r = await tryRun('launchctl', ['bootstrap', domain(), plist()], { timeoutMs: 30_000 });
  if (r.code !== 0) return fail('failed', `launchctl bootstrap ${domain()} ${plist()} failed: ${(r.err || r.out).trim().split('\n')[0] ?? ''}`);
  say(`${label} installed: sfk ui --no-open runs at login (${plist()})`);
  return { data: await status() };
}
