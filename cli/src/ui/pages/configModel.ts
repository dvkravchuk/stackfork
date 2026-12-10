export function isObj(v: any): boolean {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function clone(v: any): any {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

export function same(a: any, b: any): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x: any, i: number) => same(x, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
}

// A shrunk array is written whole: jsonc-parser 3.3.1 breaks ["a", "b"] into ["a"] when it removes the last item.
export function diffOps(saved: any, doc: any, path: any[] = [], ops: any[] = []): any[] {
  if (isObj(saved) && isObj(doc)) {
    for (const k of Object.keys(saved)) if (!Object.hasOwn(doc, k)) ops.push({ path: [...path, k], remove: true });
    for (const k of Object.keys(doc)) {
      if (Object.hasOwn(saved, k)) diffOps(saved[k], doc[k], [...path, k], ops);
      else ops.push({ path: [...path, k], value: doc[k] });
    }
  } else if (Array.isArray(saved) && Array.isArray(doc) && doc.length >= saved.length) {
    for (let i = 0; i < saved.length; i++) diffOps(saved[i], doc[i], [...path, i], ops);
    for (let i = saved.length; i < doc.length; i++) ops.push({ path: [...path, i], value: doc[i] });
  } else if (!same(saved, doc)) ops.push({ path, value: doc });
  return ops;
}

export function leaves(v: any, path: any[] = [], out: Map<string, any> = new Map()): Map<string, any> {
  const kids = Array.isArray(v) ? v.map((x: any, i: number) => [i, x]) : isObj(v) ? Object.entries(v) : null;
  if (!kids) out.set(JSON.stringify(path), v);
  else if (!kids.length) out.set(JSON.stringify(path), Array.isArray(v) ? '[]' : '{}');
  else for (const [k, x] of kids) leaves(x, [...path, k], out);
  return out;
}

export function units(saved: any, doc: any): any[][] {
  const a = leaves(saved), b = leaves(doc), seen = new Map();
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    if (a.has(k) && b.has(k) && same(a.get(k), b.get(k))) continue;
    const u = JSON.parse(k).slice(0, 4);
    seen.set(JSON.stringify(u), u);
  }
  return [...seen.values()];
}

export function scanRefs(docs: any): any[] {
  const out: any[] = [];
  const walk = (file: string, v: any, path: any[]) => {
    if (typeof v === 'string') for (const m of v.matchAll(/\{([^{}]+)\}/g)) out.push({ file, path, token: m[1] });
    else if (Array.isArray(v)) v.forEach((x, i) => walk(file, x, [...path, i]));
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) walk(file, x, [...path, k]);
  };
  for (const [file, v] of Object.entries(docs)) walk(file, v, []);
  return out;
}

export function tokOf(t: string): any {
  let m = /^secret:([^:]+)$/i.exec(t);
  if (m) return { kind: 'secret', name: m[1] };
  m = /^cs:([^:]+)(?::(user|password))?$/i.exec(t);
  if (m) return { kind: 'cs', name: m[1], part: m[2] || null };
  m = /^cfg:(.+)$/i.exec(t);
  if (m) return { kind: 'cfg', name: m[1] };
  if (['workspace', '-workspace', '-ws'].includes(t)) return { kind: 'sfk' };
  m = /^([^.:]+)\.(.+)$/.exec(t);
  if (m) return m[1] === 'self' || m[1] === 'stack' ? { kind: 'sfk' } : { kind: 'svc', name: m[1], prop: m[2] };
  return /^[A-Za-z0-9_-]+$/.test(t) ? { kind: 'var', name: t } : { kind: 'sfk' };
}

export function segs(value: any): any[] {
  const s = String(value ?? ''), out: any[] = [];
  let i = 0;
  for (const m of s.matchAll(/\{([^{}]+)\}/g)) {
    if (m.index > i) out.push({ text: s.slice(i, m.index) });
    out.push({ tok: m[1], ...tokOf(m[1]!) });
    i = m.index + m[0].length;
  }
  if (i < s.length) out.push({ text: s.slice(i) });
  return out;
}

export function hostOf(url: any): string {
  const m = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/?#]*@)?([^/?#]+)/i.exec(String(url ?? ''));
  return m ? m[1]! : '';
}

