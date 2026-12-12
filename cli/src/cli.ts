#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { hook } from './agent.js';
import { cliJs, Fail, Opts, selection, type Result } from './core.js';
import { emit, error, out } from './output.js';
import { onInterrupt } from './proc.js';

const usageText = `stackfork: one isolated workspace per task (contract: REFERENCE.md)

  stackfork doctor [--stack <s>] [--only <parts>]     tools, aspire doctor, hooks, module checks and a login to every external
                                                      system (and the VPN, when stack.jsonc names one); parts, comma-joined:
                                                      machine (tools, aspire doctor), stack (the stack's files, ports, hooks,
                                                      modules), net (the VPN and the external systems)
  stackfork doctor --ext <name> [--stack <s>]         just that external system's row, checked now
  stackfork doctor --cached [<doctor's flags>]        doctor's answer from doctor --follow's doctor.json while it runs,
                                                      with when it was checked (at); else doctor itself
                                                      (--cached-only: no checks instead)
  stackfork doctor --follow                           for UIs; runs until killed: keeps ~/.stackfork/doctor.json current
                                                      with doctor --json of every stack (one watcher per machine)
  stackfork ext [<name>] [--reveal|--copy]            external systems; --reveal adds API keys, connection strings and unused secrets
  stackfork ext --secrets [--reveal]                  the names of every Secrets entry (ext Secrets:<name> reads one)
  stackfork check [<id|main>] [--explain <service>]   the stack's files and settings, of main or of a workspace's snapshot
  stackfork new <id> [--base <Folder>=<branch>]...    worktrees and a port window
  stackfork up [<id|main>]                            snapshot the stack and start the workspace stack (main: no snapshot)
  stackfork down [<id|main>]                          stop the workspace stack, or main
  stackfork up|down|rm ... --dry-run                  what it would do, and its plan hash; changes nothing
  stackfork up|down|rm ... --expect <plan>            only if the plan is still the one --dry-run showed
  stackfork targets [<id|main>] [<svc>.<dep>=<target>]...   the target each dependency starts on, kept across starts
                                                      (empty <target>: back to the default; a running stack switches too)
  stackfork ls [--running] [--stack <s>] [--fresh] [--git]   every stack, main first (--git: each repo's branch, changes,
                                                      unpushed commits, ahead/behind its base and last commit)
  stackfork ls <id|main> [--fresh]                    that stack's resources
                                                      (both from ls --follow's live.json while it runs; --fresh: read now)
  stackfork ls <id|main> --diff <Folder>              that repo's changes against where it left origin/<base>
  stackfork ls --follow                               for UIs; runs until killed: keeps ~/.stackfork/live.json current with
                                                      ls --json and each running stack's resources (one watcher per machine)
  stackfork url [<id|main> [<service>]]               app links (services with "home"), running or not
  stackfork url <resource> [<endpoint>] [--ws <id>]   a resource's URL in the current stack
  stackfork path <Folder> [--ws <id>]                 repos/<Folder> of the workspace, else the main checkout
  stackfork aspire [--ws <id>] <args...>              aspire against the current stack (ps lists every AppHost)
  stackfork open [<id|main>] [--<name>] [--claude [--session <id>] [--new]] [--dashboard] [--app [<service>]] [--logs <service>]
                                                      no flags: open.<name> commands, Claude with "agent", the dashboard
                                                      (--<name> <Folder>: that command on just that repo's worktree)
  stackfork sessions [<id|main>] [--archived]         the Claude sessions of a workspace, newest first
  stackfork rm <id> [--force]                         remove a workspace (never deletes branches)
  stackfork gc [--stack <s>]                          drop stale registry entries, worktrees, snapshots
  stackfork stacks                                    the registered stacks
  stackfork stacks add <folder> [--name <s>]          register a stack (a folder with stack.jsonc) and link its skills (the human runs it)
  stackfork stacks rm <s>                             unregister a stack and unlink its skills (the human runs it)
  stackfork modules [enable|disable|check <name>]     the optional modules, on or off, and what each still needs (switches: the human)
  stackfork settings [get [<key>] | set <key> <v>]    machine settings in ~/.stackfork/config.json (ui.theme, ports.start, open.code, ...)
  stackfork config get <file>                         a stack file's text, parsed value and hash (secrets.jsonc: names only)
  stackfork config write <file> --expect <hash> [--dry-run]   new text on stdin, checked in a copy of the stack first
  stackfork config edit <file> --expect <hash> [--dry-run]    a JSON list of {path, value|remove} on stdin; keeps comments
  stackfork config secret <name> [--cs] [--remove]    set one Secrets (--cs: ConnectionStrings) entry of secrets.jsonc, value on stdin
  stackfork heal                                      point every workspace's hooks and rules at this stackfork again
  stackfork cloud                                     the mode (cloud or local) and where it comes from
  stackfork cloud script                              the setup script of a cloud environment for this stack (.NET, Aspire, sfk, tools, images)
  stackfork cloud env [--reveal]                      the stack's secrets as cloud environment variables (Secrets__X=...); --reveal: values
                                                      (the human runs it); --write: those variables into secrets.jsonc, in a setup script
  stackfork ui [--port <n>] [--no-open]               the web UI on 127.0.0.1 (the human runs it; not inside a Claude session)
  stackfork --version                                 the version and the --json contract
  stackfork hook require-branch|block-main-checkout|session-start

<id> defaults to $STACKFORK_WS, else the workspace the current directory is in; a workspace's stack is the one
it was made in. Other commands (new, doctor, ext, check, main) take --stack <s>, else $STACKFORK_STACK, else the stack
the current directory is in, else the default in ~/.stackfork/config.json. check and doctor also take
--stack <folder> of a stack not registered yet.
Cloud mode (STACKFORK_MODE=cloud|local, else "mode" in config.json, else a Claude Code cloud environment): the stack runs as main
on its usual ports under the session's name (cloud-<8 hex>), found from the current directory without registration,
secrets from environment variables; up and down are main's, down also runs the rm of the hooks that ran (--keep: not);
new, rm, gc, open, sessions, heal, ui, --follow and config secret are refused (error code cloud).
--json (every command but aspire and hook): NDJSON on stdout, the last line a result or an error (REFERENCE.md, Contract).
sfk is the same command.`;

