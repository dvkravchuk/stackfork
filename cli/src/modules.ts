import fs from 'node:fs';
import path from 'node:path';
import { claudeDir, fail, humanOnly, machine, P, ports, services, stacks, updateMachine, type Opts, type Result, type StackConfig } from './core.js';
import { isObj, say, type JsonObject } from './output.js';
import { isDir, isFile, tryRun } from './proc.js';
import { claudeDesktopDir } from './agent.js';
import { isCloud, notInCloud } from './cloud.js';

export type Check = { name: string; status: 'ok' | 'fail' | 'warn'; detail: string; fix?: { cmd: string; runnable: boolean } };

export type Module = {
  name: string;
  title: string;
  required?: true;
  default(s: StackConfig | undefined): boolean | undefined;
  checks(s: StackConfig | undefined): Promise<Check[]>;
  notBuilt?: string;
};

const ok = (name: string, detail: string): Check => ({ name, status: 'ok', detail });
const bad = (name: string, detail: string, cmd?: string, runnable = false): Check =>
  ({ name, status: 'fail', detail, ...(cmd === undefined ? {} : { fix: { cmd, runnable } }) });

const linked = (skill: string): boolean => fs.existsSync(path.join(claudeDir(), 'skills', skill, 'SKILL.md'));

async function tool(name: string, cmd: string, args: string[], fix: string): Promise<Check> {
  const r = await tryRun(cmd, args, { timeoutMs: 30_000 });
  return r.code === 0 ? ok(name, `${cmd} ${r.out.trim().split('\n')[0] ?? ''}`.trim()) : bad(name, `${cmd} not found`, fix);
}

export const modules: Module[] = [
  {
    name: 'stack', title: 'Stack', required: true, default: () => true,
    async checks(s) {
      return [
        s === undefined ? bad('stack', 'no stack registered', 'sfk stacks add <stack folder>') : ok('stack', `stack ${s.name}: ${s.stackDir}`),
        linked('stackfork') ? ok('skill', 'skill stackfork linked')
          // A cloud session gets the skill from a plugin or a clone's .claude/skills, which this can't always see.
          : isCloud() ? { name: 'skill', status: 'warn', detail: 'skill stackfork not seen in ~/.claude/skills; a cloud session gets it from the stackfork plugin' }
          : bad('skill', 'skill stackfork is not linked', 'sfk stacks add <stack folder>'),
      ];
    },
  },
  {
    name: 'ports', title: 'Port isolation', default: () => true,
    notBuilt: 'workspaces on the usual ports are not built yet, so port isolation stays on',
    async checks() {
      const p = ports();
      return [ok('pool', `ports ${p.start}+, ${p.maxWindows} windows of ${p.windowSize}`)];
    },
  },
  {
    name: 'targets', title: 'Targets',
    default: (s) => (s === undefined ? undefined
      : isFile(path.join(s.stackDir, 'externals.jsonc')) || Object.values(services(s)).some((v) => isObj(v) && v.uses !== undefined)),
    async checks(s) {
      if (s === undefined) return [];
      const file = path.join(s.stackDir, 'externals.jsonc');
      return [isFile(file) ? ok('externals', `${file}`) : bad('externals', `${file} not found`)];
    },
  },
  {
    name: 'playwright', title: 'Playwright', default: () => false,
    async checks() {
      return [
        await tool('playwright-cli', 'playwright-cli', ['--version'], 'npm install -g @playwright/cli@latest'),
        linked('playwright-cli') ? ok('skill', 'skill playwright-cli linked') : bad('skill', 'skill playwright-cli is not linked'),
      ];
    },
  },
  {
    name: 'sessions', title: 'Claude sessions', default: () => true,
    async checks() {
      const desktop = claudeDesktopDir();
      if (desktop !== undefined && isDir(desktop)) return [ok('claude', `Claude Desktop: ${desktop}`)];
      return [await tool('claude', 'claude', ['--version'], 'install Claude Desktop or Claude Code')];
    },
  },
];

// A command that only a module gives fails while that module is off.
export function needModule(name: string): void {
  const m = moduleNamed(name);
  if (isOn(m) !== true) fail(`${m.title} is off (stackfork modules enable ${m.name})`, 'module-off');
}

export function moduleNamed(name: string): Module {
  return modules.find((m) => m.name === name) ?? fail(`no module '${name}' (${modules.map((m) => m.name).join(', ')})`, 'usage');
}

function switches(): JsonObject {
  const m = machine().modules;
  return isObj(m) ? m : {};
}

function current(): StackConfig | undefined {
  if (stacks().size === 0) return undefined;
  try {
    return P();
  } catch {
    return undefined;
  }
}

// undefined: the default depends on a stack and none loads.
// Modules that have nothing to do in a cloud session: one stack per container, no Claude Desktop.
const offInCloud = ['ports', 'sessions'];

export function isOn(m: Module, s: StackConfig | undefined = current()): boolean | undefined {
  if (m.required) return true;
  if (offInCloud.includes(m.name) && isCloud()) return false;
  const v = switches()[m.name];
  return typeof v === 'boolean' ? v : m.default(s);
}

export function onModules(s?: StackConfig): Module[] {
  return modules.filter((m) => !m.required && isOn(m, s ?? current()) === true);
}

type State = { name: string; title: string; required: boolean; on: boolean | null; source: 'config' | 'default' | 'cloud'; state: string; checks: Check[] };

async function stateOf(m: Module, s: StackConfig | undefined): Promise<State> {
  const on = isOn(m, s);
  const checks = await m.checks(s).catch((e: unknown): Check[] => [bad('checks', (e as Error).message)]);
  return {
    name: m.name, title: m.title, required: m.required === true, on: on ?? null,
    source: offInCloud.includes(m.name) && isCloud() ? 'cloud' : typeof switches()[m.name] === 'boolean' ? 'config' : 'default',
    state: on === undefined ? 'unknown' : !on ? 'off' : checks.some((c) => c.status === 'fail') ? 'needs-setup' : 'ready',
    checks,
  };
}

function print(st: State, verbose: boolean): void {
  say(`${st.name.padEnd(11)} ${st.state}${st.source === 'config' ? '' : ` (${st.source === 'cloud' ? 'cloud session' : 'default'})`}`);
  if (!verbose && st.state !== 'needs-setup') return;
  for (const c of st.checks) say(`  ${c.status.padEnd(4)}  ${c.detail}${c.status !== 'ok' && c.fix ? ` (${c.fix.cmd})` : ''}`);
}

export async function modulesCmd(o: Opts): Promise<Result> {
  const [verb, name] = o.pos;
  const s = current();
  if (verb === undefined) {
    const all = await Promise.all(modules.map((m) => stateOf(m, s)));
    for (const st of all) print(st, false);
    return { data: all };
  }
  if (name === undefined || !['enable', 'disable', 'check'].includes(verb)) {
    fail('usage: stackfork modules [enable|disable|check <name>]', 'usage');
  }
  const m = moduleNamed(name);
  if (verb !== 'check') {
    humanOnly(`stackfork modules ${verb}`);
    if (m.required) fail(`${m.name} is always on`, 'usage');
    if (verb === 'disable' && m.notBuilt) fail(m.notBuilt, 'not-built');
    if (verb === 'enable' && offInCloud.includes(m.name)) notInCloud(`stackfork modules enable ${m.name}`, `${m.title} has nothing to do there`);
    updateMachine((j) => {
      const sw = isObj(j.modules) ? j.modules : (j.modules = {});
      sw[m.name] = verb === 'enable';
    });
  }
  const st = await stateOf(m, s);
  print(st, true);
  return { data: st };
}
