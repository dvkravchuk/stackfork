import fs from 'node:fs';
import path from 'node:path';
import { alive, claudeDir, cliJs, coreFiles, entryStack, home, hub, isId, loadWs, mainCheckout, nameEq, nameKey, nodeExe, P, packageSkills, pkgDir, readRegistry, stackOfWs, stacks, useStack, win, wsAt, wss, type Result, type Ws } from './core.js';
import { isObj, objs, opt, parseJsonc, readText, say, strArr, warn, writeJson, type Json, type JsonObject } from './output.js';
import { cloudName, cloudSession } from './cloud.js';
import { envVar, firstLine, isDir, isFile, isUnder, openUrl, run, samePath, tryRun } from './proc.js';

export function writeClaudeSettings(id: string, ws: string): void {
  writeJson(path.join(ws, '.claude', 'settings.local.json'), claudeSettings(id));
  warnNpx(id);
}

// npm deletes its npx cache when it cleans or updates it, and hooks pointing there then quietly stop working.
function warnNpx(id: string): void {
  if (cliJs.split(/[\\/]/).includes('_npx')) warn('npx-cache', `hooks point into the npx cache; npm i -g stackfork and run stackfork up ${id}`);
}

// The Aspire MCP tools that act on a running AppHost, which can be another stack's; its docs tools stay allowed.
const aspireDeny = ['list_resources', 'list_console_logs', 'list_structured_logs', 'list_traces', 'list_trace_structured_logs',
  'execute_resource_command', 'select_apphost', 'list_apphosts'].map((t) => `mcp__aspire__${t}`);

// What a workspace session may not run: the human-only commands (refused under CLAUDECODE anyway) and `settings set`
// and `ui`, which are free for the human but not a workspace's business. The second form catches an option first.
const humanCmds = ['stacks add', 'stacks rm', 'modules enable', 'modules disable', 'settings set', 'ui'];
const humanDeny = ['sfk', 'stackfork'].flatMap((bin) => humanCmds.flatMap((c) => [`Bash(${bin} ${c}:*)`, `Bash(${bin} -* ${c}*)`]));

function claudeSettings(id: string): JsonObject {
  const deny: Json[] = [];
  const editDeny = (dir: string): void => {
    for (const tool of ['Edit', 'Write']) deny.push(`${tool}(${rulePath(dir)}/**)`);
  };
  for (const r of P().repos) editDeny(mainCheckout(r.folder));
  deny.push(...stackDeny());
  // The hub holds the registry, config.json and every snapshot; .claude and the package hold what the hooks run.
  for (const dir of [hub, path.join(P().workspaces, id, '.claude'), pkgDir, ...skillLinks()]) editDeny(dir);
  deny.push(`Read(${rulePath(P().secretsFile)})`, `Read(${rulePath(path.join(hub, 'ui'))}/**)`, ...humanDeny, ...aspireDeny);
  const hook = (matcher: string | undefined, name: string): JsonObject => ({
    ...(matcher === undefined ? {} : { matcher }),
    hooks: [{ type: 'command', command: nodeExe(), args: [cliJs, 'hook', name] }],
  });
  return {
    // A session started without the shell's STACKFORK_HOME (Claude Desktop) still finds this workspace's registry.
    env: { STACKFORK_WS: id, ...(process.env.STACKFORK_HOME ? { STACKFORK_HOME: hub } : {}) },
    permissions: { deny },
    hooks: {
      PreToolUse: [hook('Edit|Write|MultiEdit|NotebookEdit', 'require-branch'),
        hook('Bash|PowerShell|Monitor|mcp__terminal__run_in_terminal', 'block-main-checkout')],
      SessionStart: [hook(undefined, 'session-start')],
    },
  };
}

// The links `stacks add` makes in Claude's skills folder: the package's skills and the stack's own.
function skillLinks(): string[] {
  return [...packageSkills, ...P().skills.map((k) => path.basename(path.resolve(P().stackDir, k)))].map((n) => path.join(claudeDir(), 'skills', n));
}

