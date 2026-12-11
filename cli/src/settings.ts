import { fail, machine, stacks, updateMachine, type Opts, type Result } from './core.js';
import { isObj, say, type Json, type JsonObject } from './output.js';

// Every machine setting the UI changes, with what a value must be. Module switches and stacks have commands of their own.
type Key = { key: RegExp; parse(v: string): Json; def?: Json };

const port = (v: string): number => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : fail(`'${v}' is not a port`, 'usage');
};
const count = (v: string): number => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : fail(`'${v}' is not a whole number above 0`, 'usage');
};
const oneOf = (...values: string[]) => (v: string): string => (values.includes(v) ? v : fail(`'${v}' is not one of ${values.join(', ')}`, 'usage'));

const keys: Key[] = [
  { key: /^ui\.theme$/, parse: oneOf('light', 'dark', 'system'), def: 'system' },
  { key: /^ui\.port$/, parse: port, def: 7311 },
  { key: /^default$/, parse: (v) => (stacks().has(v) ? v : fail(`no stack '${v}' (stackfork stacks lists them)`, 'no-stack')) },
  { key: /^ports\.start$/, parse: port, def: 23000 },
  { key: /^ports\.windowSize$/, parse: count, def: 100 },
  { key: /^ports\.maxWindows$/, parse: count, def: 70 },
  { key: /^open\.[A-Za-z0-9_-]+$/, parse: (v) => v },
  { key: /^agent$/, parse: (v) => v },
  // cloud or local, over CLAUDE_CODE_REMOTE; STACKFORK_MODE wins over it.
  { key: /^mode$/, parse: oneOf('cloud', 'local') },
];

function keyOf(name: string): Key {
  return keys.find((k) => k.key.test(name)) ?? fail(`unknown setting '${name}' (ui.theme, ui.port, default, ports.*, open.<name>, agent, mode)`, 'usage');
}

function get(j: JsonObject, name: string): Json | undefined {
  let at: Json | undefined = j;
  for (const part of name.split('.')) at = isObj(at) ? at[part] : undefined;
  return at;
}

// Defaults filled in, so a reader never needs them.
export function settings(): JsonObject {
  const j = machine();
  const all: JsonObject = {};
  const put = (name: string, v: Json): void => {
    const parts = name.split('.');
    let at = all;
    for (const p of parts.slice(0, -1)) at = isObj(at[p]) ? (at[p] as JsonObject) : (at[p] = {});
    at[parts.at(-1)!] = v;
  };
  for (const name of ['ui.theme', 'ui.port', 'ports.start', 'ports.windowSize', 'ports.maxWindows']) {
    put(name, get(j, name) ?? keyOf(name).def ?? null);
  }
  put('default', get(j, 'default') ?? null);
  put('agent', get(j, 'agent') ?? null);
  put('mode', get(j, 'mode') ?? null);
  put('open', isObj(j.open) ? j.open : {});
  return all;
}

export async function settingsCmd(o: Opts): Promise<Result> {
  const [verb, name, value] = o.pos;
  if (verb === undefined || (verb === 'get' && name === undefined)) {
    const all = settings();
    say(JSON.stringify(all, null, 2));
    return { data: all };
  }
  if (verb === 'get' && name !== undefined && value === undefined) {
    keyOf(name);
    const v = get(settings(), name) ?? null;
    say(typeof v === 'string' ? v : JSON.stringify(v));
    return { data: { key: name, value: v } };
  }
  if (verb === 'set' && name !== undefined && value !== undefined) {
    const parsed = keyOf(name).parse(value);
    updateMachine((j) => {
      const parts = name.split('.');
      let at = j;
      for (const p of parts.slice(0, -1)) at = isObj(at[p]) ? (at[p] as JsonObject) : (at[p] = {});
      at[parts.at(-1)!] = parsed;
    });
    say(`${name} = ${typeof parsed === 'string' ? parsed : JSON.stringify(parsed)}`);
    return { data: { key: name, value: parsed } };
  }
  return fail('usage: stackfork settings [get [<key>] | set <key> <value>]', 'usage');
}
