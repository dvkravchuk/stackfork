#!/usr/bin/env node
// Writes src/ui/designSystem.ts from the stackfork design system: its tokens as CSS custom properties, then its
// components/bundle.css as is. The UI pages inline the result, so a page keeps no external asset.
// Usage: node scripts/sync-design-system.mjs <folder with tokens.json and components/bundle.css>
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node scripts/sync-design-system.mjs <design system folder>');
  process.exit(2);
}
const t = JSON.parse(fs.readFileSync(path.join(dir, 'tokens.json'), 'utf8'));
const bundle = fs.readFileSync(path.join(dir, 'components', 'bundle.css'), 'utf8');

const themes = t.color.themes.map((x) => x.id);
// "{other}", alone or inside a longer value, is an alias of another token.
const css = (v) => String(v).replace(/\{([\w-]+)\}/g, 'var(--$1)');
// A theme without its own value takes the first theme's.
const of = (x, theme) => {
  const v = typeof x.value === 'object' ? (x.value[theme] ?? x.value[themes[0]]) : x.value;
  if (v === undefined) {
    console.error(`refused: token ${x.name} has no value for ${theme}`);
    process.exit(1);
  }
  return css(v);
};
const block = (sel, lines) => `${sel} {\n${lines.map((l) => `  ${l};`).join('\n')}\n}\n`;
const themed = [...t.color.tokens, ...(t.shadow?.tokens ?? [])];

let out = themes
  .map((th, i) =>
    block(i ? `[data-theme="${th}"]` : `:root, [data-theme="${th}"]`, [
      ...themed.map((x) => `--${x.name}: ${of(x, th)}`),
      `color-scheme: ${th}`,
    ]),
  )
  .join('');
out += block(':root', [
  ...[...(t.spacing?.tokens ?? []), ...(t.radius?.tokens ?? [])].map((x) => `--${x.name}: ${x.value}`),
  ...Object.entries(t.type?.families ?? {}).map(([k, v]) => `--font-${k}: ${v}`),
]);
out += '\n' + bundle;
if (/<\/style/i.test(out)) {
  console.error('refused: the design system holds "</style", which would end a page\'s <style>');
  process.exit(1);
}

const literal = out.replace(/\\|`|\$\{/g, (m) => '\\' + m);
const file = new URL('../src/ui/designSystem.ts', import.meta.url);
fs.writeFileSync(
  file,
  '// Generated from the stackfork design system by scripts/sync-design-system.mjs. Do not edit by hand.\n' +
    `export const designSystemCss = \`${literal}\`;\n`,
);
console.log(`wrote ${path.relative(process.cwd(), file.pathname)}`);