// Hooks written by a node or package that has moved since (an update, nvm) are pointed at this node and cli.js, and
// the deny list is rewritten whole from this CLI's rules. Allow, ask, env and other hooks are kept.
export function repointHooks(root: string, id: string, write = true): boolean {
  const file = path.join(root, '.claude', 'settings.local.json');
  if (!isFile(file)) return false;
  const j = parseJsonc(readText(file), file);
  if (!isObj(j)) return false;
  let changed = false;
  const perms = isObj(j.permissions) ? j.permissions : (j.permissions = {});
  const deny = (claudeSettings(id).permissions as JsonObject).deny;
  if (JSON.stringify(perms.deny) !== JSON.stringify(deny)) {
    perms.deny = deny;
    changed = true;
  }
  for (const hook of Object.values(isObj(j.hooks) ? j.hooks : {}).flatMap(objs).flatMap((m) => objs(m.hooks))) {
    const rest = cliArgs(hook);
    if (rest?.[0] !== 'hook') continue;
    const want = [cliJs, ...rest];
    if (hook.command === nodeExe() && JSON.stringify(strArr(hook.args)) === JSON.stringify(want)) continue;
    hook.command = nodeExe();
    hook.args = want;
    changed = true;
  }
  if (!write) return changed;
  if (changed) writeJson(file, j);
  warnNpx(path.basename(root));
  return changed;
}

// Every workspace of every stack, each with its own stack: its hooks and denies rewritten. Starts nothing, deletes nothing.
export async function heal(): Promise<Result> {
  const done: JsonObject[] = [];
  for (const [id, e] of Object.entries(wss(readRegistry()))) {
    const root = isObj(e) ? opt(e.root) : undefined;
    try {
      useStack(entryStack(e));
      const ws = root ?? path.join(P().workspaces, id);
      if (!isDir(ws)) continue;
      const changed = repointHooks(ws, id);
      say(`${id}: ${changed ? 'hooks and denies rewritten' : 'ok'}`);
      done.push({ id, stack: P().name, changed });
    } catch (err) {
      warn('heal-failed', `${id}: ${(err as Error).message}`);
      done.push({ id, error: (err as Error).message });
    }
  }
  return { data: { workspaces: done }, exit: done.some((d) => d.error !== undefined) ? 1 : 0 };
}

// A stackfork hook's arguments after the CLI: the binary form (stackfork hook x) or node + cli.js.
function cliArgs(hook: JsonObject): string[] | undefined {
  const args = strArr(hook.args);
  if (nameEq(path.posix.parse((opt(hook.command) ?? '').replaceAll('\\', '/')).name, 'stackfork')) return args;
  return args.length > 0 && path.posix.basename(args[0]!.replaceAll('\\', '/')) === 'cli.js' ? args.slice(1) : undefined;
}

export type Waiting = { for: string; tool: string | null; detail: string | null; since: string | null };
export type Session = { id: string; source: 'desktop' | 'cli'; title: string; createdAt: string | null; lastActivityAt: string | null; archived: boolean; cwd: string;
  waiting: Waiting | null };

// No Claude Desktop on Linux.
export function claudeDesktopDir(): string | undefined {
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Claude');
  if (win) return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Claude');
  return undefined;
}

