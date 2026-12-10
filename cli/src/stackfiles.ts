import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import jsonc from 'jsonc-parser';
import { coreFiles, fail, hub, P, type Opts, type Result } from './core.js';
import { stackCheck } from './ext.js';
import { hash, isObj, parseJsonc, readText, say, type Json } from './output.js';
import { isFile, tryRun } from './proc.js';

// The stack files the UI's Config page reads and writes. secrets.jsonc is read as names only and written one
// secret at a time (config secret).
const files = coreFiles;
const writable = files.filter((f) => f !== 'secrets.jsonc');

function fileArg(name: string | undefined, allowed: string[]): string {
  return name !== undefined && allowed.includes(name) ? name : fail(`a stack file: ${allowed.join(', ')}`, 'usage');
}

function current(file: string): string | undefined {
  const at = path.join(P().stackDir, file);
  return isFile(at) ? readText(at) : undefined;
}

async function stdin(): Promise<string> {
  if (process.stdin.isTTY) fail('the text goes on stdin', 'usage');
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

export async function configCmd(o: Opts): Promise<Result> {
  const [verb, name] = o.pos;
  if (verb === 'get') return get(fileArg(name, files));
  if (verb === 'write') return write(fileArg(name, writable), o.one('--expect') ?? fail('--expect <hash|none> (from config get)', 'usage'), o.has('--dry-run'));
  if (verb === 'edit') return edit(fileArg(name, writable), o.one('--expect') ?? fail('--expect <hash|none> (from config get)', 'usage'), o.has('--dry-run'));
  if (verb === 'secret' && name !== undefined) return secret(name, o.has('--remove'), o.has('--cs'));
  return fail('usage: stackfork config get <file> | write|edit <file> --expect <hash> [--dry-run] | secret <name> [--cs] [--remove]', 'usage');
}

function get(file: string): Result {
  const text = current(file);
  const at = path.join(P().stackDir, file);
  if (file !== 'secrets.jsonc') {
    say(text ?? `(${at} does not exist)`);
    let value: Json = null;
    let parseError: string | undefined;
    try {
      if (text !== undefined) value = parseJsonc(text, at);
    } catch (e) {
      parseError = (e as Error).message;
    }
    return { data: { file, path: at, text: text ?? null, hash: hash(text), value, ...(parseError === undefined ? {} : { parseError }) } };
  }
  const j = text === undefined ? {} : parseJsonc(text, at);
  const names = (key: string): string[] => (isObj(j) && isObj(j[key]) ? Object.keys(j[key]) : []);
  const data = { file, path: at, names: { Secrets: names('Secrets'), ConnectionStrings: names('ConnectionStrings') }, hash: hash(text) };
  for (const [k, v] of Object.entries(data.names)) say(`${k}: ${v.join(', ')}`);
  return { data };
}

async function write(file: string, expect: string, dryRun: boolean): Promise<Result> {
  const text = await stdin();
  const old = current(file);
  if (hash(old) !== expect) fail(`${file} changed since it was read (now ${hash(old)}); read it again`, 'changed');
  return checkAndWrite(file, old, text, dryRun);
}

type Edit = { path: (string | number)[]; value?: Json; remove?: true };

// A JSON list of {path, value} or {path, remove: true}, applied to the text with jsonc modify so comments stay.
async function edit(file: string, expect: string, dryRun: boolean): Promise<Result> {
  const edits = editsFrom(await stdin());
  const old = current(file);
  if (hash(old) !== expect) fail(`${file} changed since it was read (now ${hash(old)}); read it again`, 'changed');
  const at = path.join(P().stackDir, file);
  const base = old ?? '{}\n';
  const text = edited(base, edits);
  const got = parseJsonc(text, at);
  const want = applied(parseJsonc(base, at), edits);
  if (!isDeepStrictEqual(got, want)) {
    const e = edits.find((x) => !isDeepStrictEqual(valueAt(got, x.path), valueAt(want, x.path))) ?? edits[0]!;
    fail(`edit ${JSON.stringify(e.path)} did not apply`, 'bad-edit');
  }
  return checkAndWrite(file, old, text, dryRun, { edits: edits.length });
}

function editsFrom(text: string): Edit[] {
  const bad = (): never => fail('edits on stdin: a JSON list of {path, value|remove}', 'usage');
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    bad();
  }
  if (!Array.isArray(j) || j.length < 1 || j.length > 500) bad();
  for (const e of j as Json[]) {
    const keys = isObj(e) ? Object.keys(e).sort().join() : '';
    const p = isObj(e) ? e.path : undefined;
    const ok = (keys === 'path,value' || (keys === 'path,remove' && isObj(e) && e.remove === true)) && Array.isArray(p) && p.length > 0
      && p.every((k) => (typeof k === 'string' && k !== '__proto__') || (typeof k === 'number' && Number.isInteger(k) && k >= 0));
    if (!ok) bad();
  }
  return j as Edit[];
}

const fmt = { formattingOptions: { insertSpaces: true, tabSize: 2 } };

