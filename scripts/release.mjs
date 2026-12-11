#!/usr/bin/env node
// node scripts/release.mjs <version>          bump every version field, roll CHANGELOG.md, commit and tag v<version>
// node scripts/release.mjs --check <version>  fail unless every version field and CHANGELOG.md match <version>
// node scripts/release.mjs --notes <version>  print the release notes of <version> (a prerelease prints Unreleased)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(import.meta.dirname, '..');
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const UNRELEASED = '## Unreleased\n\n<!-- Add a line under ### Breaking changes, ### Added, ### Changed or ### Fixed. A breaking change says what the user has to do. -->\n';

// Each pattern's second group is the version.
const FIELDS = [
  ['cli/package.json', /^(  "version": ")([^"]+)/m],
  ['cli/package-lock.json', /^(  "version": ")([^"]+)/m],
  ['cli/package-lock.json', /^(    "": \{\n      "name": "stackfork",\n      "version": ")([^"]+)/m],
  ['src/Stackfork.Hosting/Stackfork.Hosting.csproj', /(<Version>)([^<]+)/],
  ['gemini-extension.json', /^(  "version": ")([^"]+)/m],
  ['integrations/claude-code/.claude-plugin/plugin.json', /^(  "version": ")([^"]+)/m],
  ['cli/.cursor-plugin/plugin.json', /^(  "version": ")([^"]+)/m],
];

const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const write = (f, text) => fs.writeFileSync(path.join(root, f), text);
const isPre = (v) => v.includes('-');

export function section(md, name) {
  const lines = md.split('\n');
  const start = lines.findIndex((l) => l.startsWith('## ') && l.slice(3).split(' ')[0] === name);
  if (start < 0) return undefined;
  let end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  if (end < 0) end = lines.length;
  const body = lines.slice(start + 1, end).join('\n').replace(/<!--[\s\S]*?-->/g, '')
    .split(/(?=^### )/m).filter((part) => !/^### [^\n]*\s*$/.test(part)).join('').trim();
  return { start, end, body };
}

export function roll(md, version, date) {
  const s = section(md, 'Unreleased');
  if (!s?.body) throw new Error('CHANGELOG.md: nothing under ## Unreleased');
  const lines = md.split('\n');
  lines.splice(s.start, s.end - s.start, UNRELEASED, `## ${version} (${date})`, '', s.body, '');
  return lines.join('\n');
}

export function notes(md, version) {
  const body = section(md, isPre(version) ? 'Unreleased' : version)?.body;
  if (!body) throw new Error(`CHANGELOG.md: no notes for ${isPre(version) ? 'Unreleased' : version}`);
  return body + '\n';
}

function check(version) {
  const wrong = FIELDS.map(([f, re]) => [f, read(f).match(re)?.[2]]).filter(([, v]) => v !== version);
  if (wrong.length) throw new Error(wrong.map(([f, v]) => `${f}: ${v ?? 'no version'}, expected ${version}`).join('\n'));
  notes(read('CHANGELOG.md'), version);
}

function release(version) {
  if (!SEMVER.test(version)) throw new Error(`'${version}' is not a version like 1.2.3 or 1.2.3-rc.1`);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  if (git('tag', '-l', `v${version}`).trim()) throw new Error(`tag v${version} already exists`);
  const files = [...new Set(FIELDS.map(([f]) => f))];
  if (isPre(version)) notes(read('CHANGELOG.md'), version);
  else { write('CHANGELOG.md', roll(read('CHANGELOG.md'), version, new Date().toISOString().slice(0, 10))); files.push('CHANGELOG.md'); }
  for (const [f, re] of FIELDS) write(f, read(f).replace(re, (_, head) => head + version));
  check(version);
  git('commit', '-m', `Release ${version}`, '--', ...files);
  git('tag', '-a', `v${version}`, '-m', `v${version}`);
  console.log(`Tagged v${version}. Publish it with:\n  git push origin main v${version}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [a, b] = process.argv.slice(2);
  try {
    if (a === '--check' && b) check(b);
    else if (a === '--notes' && b) process.stdout.write(notes(read('CHANGELOG.md'), b));
    else if (a && !a.startsWith('-')) release(a);
    else throw new Error('usage: node scripts/release.mjs <version> | --check <version> | --notes <version>');
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