// Neither format is documented: a file that doesn't parse is skipped and counted. A CLI transcript a Desktop session
// runs on (cliSessionId) or ran on before a /clear or a rewind (priorCliSessionIds) is that session. cli false: Desktop
// sessions only, without reading the transcripts.
export function claudeSessions(scope: string[], cli = true): { sessions: Session[]; skipped: number } {
  const inScope = (p: string | undefined): p is string => p !== undefined && path.isAbsolute(p) && scope.some((d) => samePath(p, d) || isUnder(p, d));
  const sessions: Session[] = [];
  const linked = new Set<string>();
  let skipped = 0;
  const states = liveStates();
  const desktop = claudeDesktopDir();
  for (const file of desktop === undefined ? [] : filesAt(path.join(desktop, 'claude-code-sessions'), 2, /^local_.*\.json$/)) {
    try {
      const j = JSON.parse(readText(file)) as Json;
      if (!isObj(j) || typeof j.sessionId !== 'string') throw new SyntaxError();
      const prior = Array.isArray(j.priorCliSessionIds) ? j.priorCliSessionIds : [];
      for (const id of [j.cliSessionId, ...prior].map(opt)) if (id) linked.add(id);
      const cwd = [opt(j.cwd), opt(j.originCwd)].find(inScope);
      if (cwd === undefined) continue;
      sessions.push({ id: j.sessionId, source: 'desktop', title: opt(j.title) ?? '', createdAt: iso(j.createdAt), lastActivityAt: iso(j.lastActivityAt),
        archived: j.isArchived === true, cwd, waiting: waitingOf(states.get(j.sessionId)) });
    } catch {
      skipped++;
    }
  }
  // Claude Code names a project folder after its path with every other character than a letter or digit as '-'. That
  // loses information, so the folders are picked loosely and each transcript's own cwd decides.
  const prefixes = scope.map((d) => nameKey(path.resolve(d).replace(/[^a-zA-Z0-9]/g, '-')));
  const projects = path.join(claudeDir(), 'projects');
  const dirs = cli && isDir(projects) ? fs.readdirSync(projects).filter((n) => prefixes.some((p) => nameKey(n) === p || nameKey(n).startsWith(p + '-'))) : [];
  for (const file of dirs.flatMap((d) => filesAt(path.join(projects, d), 0, /\.jsonl$/))) {
    const id = path.basename(file, '.jsonl');
    if (linked.has(id)) continue;
    const t = transcript(file);
    if (t === undefined) skipped++;
    else if (inScope(t.cwd)) sessions.push({ id, source: 'cli', archived: false, ...t, cwd: t.cwd, waiting: waitingOf(states.get(id)) });
  }
  const at = (s: Session): number => (s.lastActivityAt === null ? 0 : Date.parse(s.lastActivityAt));
  return { sessions: sessions.sort((a, b) => at(b) - at(a)), skipped };
}

// Claude Code's own status file per running process, keyed by its Desktop session (hostSessionId) and its transcript
// (sessionId). Undocumented: when it changes, waiting reads as null; it never invents a wait.
// ponytail: a reused pid reads as alive; compare the file's procStart if a stale file ever shows a wait.
function liveStates(): Map<string, JsonObject> {
  const states = new Map<string, JsonObject>();
  for (const file of filesAt(path.join(claudeDir(), 'sessions'), 0, /^\d+\.json$/)) {
    let j: Json;
    try {
      j = JSON.parse(readText(file)) as Json;
    } catch {
      continue;
    }
    if (!isObj(j) || typeof j.pid !== 'number' || !alive(j.pid)) continue;
    for (const key of [opt(j.hostSessionId), opt(j.sessionId)]) if (key && states.get(key)?.status !== 'waiting') states.set(key, j);
  }
  return states;
}

function waitingOf(state: JsonObject | undefined): Waiting | null {
  const label = state?.status === 'waiting' ? opt(state.waitingFor) : undefined;
  if (!label) return null;
  const id = opt(state!.sessionId);
  const projects = path.join(claudeDir(), 'projects');
  const file = id && /^[\w-]+$/.test(id) && isDir(projects) ? fs.readdirSync(projects).map((d) => path.join(projects, d, `${id}.jsonl`)).find(isFile) : undefined;
  const asks = file === undefined ? undefined : pending(file);
  return { for: label, tool: asks?.tool ?? null, detail: asks?.detail ?? null, since: iso(state!.statusUpdatedAt) };
}

