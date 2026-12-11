import path from 'node:path';
import { fail, Fail, hub, P, type Opts, type Result, type StackConfig } from './core.js';
import { child, externals } from './ext.js';
import { needModule } from './modules.js';
import { isObj, opt, parseJsonc, progress, readText, say, warn, writeJson, type Json, type JsonObject } from './output.js';
import { envVar, firstLine, isFile, tryRun } from './proc.js';
import { isCloud } from './cloud.js';
import { appHostArgs, mainStack, ps, resolveWs, runs, wsStack } from './workspaces.js';

export type Use = { service: string; dep: string; from: string; kind: 'service' | 'external' | 'own'; targets: string[]; default: string | null };

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

function at(j: Json | undefined, ...keys: string[]): Json | undefined {
  for (const k of keys) j = isObj(j) ? child(j, k) : undefined;
  return j;
}

// Each service's dependencies with all their targets sorted (the dashboard lists only the available ones). The default is the
// AppHost's: Services:<service>:uses:<dep>:default in personal.jsonc, else secrets.jsonc, else services.jsonc.
export function usesOf(dir: string, s: StackConfig = P()): Use[] {
  const file = path.join(dir, 'services.jsonc');
  const j = isFile(file) ? parseJsonc(readText(file), file) : undefined;
  const svcs = isObj(j) && isObj(j.services) ? j.services : {};
  const ext = externals(dir);
  const local = [s.personalFile, s.secretsFile].filter(isFile).map((f) => parseJsonc(readText(f), f));
  return Object.entries(svcs).flatMap(([service, v]) => Object.entries(isObj(v) && isObj(v.uses) ? v.uses : {}).map(([dep, u]): Use => {
    const use = isObj(u) ? u : {};
    const from = opt(use.from) ?? dep;
    const e = Object.hasOwn(ext, from) ? ext[from] : undefined;
    const isService = Object.hasOwn(svcs, from);
    const targets = [...new Set([...(isService ? ['local'] : []), ...(isObj(e) ? Object.keys(e).filter((k) => !same(k, 'env')) : []),
      ...(isObj(use.envByTarget) ? Object.keys(use.envByTarget) : [])])].sort();
    const set = cloudDefault(s, service, dep) ?? local.map((l) => opt(at(l, 'Services', service, 'uses', dep, 'default'))).find((d) => d !== undefined);
    return {
      service, dep, from, kind: isService ? 'service' : isObj(e) ? 'external' : 'own', targets,
      default: set ?? opt(use.default) ?? (targets.length === 1 ? targets[0]! : null),
    };
  }));
}

// As the AppHost reads it in a cloud session: an environment variable Services__<service>__uses__<dep>__default, else
// stack.jsonc's cloud.targets ("<service>.<dep>", then "<dep>"), over secrets.jsonc and personal.jsonc.
function cloudDefault(s: StackConfig, service: string, dep: string): string | undefined {
  if (!isCloud()) return undefined;
  const want = `SERVICES__${service}__USES__${dep}__DEFAULT`.toUpperCase();
  const env = Object.entries(process.env).find(([k]) => k.toUpperCase() === want)?.[1];
  return env || s.cloud.targets[`${service}.${dep}`] || s.cloud.targets[dep];
}

// Never in the stack's or a product's repo: a workspace's in its folder (rm deletes it), main's in the hub by registry name.
export function targetsFile(id: string, s: StackConfig = P()): string {
  return id === 'main' ? path.join(hub, 'targets', `${s.name}.json`) : path.join(s.workspaces, id, 'targets.json');
}

function chosenIn(file: string): JsonObject {
  const j = isFile(file) ? parseJsonc(readText(file), file) : undefined;
  return isObj(j) ? j : {};
}

const warned = new Set<string>();

// A bad file means the defaults, as the AppHost reads it; only targetsCmd refuses it, so it never writes over it.
export function readChosen(id: string, s: StackConfig = P()): JsonObject {
  const file = targetsFile(id, s);
  try {
    return chosenIn(file);
  } catch (e) {
    if (!(e instanceof Fail) || e.code !== 'bad-stack') throw e;
    if (!warned.has(file)) warn('bad-stack', `${e.message}; the defaults apply`);
    warned.add(file);
    return {};
  }
}

