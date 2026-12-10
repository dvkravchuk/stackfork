// The modules' boundaries in cli/src, from the static imports of every .ts file:
// - core imports nothing from ui/; only cli.ts loads it, through import();
// - ui/ imports only node:*, its own files and a fixed list of names from proc (open the browser, run its agent, spawn/stop its watchers).
// Usage: node tests/boundaries.mjs
import fs from 'node:fs';
import path from 'node:path';

const src = path.join(import.meta.dirname, '..', 'cli', 'src');
const procForUi = new Set(['killTree', 'openUrl', 'spawnLines', 'tryRun']);
const namesOf = (names) => names.replace(/[{}]/g, '').split(',').map((n) => n.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]).filter(Boolean);

const files = fs.readdirSync(src, { recursive: true }).filter((f) => f.endsWith('.ts')).map((f) => f.replaceAll('\\', '/'));
const problems = [];
for (const file of files) {
  const text = fs.readFileSync(path.join(src, file), 'utf8');
  const area = file.startsWith('ui/') ? 'ui' : 'core';
  for (const m of text.matchAll(/^(?:import|export)\s+(type\s+)?([^;'"`]*?)\s+from\s+'([^']+)'/gm)) {
    const [, typeOnly, names, from] = m;
    const target = from.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(file), from)).replace(/\.js$/, '.ts') : from;
    const bad = (why) => problems.push(`${file}: ${from}: ${why}`);
    if (area === 'core' && /^ui\//.test(target)) bad('core must not import ui/ statically');
    if (area === 'ui' && !(from.startsWith('node:') || target.startsWith('ui/') || target === 'proc.ts')) bad('ui imports only node:*, ui/ and proc');
    if (area === 'ui' && target === 'proc.ts') for (const n of namesOf(names)) if (!procForUi.has(n)) bad(`'${n}' is not on ui's list from proc`);
  }
  if (area === 'core' && file !== 'cli.ts') {
    for (const m of text.matchAll(/import\(\s*'([^']+)'\s*\)/g)) if (/\/ui\//.test(m[1])) problems.push(`${file}: ${m[1]}: only cli.ts loads ui/`);
  }
}
if (problems.length > 0) {
  console.log(problems.join('\n'));
  process.exit(1);
}
console.log(`boundaries ok (${files.length} files)`);