// The first tool call in a transcript's last 64 KB with no result yet: the one a prompt asks about.
function pending(file: string): { tool: string | null; detail: string | null } | undefined {
  let tail: string;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const size = fs.fstatSync(fd).size;
      const b = Buffer.alloc(Math.min(size, 64 * 1024));
      tail = b.subarray(0, fs.readSync(fd, b, 0, b.length, size - b.length)).toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return undefined;
  }
  // The prompt is for the latest message with a call still open, not an older one a cancelled turn left without a result.
  const done = new Set<string>();
  const calls: { msg: string; c: JsonObject }[] = [];
  records(tail).forEach((r, i) => {
    const msg = (isObj(r.message) ? opt(r.message.id) : undefined) ?? String(i);
    for (const c of isObj(r.message) ? objs(r.message.content) : []) {
      if (c.type === 'tool_use') calls.push({ msg, c });
      else if (c.type === 'tool_result' && typeof c.tool_use_id === 'string') done.add(c.tool_use_id);
    }
  });
  const unanswered = calls.filter((x) => !done.has(opt(x.c.id) ?? ''));
  const call = unanswered.find((x) => x.msg === unanswered.at(-1)?.msg)?.c;
  if (call === undefined) return undefined;
  const input = isObj(call.input) ? call.input : {};
  const detail = opt(input.command) ?? opt(input.file_path) ?? opt(input.url) ?? opt(input.description);
  return { tool: opt(call.name) ?? null, detail: detail === undefined ? null : detail.replace(/\s+/g, ' ').trim().slice(0, 80) };
}

function records(t: string): JsonObject[] {
  return t.split('\n').flatMap((l) => {
    try {
      const j = JSON.parse(l) as Json;
      return isObj(j) ? [j] : [];
    } catch {
      return [];
    }
  });
}

// Files exactly depth folders below dir.
function filesAt(dir: string, depth: number, name: RegExp): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((e) => (depth > 0 ? (e.isDirectory() ? filesAt(path.join(dir, e.name), depth - 1, name) : [])
    : e.isFile() && name.test(e.name) ? [path.join(dir, e.name)] : []));
}

function iso(v: Json | undefined): string | null {
  const d = typeof v === 'number' || typeof v === 'string' ? new Date(v) : undefined;
  return d === undefined || Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// ponytail: reads only the first and last 64 KB of a transcript (they run to many MB); a title set in between is missed.
function transcript(file: string): Omit<Session, 'id' | 'source' | 'archived' | 'cwd' | 'waiting'> & { cwd: string | undefined } | undefined {
  const chunk = 64 * 1024;
  let head: string;
  let tail: string;
  let mtime: Date;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const size = fs.fstatSync(fd).size;
      mtime = fs.fstatSync(fd).mtime;
      const read = (from: number, length: number): string => {
        const b = Buffer.alloc(length);
        return b.subarray(0, fs.readSync(fd, b, 0, length, from)).toString('utf8');
      };
      head = read(0, Math.min(size, chunk));
      tail = size > chunk ? read(Math.max(chunk, size - chunk), Math.min(chunk, size - chunk)) : '';
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return undefined;
  }
  const first = records(head);
  const all = [...first, ...records(tail)];
  if (all.length === 0) return undefined;
  const named = all.filter((r) => opt(r.customTitle) ?? opt(r.summary)).at(-1);
  const asked = first.map((r) => (r.type === 'user' && isObj(r.message) ? said(r.message.content) : undefined)).find((s) => s !== undefined && !s.startsWith('<'));
  const title = (named ? opt(named.customTitle) ?? opt(named.summary) : asked) ?? '';
  const times = all.map((r) => iso(r.timestamp)).filter((t) => t !== null);
  return {
    title: title.replace(/\s+/g, ' ').trim().slice(0, 80),
    createdAt: times[0] ?? null,
    lastActivityAt: times.at(-1) ?? mtime.toISOString(),
    cwd: all.map((r) => opt(r.cwd)).find((c) => c !== undefined),
  };
}

function said(content: Json | undefined): string | undefined {
  return opt(content) ?? objs(content).map((c) => (c.type === 'text' ? opt(c.text) : undefined)).find((t) => t !== undefined);
}