async function main(args: string[]): Promise<number> {
  if (args[0] === 'hook') return hook(args.slice(1));
  if (args[0] !== 'aspire' && args.includes('--json')) {
    out.json = true;
    args = args.filter((a) => a !== '--json');
  }
  if (args.length === 1 && args[0] === '--version') {
    const version = (JSON.parse(fs.readFileSync(path.join(path.dirname(cliJs), '..', 'package.json'), 'utf8')) as { version?: string }).version ?? '0.0.0';
    const { mode } = await import('./cloud.js');
    const m = mode();
    if (out.json) emit('result', { command: 'version', data: { version, contract: 3, schema: 1, mode: m.mode, modeSource: m.source } });
    else console.log(`stackfork ${version}${m.mode === 'cloud' ? ` (mode: cloud, from ${m.source})` : ''}`);
    return 0;
  }
  if (args.length === 0 || (args.some((a) => a === '-h' || a === '--help') && args[0] !== 'aspire') || (args.length === 1 && args[0] === 'help')) {
    if (out.json) emit('result', { command: 'help', data: { usage: usageText } });
    else console.log(usageText);
    return 0;
  }
  if (args[0] !== 'aspire') process.on('SIGINT', onInterrupt);

  const rest = args.slice(1);
  try {
    // Loaded here, not at the top: a hook (every Edit and Bash call) needs none of it.
    const { checkCmd, doctor, extCmd } = await import('./ext.js');
    const { aspire, down, gc, ls, newCmd, open, pathCmd, rm, sessionsCmd, up, url } = await import('./workspaces.js');
    const { stacksCmd } = await import('./stacks.js');
    const { notInCloud } = await import('./cloud.js');
    const parse = (max: number, valued: string[] = [], switches: string[] = []): Opts => {
      const o = Opts.parse(rest, max, [...valued, '--stack'], switches);
      selection.flag = o.one('--stack');
      return o;
    };
    refuseInCloud(args[0]!, rest, notInCloud);
    let r: Result;
    switch (args[0]) {
      case 'doctor': selection.folder = true; r = await doctor(parse(0, ['--only', '--ext'], ['--follow', '--cached', '--cached-only'])); break;
      case 'ext': r = await extCmd(parse(1, [], ['--reveal', '--copy', '--secrets'])); break;
      case 'check': selection.folder = true; r = await checkCmd(parse(1, ['--explain'])); break;
      case 'new': r = await newCmd(parse(1, ['--base'])); break;
      case 'up': r = await up(Opts.parse(rest, 1, ['--expect'], ['--dry-run'])); break;
      case 'down': r = await down(Opts.parse(rest, 1, ['--expect'], ['--dry-run', '--keep'])); break;
      case 'cloud': r = await (await import('./cloud-cmd.js')).cloudCmd(parse(1, [], ['--reveal', '--write'])); break;
      case 'ls': r = await ls(parse(1, ['--diff'], ['--running', '--follow', '--fresh', '--git'])); break;
      case 'url': r = await url(parse(2, ['--ws'])); break;
      case 'path': r = await pathCmd(parse(1, ['--ws'])); break;
      case 'aspire': return await aspire(rest);
      case 'open': r = await open(rest); break;
      case 'targets': r = await (await import('./targets.js')).targetsCmd(parse(Infinity)); break;
      case 'sessions': r = await sessionsCmd(parse(1, [], ['--archived'])); break;
      case 'rm': r = await rm(Opts.parse(rest, 1, ['--expect'], ['--force', '--dry-run'])); break;
      case 'gc': r = await gc(parse(0)); break;
      case 'stacks': r = await stacksCmd(Opts.parse(rest, 2, ['--name'])); break;
      case 'modules': r = await (await import('./modules.js')).modulesCmd(parse(2)); break;
      case 'settings': r = await (await import('./settings.js')).settingsCmd(Opts.parse(rest, 3)); break;
      case 'heal': Opts.parse(rest, 0); r = await (await import('./agent.js')).heal(); break;
      case 'config': r = await (await import('./stackfiles.js')).configCmd(parse(2, ['--expect'], ['--dry-run', '--remove', '--cs'])); break;
      case 'ui': r = (await (await import('./ui/index.js')).uiCmd(rest)) as Result; break;
      default: throw new Fail(`unknown command '${args[0]}' (stackfork --help)`, 'usage');
    }
    const command = args[0] === 'stacks' && (rest[0] === 'add' || rest[0] === 'rm') ? `stacks ${rest[0]}` : args[0]!;
    emit('result', { command, data: r.data });
    return r.exit ?? 0;
  } catch (e) {
    return error(e);
  }
}

// What makes or tends a workspace, or needs a human at the machine, is refused in a cloud session (error code cloud).
function refuseInCloud(command: string, rest: string[], notInCloud: (what: string, why: string) => void): void {
  const isolated = "the session's container already isolates the task, so the stack runs as main (stackfork up)";
  const reason: Record<string, string> = {
    new: isolated, rm: isolated, gc: isolated, heal: isolated,
    open: 'there is no desktop to open it on (stackfork url gives the links)',
    sessions: 'there is no list of Claude sessions in it',
    ui: 'no browser of the human reaches it',
  };
  if (reason[command] !== undefined) notInCloud(`stackfork ${command}`, reason[command]);
  if ((command === 'ls' || command === 'doctor') && rest.includes('--follow')) notInCloud(`stackfork ${command} --follow`, 'it serves UIs, and no UI runs there');
  if (command === 'config' && rest[0] === 'secret') {
    notInCloud('stackfork config secret', 'a secret is a variable of the cloud environment there (Secrets__<name>, ConnectionStrings__<name>; stackfork cloud env)');
  }
}

// exitCode, not exit(): stdout to a pipe is asynchronous and must drain first.
process.exitCode = await main(process.argv.slice(2));