export function targetsOf(docs: any, svcName: string, key: string, dep: any): any[] {
  const src = (dep && dep.from) || key;
  const services = (docs['services.jsonc'] || {}).services || {};
  const ext = (docs['externals.jsonc'] || {})[src];
  const out: any[] = [];
  const add = (name: string, desc: string) => {
    const i = out.findIndex(t => t.name === name);
    if (i < 0) out.push({ name, desc });
    else out[i].desc = desc;
  };
  if (Object.hasOwn(services, src)) add('local', 'runs in the workspace');
  if (isObj(ext)) for (const [env, vars] of Object.entries(ext)) {
    if (env.toLowerCase() === 'env') continue;
    const h = hostOf(isObj(vars) && (vars as any).url);
    add(env, h ? 'externals.jsonc · ' + h : 'externals.jsonc');
  }
  for (const t of Object.keys((dep && dep.envByTarget) || {})) if (!out.some(x => x.name === t)) out.push({ name: t, desc: 'envByTarget' });
  return out;
}

export function secStatus(name: string, section: string, names: any, refs: any[]): string {
  const low = name.toLowerCase();
  if (!((names && names[section]) || []).some((n: string) => n.toLowerCase() === low)) return 'missing';
  const kind = section === 'ConnectionStrings' ? 'cs' : 'secret';
  return refs.some(r => { const t = tokOf(r.token); return t.kind === kind && t.name.toLowerCase() === low; }) ? 'set' : 'unused';
}

export function entryOfMessage(msg: string): string | null {
  const m = /(stack|services|externals|personal|secrets)\.jsonc(?: or personal\.jsonc)?: (?:services\.)?(Secrets[.:])?([^.:\s[]+)/.exec(msg);
  if (!m) return null;
  const [, f, sec, n] = m;
  if (f === 'services') return 'svc:' + n;
  if (f === 'externals') return 'ext:' + n;
  if (f === 'personal') return 'per:' + n;
  if (f === 'secrets') return sec ? 'sec:Secrets:' + n : null;
  return 'stack:' + (n === 'rm' ? 'hooks' : n);
}

// Why n can't name a new service, external, environment or repo folder, or null. taken: the names already there.
export function nameProblem(n: string, taken: string[], env?: boolean): string | null {
  if (!n) return 'Type a name.';
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(n)) return 'Use letters, digits, dots, dashes and underscores, starting with a letter or digit (64 at most).';
  if (env && n.toLowerCase() === 'env') return 'env is the shared env of the external, not an environment.';
  if (taken.some(t => t.toLowerCase() === n.toLowerCase())) return n + ' is already there.';
  return null;
}

// Where the stack files name a service (svc), an external (ext), an environment of external x (env) or a repo folder (repo).
// how says what a rename changes there; self marks a reference inside the entry itself.
export function refsTo(docs: any, kind: string, name: string, x?: string): any[] {
  const out: any[] = [], S = 'services.jsonc';
  const svcs = isObj((docs[S] || {}).services) ? docs[S].services : {};
  const per = (docs['personal.jsonc'] || {}).Services;
  const add = (file: string, path: any[], how: string, self = false) => out.push({ file, path, how, self, where: file + ' › ' + path.join('.') });
  const usesOf = (src: any) => {
    const r: any[] = [];
    for (const [s, v] of Object.entries(svcs)) if (isObj(v) && isObj((v as any).uses)) for (const [k, u] of Object.entries((v as any).uses)) {
      if (((isObj(u) && typeof (u as any).from === 'string' && (u as any).from) || k) === src) r.push([s, k, u]);
    }
    return r;
  };
  if (kind === 'svc' || kind === 'ext') {
    for (const [s, k] of usesOf(name)) add(S, ['services', s, 'uses', k], 'from', kind === 'svc' && s === name);
    for (const r of scanRefs(docs)) {
      const t = tokOf(r.token);
      if (t.kind === 'svc' && t.name === name) add(r.file, r.path, 'token', kind === 'svc' ? r.file === S && r.path[0] === 'services' && r.path[1] === name : r.file === 'externals.jsonc' && r.path[0] === name);
    }
  }
  if (kind === 'svc') {
    for (const [s, v] of Object.entries(svcs)) if (s !== name && isObj(v) && (v as any).group === name) add(S, ['services', s, 'group'], 'value');
    if (isObj(per) && Object.hasOwn(per, name)) add('personal.jsonc', ['Services', name], 'key');
  }
  if (kind === 'env') {
    const low = name.toLowerCase(), via = usesOf(x), is = (v: any) => typeof v === 'string' && v.toLowerCase() === low;
    for (const [s, k, u] of via) {
      if (!isObj(u)) continue;
      if (is(u.default)) add(S, ['services', s, 'uses', k, 'default'], 'value');
      if (isObj(u.envByTarget) && Object.hasOwn(u.envByTarget, name)) add(S, ['services', s, 'uses', k, 'envByTarget', name], 'key');
      const p = isObj(per) && isObj(per[s]) && isObj(per[s].uses) && isObj(per[s].uses[k]) ? per[s].uses[k] : {};
      if (is(p.default)) add('personal.jsonc', ['Services', s, 'uses', k, 'default'], 'value');
    }
    const ks = new Set(via.map(v => v[1])), hooks = (docs['stack.jsonc'] || {}).hooks;
    (Array.isArray(hooks) ? hooks : []).forEach((h: any, i: number) => {
      const w = String((isObj(h) && h.when) || ''), j = w.indexOf('=');
      if (j > 0 && ks.has(w.slice(0, j)) && is(w.slice(j + 1))) add('stack.jsonc', ['hooks', i, 'when'], 'when');
    });
  }
  if (kind === 'repo') {
    for (const [s, v] of Object.entries(svcs)) if (isObj(v)) for (const f of ['project', 'yarn', 'npm', 'python', 'dockerfile', 'cwd']) {
      const p = (v as any)[f];
      if (typeof p === 'string' && (p === name || p.startsWith(name + '/'))) add(S, ['services', s, f], 'path');
    }
  }
  return out;
}