export async function openClaude(folders: string[], session: string | undefined, fresh: boolean): Promise<{ ok: boolean; detail: string }> {
  const desktop = claudeDesktopDir();
  const hasDesktop = desktop !== undefined && isDir(desktop);
  if (session !== undefined) {
    const known = claudeSessions(folders, !session.startsWith('local_')).sessions.find((s) => s.id === session);
    if (known?.source === 'cli' || (known === undefined && !session.startsWith('local_'))) {
      const r = await tryRun('claude', ['--desktop', '--resume', session], { cwd: known?.cwd ?? folders[0], timeoutMs: 60_000 });
      return { ok: r.code === 0, detail: `cli session ${session}${r.code === 0 ? '' : `: ${firstLine(r.err) || `exit ${r.code}`}`}` };
    }
    return opened(`claude://code/continue?session=${uriPart(session)}`, `session ${session}`);
  }
  if (!hasDesktop) return opened(`claude-cli://open?cwd=${uriPart(folders[0]!)}`, 'new cli session');
  const last = fresh ? undefined : claudeSessions(folders, false).sessions.find((s) => s.source === 'desktop' && !s.archived && folders.some((f) => samePath(f, s.cwd)));
  return last ? opened(`claude://code/continue?session=${uriPart(last.id)}`, `session ${last.id}`)
    : opened(`claude://code/new?folder=${uriPart(folders[0]!)}`, 'new session');
}

async function opened(url: string, detail: string): Promise<{ ok: boolean; detail: string }> {
  return (await openUrl(url)) ? { ok: true, detail } : { ok: false, detail: `${detail}: the opener failed` };
}

// encodeURIComponent leaves !'()* unescaped.
function uriPart(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

// The stack folder minus core's own files, which a workspace session may edit. An entry added after the last new/up
// stays open until the next up or heal.
function stackDeny(): string[] {
  const dir = P().stackDir;
  const entries = new Map(fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() || !coreFiles.includes(e.name))
    .map((e) => [e.name, e.isDirectory()]));
  return [...entries].map(([name, isDir]) => rulePath(path.join(dir, name)) + (isDir ? '/**' : '')).sort()
    .flatMap((e) => ['Edit', 'Write'].map((tool) => `${tool}(${e})`));
}

export function rulePath(abs: string): string {
  if (isUnder(abs, home)) return '~/' + path.relative(home, abs).replaceAll('\\', '/');
  const p = abs.replaceAll('\\', '/');
  return win ? `//${p[0]!.toLowerCase()}${p.slice(2)}` : '/' + p;
}

const hooks = ['require-branch', 'block-main-checkout', 'session-start'];

// Every failure exits 0, so a broken hook never blocks the tool call or the session.
export async function hook(args: string[]): Promise<number> {
  const name = args[0];
  if (args.length !== 1 || !hooks.includes(name!)) {
    console.error(`usage: stackfork hook ${hooks.join('|')} (reads the hook JSON on stdin)`);
    return 1;
  }
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '')) as Json;
    if (!isObj(input)) return 0;
    // A cloud session has no workspaces and no main checkouts to guard: its clones are the task's own.
    if (cloudSession()) return name === 'session-start' ? await cloudSessionStart(input) : 0;
    return name === 'require-branch' ? await requireBranch(input) : name === 'session-start' ? await sessionStart(input) : blockMainCheckout(input);
  } catch {
    return 0;
  }
}

