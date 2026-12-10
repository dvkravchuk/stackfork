import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jsonc, { type ParseError } from 'jsonc-parser';
import { Fail, win } from './core.js';
import { isCode, sleep } from './proc.js';

export const out = { json: false };

export const hash = (text: string | undefined): string => (text === undefined ? 'none' : crypto.createHash('sha256').update(text).digest('hex').slice(0, 16));

export function emit(type: string, fields: JsonObject = {}): void {
  if (out.json) process.stdout.write(JSON.stringify({ schema: 1, type, ...fields }) + '\n');
}

export function say(line: string): void {
  if (!out.json) console.log(line);
}

export function warn(code: string, message: string, line = `warning: ${message}`, toErr = false): void {
  if (out.json) emit('warning', { code, message });
  else if (toErr) console.error(line);
  else console.log(line);
}

export function progress(step: string, status: 'start' | 'done', fields: JsonObject = {}, line?: string): void {
  if (out.json) emit('progress', { step, status, ...fields });
  else if (line !== undefined) console.log(line);
}

export function log(source: string, stream: 'stdout' | 'stderr', line: string): void {
  emit('log', { source, stream, line });
}

export function error(e: unknown): number {
  const first = e instanceof AggregateError ? e.errors[0] : e;
  const code = first instanceof Fail ? first.code : 'failed';
  const message = first instanceof Error ? first.message : String(first);
  if (out.json) emit('error', { code, message });
  else console.error(`stackfork: ${message}`);
  return code === 'usage' || code === 'invalid-id' ? 2 : code === 'interrupted' ? 130 : 1;
}

export type Json = null | boolean | number | string | Json[] | JsonObject;
export type JsonObject = { [key: string]: Json | undefined };

export function writeJson(file: string, node: Json): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(node, null, 2) + os.EOL);
  // Windows refuses to replace a file another process has open (a reader, antivirus, the indexer); that passes.
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (e) {
      if (!(win && i < 50 && isCode(e, 'EPERM', 'EACCES', 'EBUSY'))) throw e;
      sleep(100);
    }
  }
}

// Visual Studio and Rider on Windows often save a BOM.
export function readText(file: string): string {
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

export function parseJsonc(text: string, file: string): Json {
  const errors: ParseError[] = [];
  const value = jsonc.parse(text, errors, { allowTrailingComma: true }) as Json;
  const e = errors[0];
  if (e) {
    const before = text.slice(0, e.offset).split('\n');
    throw new Fail(`${file} is not valid JSON: ${jsonc.printParseErrorCode(e.error)} at line ${before.length}, column ${before.at(-1)!.length + 1}`, 'bad-stack');
  }
  return value;
}

// Tools print banners around their JSON: the first value that starts a line with `start`, ignoring what follows.
export function jsonFrom(text: string, start: '[' | '{'): Json {
  let offset = 0;
  for (const line of text.split('\n')) {
    if (line.trimStart().startsWith(start)) {
      const rest = text.slice(offset);
      // parseTree only finds where the value ends; JSON.parse then reads it strictly.
      const root = jsonc.parseTree(rest);
      if (!root) throw new SyntaxError(`no JSON value at offset ${offset}`);
      return JSON.parse(rest.slice(root.offset, root.offset + root.length)) as Json;
    }
    offset += line.length + 1;
  }
  return null;
}

// True once jsonFrom finds a whole value: a tool that prints its JSON and lingers can be stopped then.
export function hasJson(text: string, start: '[' | '{'): boolean {
  try {
    return jsonFrom(text, start) !== null;
  } catch {
    return false;
  }
}

// One object per line, as aspire --follow prints them.
export function jsonLine(line: string): JsonObject | undefined {
  if (!line.startsWith('{')) return undefined;
  try {
    const j = JSON.parse(line) as Json;
    return isObj(j) ? j : undefined;
  } catch {
    return undefined;
  }
}

export function text(n: Json | undefined): string {
  if (n === undefined || n === null) return '';
  return typeof n === 'string' ? n : JSON.stringify(n);
}

export function opt(n: Json | undefined): string | undefined {
  return typeof n === 'string' ? n : undefined;
}

export function int(n: Json | undefined): number | undefined {
  return typeof n === 'number' && Number.isInteger(n) && n >= -2147483648 && n <= 2147483647 ? n : undefined;
}

export function isObj(n: Json | undefined): n is JsonObject {
  return typeof n === 'object' && n !== null && !Array.isArray(n);
}

export function strArr(n: Json | undefined): string[] {
  return Array.isArray(n) ? n.map(text) : [];
}

export function objs(n: Json | undefined): JsonObject[] {
  return Array.isArray(n) ? n.filter(isObj) : [];
}

export function strings(n: Json | undefined): string[] {
  if (isObj(n)) return Object.values(n).flatMap(strings);
  if (Array.isArray(n)) return n.flatMap(strings);
  const s = opt(n);
  return s === undefined ? [] : [s];
}
