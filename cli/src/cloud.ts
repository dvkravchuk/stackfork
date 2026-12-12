import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expand, fail, machine, selection } from './core.js';
import { opt } from './output.js';
import { envVar, isFile } from './proc.js';

// A cloud agent session (Claude Code on the web and the like): one container per task, so the stack runs as main on
// its usual ports, with no workspaces, port windows, snapshots or registry. Cloud mode only takes features away;
// it never loosens what is the human's to run.
export type Mode = { mode: 'cloud' | 'local'; source: 'STACKFORK_MODE' | 'config' | 'CLAUDE_CODE_REMOTE' | 'default' };

export function mode(): Mode {
  const env = envVar('MODE');
  if (env === 'cloud' || env === 'local') return { mode: env, source: 'STACKFORK_MODE' };
  let set: string | undefined;
  try {
    set = opt(machine().mode);
  } catch {}
  if (set === 'cloud' || set === 'local') return { mode: set, source: 'config' };
  if (cloudSession()) return { mode: 'cloud', source: 'CLAUDE_CODE_REMOTE' };
  return { mode: 'local', source: 'default' };
}

export const isCloud = (): boolean => mode().mode === 'cloud';

// A session in one of Claude Code's cloud environments: CLAUDE_CODE_REMOTE=true with the environment's type, which a
// session on the user's own machine (Remote Control included) doesn't have, so local work never turns into cloud mode.
// The hooks trust only this, Claude Code's own environment: an agent can set STACKFORK_MODE in a command or write
// config.json, but not this.
export const cloudSession = (): boolean => process.env.CLAUDE_CODE_REMOTE === 'true' && !!process.env.CLAUDE_CODE_REMOTE_ENVIRONMENT_TYPE;

// cloud-<8 hex>: from the session id, so every start of one session has the same name; {workspace} in the stack's
// templates and hooks becomes it, so parallel cloud sessions don't share queues or topics on a shared system.
export function cloudName(): string {
  const id = process.env.CLAUDE_CODE_REMOTE_SESSION_ID || process.env.CLAUDE_CODE_SESSION_ID || envVar('SESSION') || os.hostname();
  return `cloud-${crypto.createHash('sha256').update(id).digest('hex').slice(0, 8)}`;
}

// A command that makes or tends a workspace, or needs a human at the machine, has no place in a cloud session.
export function notInCloud(what: string, why: string): void {
  if (isCloud()) fail(`${what} is not available in a cloud session: ${why} (mode: cloud from ${mode().source})`, 'cloud');
}

const skipDirs = new Set(['node_modules', '.git', 'bin', 'obj', '.aspire', '.venv', 'dist', 'target', '.workspaces']);

// The stack folders (with stack.jsonc) at dir and up to two levels below it: a multi-repo cloud session starts in the
// folder above its clones, and a stack is a clone of its own or a folder in one.
export function findStacks(dir: string, depth = 2): string[] {
  const found: string[] = [];
  const walk = (d: string, left: number): void => {
    if (isFile(path.join(d, 'stack.jsonc'))) found.push(d);
    if (left === 0) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory() && !skipDirs.has(e.name) && !e.name.startsWith('.')) walk(path.join(d, e.name), left - 1);
    }
  };
  walk(path.resolve(dir), depth);
  return found;
}

// In cloud mode a stack needs no registration: --stack or STACKFORK_STACK as a folder, else the one stack.jsonc found
// from the current directory. Nothing is written. Several found: an error that lists them.
let found: string[] | undefined;

// A session working inside a stack folder: the nearest one above the current directory.
function ancestorStack(dir: string): string[] | undefined {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    if (isFile(path.join(d, 'stack.jsonc'))) return [d];
    if (path.dirname(d) === d) return undefined;
  }
}

export function cloudStacks(registered: Map<string, string>): Map<string, string> {
  const all = new Map(registered);
  const want = selection.flag ?? envVar('STACK');
  const add = (dir: string): void => {
    const name = path.basename(dir).toLowerCase();
    if (![...all.values()].includes(dir)) all.set(all.has(name) ? `${name}-${all.size}` : name, dir);
  };
  if (want !== undefined) {
    if (all.has(want)) return all;
    const dir = path.resolve(expand(want));
    if (isFile(path.join(dir, 'stack.jsonc'))) add(dir);
    return all;
  }
  if (all.size > 0) return all;
  found ??= ancestorStack(process.cwd()) ?? findStacks(process.cwd());
  if (found.length > 1) {
    fail(`several stacks under ${process.cwd()}: ${found.join(', ')}; set STACKFORK_STACK to the folder of the one to run`, 'no-stack');
  }
  for (const dir of found) add(dir);
  return all;
}