// The entry for one dependency in the catalog's spelling; one that is no target of it is ignored, as the AppHost does.
export function chosenOf(chosen: JsonObject, u: Use): string | null {
  const t = opt(at(chosen, u.service, u.dep));
  return t === undefined ? null : u.targets.find((x) => same(x, t)) ?? null;
}

function setChosen(chosen: JsonObject, u: Use, target: string | null): void {
  const key = Object.keys(chosen).find((k) => same(k, u.service));
  const deps = key !== undefined && isObj(chosen[key]) ? chosen[key] : {};
  if (key !== undefined) delete chosen[key];
  for (const k of Object.keys(deps)) if (same(k, u.dep)) delete deps[k];
  if (target !== null && target !== u.default) deps[u.dep] = target;
  if (Object.keys(deps).length > 0) chosen[u.service] = deps;
}

export async function targetsCmd(o: Opts): Promise<Result> {
  needModule('targets');
  const named = o.pos[0] !== undefined && !o.pos[0].includes('=') ? o.pos[0] : undefined;
  const w = (named ?? envVar('WS')) === 'main' ? undefined : resolveWs(named);
  const id = w?.id ?? 'main';
  const file = targetsFile(id);
  const uses = usesOf(P().stackDir);
  const sets = o.pos.slice(named === undefined ? 0 : 1).map((a) => {
    const [, service, dep, to] = /^([^.=]+)\.([^=]+)=(.*)$/.exec(a) ?? fail(`'${a}' is not <service>.<dependency>=<target> (empty: back to the default)`, 'usage');
    const u = uses.find((x) => same(x.service, service!) && same(x.dep, dep!))
      ?? fail(uses.some((x) => same(x.service, service!))
        ? `${service} has no dependency '${dep}' in services.jsonc (${uses.filter((x) => same(x.service, service!)).map((x) => x.dep).join(', ')})`
        : `no service '${service}' with dependencies in services.jsonc`, 'not-found');
    const target = to === '' ? null : u.targets.find((t) => same(t, to!)) ?? fail(`${u.service}.${u.dep}: "${to}" is not a target (${u.targets.join(', ')})`, 'usage');
    return { u, target };
  });

  const chosen = chosenIn(file);
  const current = (u: Use): string | null => chosenOf(chosen, u) ?? u.default;
  const was = uses.map(current);
  const text = JSON.stringify(chosen);
  for (const { u, target } of sets) setChosen(chosen, u, target);
  if (JSON.stringify(chosen) !== text) writeJson(file, chosen);
  const changed = uses.flatMap((u, i) => (current(u) === was[i] ? []
    : [{ service: u.service, dep: u.dep, was: was[i]!, now: current(u), default: u.default, switched: false }]));

  let running: boolean | null = null;
  let exit = 0;
  if (changed.length > 0) {
    const stack = w ? wsStack(w) : mainStack(false);
    const all = await ps();
    running = all === undefined ? null : all.some(runs(stack));
    for (const c of running ? changed : []) {
      if (c.now === null) continue;
      const r = await tryRun('aspire', ['resource', c.service, `switch-${c.dep}`, '--value', c.now, ...appHostArgs(stack.appHost)], { timeoutMs: 120_000 });
      if (r.code === 0) c.switched = true;
      else {
        warn('switch-failed', `${c.service}.${c.dep}: saved; applies on the next sfk up (${firstLine(r.err || r.out) || `aspire exit ${r.code}`})`);
        exit = 1;
      }
    }
  }
  if (sets.length > 0) {
    progress('targets', 'done', { changed });
    for (const c of changed) say(`${c.service}.${c.dep}: ${c.was} -> ${c.now}${c.switched ? ' (switched)' : running && c.now !== null ? '' : ' (applies on the next sfk up)'}`);
    if (changed.length === 0) say('no change');
  } else {
    const width = Math.max(0, ...uses.map((u) => u.service.length + u.dep.length + 1));
    for (const u of uses) {
      const c = chosenOf(chosen, u);
      say(`${`${u.service}.${u.dep}`.padEnd(width)}  ${current(u) ?? '-'}${c === null ? '' : ` (default ${u.default})`}  [${u.targets.join(', ')}]`);
    }
  }
  return {
    data: {
      id, stack: P().name, file, running,
      uses: uses.map((u) => ({ ...u, chosen: chosenOf(chosen, u) })),
      ...(sets.length > 0 ? { changed } : {}),
    },
    exit,
  };
}