async function requireBranch(input: JsonObject): Promise<number> {
  const tool = isObj(input.tool_input) ? input.tool_input : undefined;
  let file = opt(tool?.file_path) ?? opt(tool?.notebook_path);
  if (!file) return 0;
  const cwd = opt(input.cwd);
  file = path.resolve(cwd || process.cwd(), file);
  const w = wsAt(file);
  if (!w) return 0;

  for (const { folder } of w.repos) {
    const wt = path.join(w.root, 'repos', folder);
    if (!isUnder(file, wt)) continue;
    const head = await run('git', ['-C', wt, 'symbolic-ref', '-q', 'HEAD']);
    if (head.code === 0) return warnUpstream(wt, folder, w.id, head.out.trim());
    if (head.code !== 1) return 0;
    const busy = (await run('git', ['-C', wt, 'rev-parse', '--git-path', 'rebase-merge', '--git-path', 'rebase-apply', '--git-path', 'BISECT_LOG',
      '--git-path', 'MERGE_HEAD', '--git-path', 'CHERRY_PICK_HEAD', '--git-path', 'REVERT_HEAD'])).out;
    if (busy.split('\n').map((p) => p.trim()).some((p) => p !== '' && fs.existsSync(path.resolve(wt, p)))) return 0;
    return block(`${folder} in workspace ${w.id} is on a detached HEAD. Create a branch for this change first ` +
      `(git -C ${wt} switch -c <name>, the name and its type as the repo's conventions want), then edit.`);
  }
  return 0;
}

// An IDE's push follows the upstream, and `git switch -c x origin/<base>` makes the base the upstream. Plain stdout on
// exit 0 never reaches the agent here; additionalContext does, and with no permissionDecision the usual prompts stay.
async function warnUpstream(wt: string, folder: string, id: string, ref: string): Promise<number> {
  const format = '--format=%(upstream:short) %(upstream:remoteref)';
  const [upstream, remoteRef] = (await run('git', ['-C', wt, 'for-each-ref', format, ref])).out.trim().split(' ');
  if (!remoteRef || remoteRef === ref) return 0;
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext:
    `${folder} in workspace ${id}: branch ${ref.replace('refs/heads/', '')} tracks ${upstream}, a branch of another name, ` +
    `so a push from an IDE can land in ${upstream}. Fix it before pushing: git -C ${wt} branch --unset-upstream` } }));
  return 0;
}

function hookWs(cwd: string): Ws | undefined {
  const w = wsAt(path.resolve(cwd));
  if (w) return w;
  const id = envVar('WS');
  if (id === undefined) return undefined;
  useStack(stackOfWs(id));
  return isId(id) ? loadWs(id) : undefined;
}

// Claude Code caps a hook's added context at 10 000 characters.
async function sessionStart(input: JsonObject): Promise<number> {
  const w = hookWs(opt(input.cwd) || process.cwd());
  if (!w) return 0;
  const repos = path.join(w.root, 'repos');
  const detached: string[] = [];
  for (const { folder } of w.repos) {
    if ((await run('git', ['-C', path.join(repos, folder), 'symbolic-ref', '-q', 'HEAD'])).code === 1) detached.push(folder);
  }
  const { ps } = await import('./workspaces.js');
  const all = await ps();
  const running = all?.find((r) => r.stack === w.id);
  console.log([
    `stackfork workspace ${w.id} of stack ${P().name} (${P().title}).`,
    `Its code is in ${repos}/<Folder>: ${w.repos.map((r) => r.folder).join(', ')}. The main checkouts in ${P().root} are not this workspace's; don't change them.`,
    detached.length > 0
      ? `On a detached HEAD: ${detached.join(', ')}. Before the first edit in one of them, create a branch there; pick its name and type yourself.`
      : 'Every repo is on a branch.',
    all === undefined ? `Stack state unknown ('aspire ps' failed).`
      : running ? `The stack is running; dashboard ${running.dashboard ?? '(no URL yet)'}.`
      : `The stack is not running (stackfork up ${w.id}).`,
    `Load the stackfork skill (Aspire plugin skills only when needed); every stack call goes through 'sfk aspire', never --apphost or the Aspire MCP's stack tools.`,
    await modulesLine(),
  ].join('\n'));
  return 0;
}