// The four docs after renaming old to nu, with every reference refsTo finds pointed at the new name; the refs too.
export function renameIn(docs: any, kind: string, old: string, nu: string, x?: string): any {
  const d = clone(docs), refs = refsTo(docs, kind, old, x);
  const get = (f: string, p: any[]) => p.reduce((o: any, k: any) => (o === null || typeof o !== 'object' ? undefined : o[k]), d[f]);
  const put = (f: string, p: any[], v: any) => { const o = get(f, p.slice(0, -1)); if (o && typeof o === 'object') o[p[p.length - 1]] = v; };
  const reKey = (f: string, p: any[]) => {
    const o = get(f, p), n: any = {};
    if (!isObj(o)) return;
    for (const k of Object.keys(o)) n[k === old ? nu : k] = o[k];
    if (p.length) put(f, p, n); else d[f] = n;
  };
  for (const r of refs) {
    const v = get(r.file, r.path);
    if (r.how === 'from') { if (isObj(v)) v.from = nu; }
    else if (r.how === 'value') put(r.file, r.path, nu);
    else if (r.how === 'when') put(r.file, r.path, v.slice(0, v.indexOf('=') + 1) + nu);
    else if (r.how === 'path') put(r.file, r.path, nu + v.slice(old.length));
    else if (r.how === 'token') put(r.file, r.path, v.replace(/\{([^{}]+)\}/g, (m: string, t: string) => {
      const k = tokOf(t);
      return k.kind === 'svc' && k.name === old ? '{' + nu + t.slice(old.length) + '}' : m;
    }));
  }
  for (const r of refs) if (r.how === 'key') reKey(r.file, r.path.slice(0, -1));
  if (kind === 'svc') reKey('services.jsonc', ['services']);
  else if (kind === 'ext') reKey('externals.jsonc', []);
  else if (kind === 'env') reKey('externals.jsonc', [x]);
  else if (kind === 'repo') for (const r of (d['stack.jsonc'] || {}).repos || []) if (isObj(r) && r.folder === old) r.folder = nu;
  return { docs: d, refs };
}

// The name sfk doctor --ext checks for environment env of external x: <env>-<x> for an http url, else its connection string.
export function extCheckName(x: string, env: string, vars: any): string | null {
  if (!isObj(vars)) return null;
  if (/^https?:\/\//i.test(String(vars.url ?? ''))) return env + '-' + x;
  for (const v of Object.values(vars)) for (const s of segs(v)) if (s.kind === 'cs') return s.name;
  return null;
}

export const modelFns = [isObj, clone, same, diffOps, leaves, units, scanRefs, tokOf, segs, hostOf, targetsOf, secStatus, entryOfMessage, nameProblem, refsTo, renameIn, extCheckName];