// jsonc-parser removes an array's last item wrongly ([1, 2] becomes [12]), so that one is cut here. A remove of
// something that isn't there does nothing.
function edited(old: string, edits: Edit[]): string {
  let text = old;
  for (const e of edits) {
    const tree = jsonc.parseTree(text, [], { allowTrailingComma: true });
    const node = tree && jsonc.findNodeAtLocation(tree, e.path);
    if (e.remove && node === undefined) continue;
    const items = node?.parent?.type === 'array' ? node.parent.children! : [];
    const prev = e.remove && items.length > 1 && items.at(-1) === node ? items.at(-2)! : undefined;
    try {
      text = jsonc.applyEdits(text, prev && node
        ? [{ offset: prev.offset + prev.length, length: node.offset + node.length - prev.offset - prev.length, content: '' }]
        : jsonc.modify(text, e.path, e.remove ? undefined : e.value, fmt));
    } catch {
      fail(`edit ${JSON.stringify(e.path)} did not apply`, 'bad-edit');
    }
  }
  return text;
}

// The same edits on the parsed value: what the text must parse to afterwards.
function applied(doc: Json, edits: Edit[]): Json {
  const root = structuredClone(doc);
  for (const e of edits) {
    const k = e.path.at(-1)!;
    if (e.remove) {
      const o = valueAt(root, e.path.slice(0, -1));
      if (Array.isArray(o) && typeof k === 'number') o.splice(k, 1);
      else if (isObj(o)) delete o[k];
      continue;
    }
    let o = root as Record<string | number, Json>;
    for (const p of e.path.slice(0, -1)) {
      if (typeof o[p] !== 'object' || o[p] === null) o[p] = {};
      o = o[p] as Record<string | number, Json>;
    }
    o[k] = e.value!;
  }
  return root;
}

function valueAt(doc: Json, p: (string | number)[]): Json | undefined {
  let o: Json | undefined = doc;
  for (const k of p) o = typeof o === 'object' && o !== null ? (o as Record<string | number, Json>)[k] : undefined;
  return o;
}

// The new text is checked in a sibling copy of the stack folder (so "root": ".." and the AppHost's paths resolve as
// they do live), and only a clean check replaces the live file, by a rename. The old text goes to the hub's backups.
async function checkAndWrite(file: string, old: string | undefined, text: string, dryRun: boolean, extra: Record<string, Json> = {}): Promise<Result> {
  const dir = P().stackDir;
  const copy = path.join(path.dirname(dir), `.${path.basename(dir)}.check-${crypto.randomBytes(4).toString('hex')}`);
  let errors: string[] = [];
  let warnings: string[] = [];
  let diff = '';
  try {
    fs.cpSync(dir, copy, { recursive: true, filter: (src) => !['.git', 'bin', 'obj', 'node_modules'].includes(path.basename(src)) });
    fs.chmodSync(copy, 0o700);
    fs.writeFileSync(path.join(copy, file), text);
    ({ errors, warnings } = await stackCheck(P().name, undefined, undefined, copy));
    const before = path.join(copy, `.${file}.before`);
    fs.writeFileSync(before, old ?? '');
    diff = (await tryRun('git', ['diff', '--no-index', '--no-color', '-U3', before, path.join(copy, file)])).out
      .split('\n').filter((l) => !/^(diff --git|index |--- |\+\+\+ )/.test(l)).join('\n');
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
  const named = (m: string): string => m.split(copy).join(dir);
  errors = errors.map(named);
  warnings = warnings.map(named);
  const written = !dryRun && errors.length === 0;
  if (written) {
    if (old !== undefined) backup(file, old);
    const live = path.join(dir, file);
    const tmp = `${live}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, live);
  }
  for (const e of errors) say(`error    ${e}`);
  for (const w of warnings) say(`warning  ${w}`);
  say(written ? `${file} written` : dryRun ? diff : `${file} not written`);
  return { data: { file, path: path.join(dir, file), hash: hash(written ? text : old), written, errors, warnings, diff, ...extra }, exit: errors.length > 0 ? 1 : 0 };
}

function backup(file: string, text: string): void {
  const dir = path.join(hub, 'backups', P().name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${file}.${new Date().toISOString().replace(/[:.]/g, '-')}`), text, { mode: 0o600 });
}

// One Secrets (or, with --cs, ConnectionStrings) entry, value on stdin, never printed. Comments and the rest of the
// file stay as they are. No ':' in a name: it would nest the key and break {secret:<name>}.
async function secret(name: string, remove: boolean, cs: boolean): Promise<Result> {
  if (!/^[A-Za-z0-9_.-]{1,128}$/.test(name)) fail(`'${name}' is not a secret name (letters, digits, _ . -)`, 'usage');
  const section = cs ? 'ConnectionStrings' : 'Secrets';
  const value = remove ? undefined : (await stdin()).replace(/\r?\n$/, '');
  if (value === '') fail('the value on stdin is empty', 'usage');
  const at = path.join(P().stackDir, 'secrets.jsonc');
  const old = current('secrets.jsonc') ?? '{}\n';
  parseJsonc(old, at);
  const text = jsonc.applyEdits(old, jsonc.modify(old, [section, name], value, fmt));
  if (old !== text) {
    backup('secrets.jsonc', old);
    const tmp = `${at}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, at);
  }
  say(`${section}.${name} ${remove ? 'removed' : 'set'}`);
  return { data: { name, section, removed: remove } };
}