// The cloud variant: the stack found from the session's folder, the clones it misses, whether it runs, what to run.
async function cloudSessionStart(input: JsonObject): Promise<number> {
  const cwd = opt(input.cwd) || process.cwd();
  process.chdir(cwd);
  const { mode } = await import('./cloud.js');
  let s;
  try {
    s = P();
  } catch (e) {
    console.log(`stackfork: cloud session (mode: cloud, from ${mode().source}), but no stack: ${(e as Error).message}.`);
    return 0;
  }
  const { missingRepos } = await import('./workspaces.js');
  const missing = missingRepos();
  const { ps, mainStack, runs } = await import('./workspaces.js');
  const all = await ps();
  const running = all?.find(runs(mainStack(false)));
  console.log([
    `stackfork stack ${s.name} (${s.title}) in a cloud session (mode: cloud, from ${mode().source}): it runs as main on its usual ports, under the name ${cloudName()}; there are no workspaces here.`,
    `Its repos are in ${s.root}/<Folder>: ${s.repos.map((r) => r.folder).join(', ')}.`,
    missing.length > 0 ? `Not cloned in this session: ${missing.join(', ')}; add those repositories to the session, or the stack can't start.` : 'Every repo is cloned.',
    all === undefined ? `Stack state unknown ('aspire ps' failed; stackfork doctor).`
      : running ? `The stack is running; dashboard ${running.dashboard ?? '(no URL yet)'}.`
      : `The stack is not running (stackfork up).`,
    `Load the stackfork skill; every stack call goes through 'sfk aspire', never --apphost or the Aspire MCP's stack tools. Before the task ends, run 'sfk down'.`,
  ].join('\n'));
  return 0;
}

async function modulesLine(): Promise<string> {
  const { onModules } = await import('./modules.js');
  const on = onModules(P());
  return `Modules on: stack${on.map((m) => `, ${m.name}`).join('')}.`;
}

function blockMainCheckout(input: JsonObject): number {
  const cwd = opt(input.cwd);
  const command = opt(isObj(input.tool_input) ? input.tool_input.command : undefined);
  if (!cwd || !command) return 0;
  // These need only the hub, cli.js and the command, so a stack file that no longer loads can't switch them off.
  const inWs = envVar('WS') !== undefined || registeredWs(cwd);
  if (inWs) {
    const why = trustedIn(command);
    if (why !== undefined) return block(why);
  }
  let w: Ws | undefined;
  try {
    w = hookWs(cwd);
  } catch {
    w = undefined;
  }
  if (w && !inWs) {
    const why = trustedIn(command);
    if (why !== undefined) return block(why);
  }
  if (!w) {
    // In a workspace whose stack doesn't load: keep the stack folders out of reach rather than let everything through.
    const hit = inWs ? [...stacks().values()].find((d) => dirNamed(command, d)) : undefined;
    return hit === undefined ? 0 : block(`Blocked: the command points at ${hit}, the stack folder, and the stack doesn't load right now. ` +
      `The human fixes it in a separate session; 'stackfork check' says what is wrong.`);
  }
  const hit = mainCheckoutIn(command);
  if (hit === undefined) return 0;
  return block(samePath(hit, P().root)
    ? `Blocked: the command covers all of ${hit}, main checkouts included. Search ${path.join(w.root, 'repos')} or a specific repo outside the stack instead.`
    : samePath(hit, P().stackDir)
    ? `Blocked: the command points at ${hit}, which workspace ${w.id} must not touch. Use 'stackfork aspire', 'stackfork url' and 'stackfork ls' for this workspace's stack; ${P().title} changes are made in a separate session.`
    : `Blocked: the command points at the main checkout ${hit}. Workspace ${w.id} works only in ${path.join(w.root, 'repos', path.basename(hit))} ('stackfork path ${path.basename(hit)}').`);
}

// From the registry alone, which needs no stack file.
function registeredWs(cwd: string): boolean {
  const p = path.resolve(cwd);
  return Object.values(wss(readRegistry())).some((e) => {
    const root = isObj(e) ? opt(e.root) : undefined;
    return root !== undefined && (samePath(p, root) || isUnder(p, root));
  });
}

// What the hooks and rules trust: the hub, the package, the workspace's .claude settings, and CLAUDECODE, by which
// stackfork tells a session from the human.
function trustedIn(command: string): string | undefined {
  if (dirNamed(command, hub) || named(command, path.basename(hub), '/')) {
    return `Blocked: the command names ${hub}, stackfork's own data (registry, settings, snapshots). Use 'stackfork' commands ('stackfork ls --json' lists the workspaces).`;
  }
  if (dirNamed(command, pkgDir) || named(command, `${path.basename(path.dirname(pkgDir))}/${path.basename(pkgDir)}`)) {
    return `Blocked: the command names ${pkgDir}, the stackfork package whose hooks guard this workspace. Changes to stackfork are made in a separate session.`;
  }
  // The UI's token and API run the human-only commands; reading the token through a path that names no hub still
  // leaves the request itself to name one of these.
  if (/x-stackfork-token|\/api\/(sfk|jobs)(?![\w.-])|\bui\/token\b/i.test(command.replaceAll('\\', '/'))) {
    return `Blocked: the command names the stackfork UI's token or API, which only the human's browser uses.`;
  }
  if (named(command, '.claude') && /settings/i.test(command)) {
    return `Blocked: the command names .claude settings, which hold this workspace's permission rules and hooks. The human changes them.`;
  }
  if (/CLAUDECODE/i.test(command) || new RegExp(`(?<!${nameChar})env\\s+(?:-[A-Za-z0-9]*[iu]|--ignore-environment|--unset)`, 'u').test(command)) {
    return `Blocked: the command drops CLAUDECODE from the environment, by which stackfork tells a session from the human.`;
  }
  return undefined;
}

// By any path form, or a stack folder's or skill link's name as a path segment ('Acme.Stack/').
function dirNamed(command: string, dir: string): boolean {
  const text = command.replaceAll('\\', '/').replace(/\/{2,}/g, '/');
  return [...pathForms(dir)].some((form) => new RegExp(`(?<!${nameChar})${escape(form)}(?!${nameChar})`, 'iu').test(text));
}

function named(command: string, name: string, after = ''): boolean {
  const text = command.replaceAll('\\', '/');
  return new RegExp(`(?<!${nameChar})${escape(name)}${after ? escape(after) : `(?!${nameChar})`}`, 'iu').test(text);
}

const nameChar = String.raw`[\p{L}\p{Mn}\p{Nd}\p{Pc}.\-]`;

function mainCheckoutIn(command: string): string | undefined {
  const text = command.replaceAll('\\', '/').replace(/\/{2,}/g, '/');
  for (const main of [...P().repos.map((r) => mainCheckout(r.folder)), P().stackDir, ...skillLinks()]) {
    if (dirNamed(command, main)) return samePath(path.dirname(main), path.join(claudeDir(), 'skills')) ? P().stackDir : main;
  }
  if (named(command, path.basename(P().stackDir), '/')) return P().stackDir;
  for (const form of pathForms(P().root)) {
    if (new RegExp(`(?<!${nameChar})${escape(form)}/?(?=$|[\\s"';|&)])`, 'iu').test(text)) return P().root;
  }
  return undefined;
}

function* pathForms(p: string): Generator<string> {
  const abs = p.replaceAll('\\', '/');
  yield abs;
  if (win) yield `/${abs[0]!.toLowerCase()}${abs.slice(2)}`;
  const local = process.env.LOCALAPPDATA;
  if (win && local && isUnder(p, local)) {
    const rel = path.relative(local, p).replaceAll('\\', '/');
    for (const h of ['%LOCALAPPDATA%', '$env:LOCALAPPDATA', '$LOCALAPPDATA', '${LOCALAPPDATA}']) yield `${h}/${rel}`;
  }
  if (!isUnder(p, home)) return;
  const rel = path.relative(home, p).replaceAll('\\', '/');
  const homes = win ? ['~', '$HOME', '${HOME}', '$USERPROFILE', '${USERPROFILE}', '%USERPROFILE%', '$env:USERPROFILE'] : ['~', '$HOME', '${HOME}'];
  for (const h of homes) yield `${h}/${rel}`;
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function block(reason: string): number {
  console.error(reason);
  return 2;
}
