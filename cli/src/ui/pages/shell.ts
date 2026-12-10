import { designSystemCss } from '../designSystem.js';

export type Ctx = { theme: string; home: string; hub: string };
export type Page = { title: string; nav: string; body: string; script: string; css?: string };

// What every page shares: the design system, the header, the token, the sfk() call and the theme.
const css = `
* { box-sizing: border-box; }
[hidden] { display: none !important; }
h1, h2, h3 { margin: 0; }
p { margin: 0; }
.muted { color: var(--muted); }
.meta { font-size: 12px; color: var(--muted); }
.small { font-size: 11.5px; color: var(--muted); }
.mono { font-family: var(--font-mono); }
.err { color: var(--fail); overflow-wrap: anywhere; }
.warnt { color: var(--warn); }
.okt { color: var(--ok); }
.grow { flex-grow: 1; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-6) var(--space-10); min-width: 0; }
.sub { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8) var(--space-12); padding: var(--space-10) var(--space-24); background: var(--surface-2); border-bottom: 1px solid var(--line); }
.sub h1 { font-size: 17px; font-weight: 700; letter-spacing: -0.01em; }
.page-title { font-size: 24px; font-weight: 700; letter-spacing: -0.01em; }
main { display: flex; flex-direction: column; gap: var(--space-16); padding: var(--space-16) var(--space-24) 32px; min-width: 0; }
.panel { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius-10); padding: var(--space-14) var(--space-16); display: flex; flex-direction: column; gap: var(--space-12); min-width: 0; }
.panel > header { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-4) var(--space-8); }
.panel h2 { font-size: 15px; font-weight: 700; }
.panel .foot { margin-top: auto; font-size: 11.5px; color: var(--muted); }
.empty { padding: var(--space-24) var(--space-16); border: 1px dashed var(--dash); border-radius: var(--radius-10); font-size: 12.5px; color: var(--muted); text-align: center; }
.wrapx { overflow-x: auto; }
table.list { width: 100%; border-collapse: collapse; font-size: 12.5px; }
table.list th { text-align: left; font-size: 11.5px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); background: var(--surface-2); padding: var(--space-8) var(--space-16); border-bottom: 1px solid var(--line); white-space: nowrap; }
table.list td { padding: var(--space-10) var(--space-16); border-top: 1px solid var(--line-2); vertical-align: middle; overflow-wrap: anywhere; }
table.list tr:first-child td { border-top: none; }
.table-box { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius-10); overflow: hidden; }
.sfa-header__stack-wrap { position: relative; }
.sfa-menu-anchor .sfa-menu { min-width: 200px; }
.sfa-menu__item[aria-current="true"] { background: var(--select); box-shadow: inset 0 0 0 1px var(--select-line); }
.sfa-menu__item[aria-current="true"] > .sfa-menu__check { visibility: visible; }
#banner-note:empty { display: none; }
#banner-note { margin: var(--space-16) var(--space-24); }
#banner-note:not(:empty) + main { padding-top: 0; }
body.notoken #banner-note ~ :not(dialog) { display: none; }
main > #msg:empty { margin-top: calc(-1 * var(--space-16)); }
.sfa-disclosure__summary, .sfa-banner p { overflow-wrap: anywhere; }
dialog.sfa-dialog:not([open]) { display: none; }
dialog.sfa-dialog { padding: 0; width: min(440px, calc(100% - 2 * var(--space-16))); }
dialog.sfa-dialog::backdrop { background: color-mix(in srgb, var(--bg) 70%, transparent); }
dialog.sfa-dialog > form { display: flex; flex-direction: column; }
.sfa-dialog__actions.end { flex-direction: row-reverse; justify-content: flex-start; }
.sfa-dialog__body p { font-size: 12.5px; color: var(--ink-2); }
@media (max-width: 640px) {
  .sfa-header__bar, .sub { padding-left: var(--space-16); padding-right: var(--space-16); }
  main { padding: var(--space-12) var(--space-16) var(--space-24); }
  #banner-note { margin: var(--space-12) var(--space-16); }
  table.list th, table.list td { padding-left: var(--space-10); padding-right: var(--space-10); }
  .sfa-header__bar { position: relative; }
  .sfa-header__stack-wrap { position: static; }
  .sfa-header__stack-wrap .sfa-menu { top: 48px; left: var(--space-16); right: var(--space-16); width: auto; max-width: none; }
  .sfa-header__nav { flex-wrap: nowrap; overflow-x: auto; max-width: 100%; scrollbar-width: none; }
  .sfa-header__group { flex-wrap: nowrap; flex: none; }
}
`;

const logo = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5" stroke="currentColor" stroke-width="1.8"></rect><path d="M7 8h5M7 12h8M7 16h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path><circle cx="17" cy="16" r="1.8" fill="currentColor"></circle></svg>';
const favicon = 'data:image/svg+xml,' + encodeURIComponent(logo.replace('aria-hidden="true"', 'xmlns="http://www.w3.org/2000/svg"'));
const gear = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"></path><circle cx="12" cy="12" r="3"></circle></svg>';

const common = `
const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const STACK = Q.get('stack') || null;
let stackName = STACK, MODULES = [], MODULES_ERR = null, SETTINGS = null, STACKS = [], DEAD = false;
// The token arrives once in the fragment, which never reaches a server, and then lives in this tab only.
const TOKEN = (() => {
  const m = /^#t=([0-9a-f]+)$/.exec(location.hash);
  if (m) {
    try { sessionStorage.setItem('stackfork.token', m[1]); } catch (e) { /* kept for this page only */ }
    history.replaceState(null, '', location.pathname + location.search);
    return m[1];
  }
  try { return sessionStorage.getItem('stackfork.token'); } catch (e) { return null; }
})();

// A new sfk ui run opens the page with a new token; a tab that only sees the fragment change reloads to take it.
addEventListener('hashchange', () => { if (/^#t=/.test(location.hash)) location.reload(); });

function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || (v === false && typeof e[k] !== 'boolean')) continue;
    if (k === 'role' || k.includes('-') || k === 'for') e.setAttribute(k, v === true ? '' : v); else e[k] = v;
  }
  for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) e.append(k);
  return e;
}
// A rebuild keeps the focus on the control the user was on, when the new content has its equal.
function fill(node, ...kids) {
  const m = focusMark(node);
  node.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
  focusBack(m, node);
}
// The focused control inside root: by its id, else by the nearest data-key at or above it inside root, then its tag, text and place among the same there.
function focusMark(root) {
  const a = document.activeElement;
  if (!a || a === root || !root.contains(a)) return null;
  if (a.id) return { id: a.id };
  const h = a.closest('[data-key]');
  const key = h && h !== root && root.contains(h) ? h.dataset.key : null;
  const m = { key, self: key !== null && a === h, tag: a.tagName, text: a.textContent, n: 0 };
  if (!m.self) m.n = likes(key === null ? root : h, m).indexOf(a);
  return m;
}
function likes(s, m) { return [...s.querySelectorAll(m.tag)].filter((x) => x.textContent === m.text); }
function focusBack(m, root) {
  if (!m || (document.activeElement && document.activeElement !== document.body)) return;
  let t;
  if (m.id) t = document.getElementById(m.id);
  else {
    const s = m.key === null ? root : root.querySelector('[data-key="' + CSS.escape(m.key) + '"]');
    const l = s && !m.self ? likes(s, m) : [];
    t = m.self ? s : l[Math.min(m.n, l.length - 1)];
  }
  if (t) t.focus({ preventScroll: true });
}
function cli(text) { return el('code', { className: 'sfa-cli', textContent: text }); }
function code(text) { return el('code', { textContent: text }); }
// Links only to http(s): text from sfk never becomes a javascript: URL.
function safeUrl(u) { return typeof u === 'string' && /^https?:/i.test(u) ? u : null; }
function ext(u, text, cls) { const h = safeUrl(u); return h ? el('a', { className: cls || '', href: h, target: '_blank', rel: 'noopener', textContent: text }) : el('span', { textContent: text }); }
function go(path) {
  const [p, h] = path.split('#');
  return p + (STACK ? (p.includes('?') ? '&' : '?') + 'stack=' + encodeURIComponent(STACK) : '') + (h === undefined ? '' : '#' + h);
}
function ago(iso) {
  if (!iso) return '';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!isFinite(s)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  const d = new Date(iso);
  return s < 172800 ? 'yesterday ' + d.toTimeString().slice(0, 5) : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
function since(ms) { const s = Math.max(0, Math.round((Date.now() - ms) / 1000)); return s < 60 ? s + ' s ago' : ago(new Date(ms).toISOString()); }
function clock(d) { return (d || new Date()).toTimeString().slice(0, 5); }
function short(text) { return HOME ? String(text).split(HOME + '/').join('~/') : String(text); }
function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
function tilde(p) { p = String(p || ''); return HOME && (p === HOME || p.startsWith(HOME + '/')) ? '~' + p.slice(HOME.length) : p; }
// A Claude session waits for a permission prompt; mcp__server__tool reads as server · tool.
const asking = (s) => !!s.waiting && s.waiting.for === 'permission prompt';
function asks(w) { return [w.tool && w.tool.replace(/^mcp__(.+?)__/, '$1 · '), w.detail].filter(Boolean).join(' · '); }

function note(kind, kids) { fill($('banner-note'), kids ? el('div', { className: 'sfa-banner sfa-banner--' + kind, role: 'status' }, kids) : null); }
// A missing or old token: only this note shows, and nothing polls.
function noToken() {
  note('warn', [el('strong', { textContent: 'Open this page with sfk ui.' }), el('p', { textContent: 'The UI answers only the browser tab that sfk ui opened. Run sfk ui in your terminal; it opens this page again.' })]);
  DEAD = true;
  document.body.classList.add('notoken');
}
async function api(path, body) {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'X-Stackfork-Token': TOKEN || '', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: r.status + ' ' + r.statusText }));
  if (r.status === 403 && !j.code) noToken();
  if (!r.ok) throw Object.assign(new Error(j.error || String(r.status)), { code: j.code || 'http-' + r.status });
  return j;
}
// The data of the command's result line; its error line throws, with the code.
async function sfk(argv) { return (await answer(argv)).data; }
// The same with the exit and the lines; aspire's non-zero exit throws too.
async function answer(argv) {
  const r = await api('/api/sfk', { argv, stack: STACK || undefined });
  if (r.text !== undefined && r.exit !== 0) throw Object.assign(new Error(r.text.trim().split('\\n').pop() || 'exit ' + r.exit), { code: 'exit' });
  if (r.job !== undefined || r.text !== undefined) return { data: r, exit: 0, lines: [] };
  const end = r.lines.filter((l) => l.type === 'result' || l.type === 'error').pop();
  if (!end) {
    const said = r.lines.map((l) => l.line || l.message).filter(Boolean).pop();
    throw Object.assign(new Error(said || 'sfk ' + argv[0] + ' gave no result (exit ' + r.exit + ')'), { code: 'no-result' });
  }
  if (end.type === 'error') throw Object.assign(new Error(end.message), { code: end.code });
  return { data: end.data, exit: r.exit, lines: r.lines };
}
// A button's command. A failure (error line, non-zero exit, refusal, a target that did not open) shows as an error in o.out (#msg by default);
// a success shows o.ok ('Opened …' or 'Done.' by default, '' for nothing) for 5 s. The result data, or undefined when it failed.
async function action(argv, o) {
  o = o || {};
  const out = o.out || $('msg'), b = o.button;
  const m = b && document.activeElement === b ? focusMark(document.body) : null;
  if (b) b.disabled = true;
  try {
    const a = await answer(argv), d = a.data;
    const opened = d && Array.isArray(d.opened) ? d.opened : [], bad = opened.filter((x) => !x.ok);
    if (bad.length) throw new Error('Could not open ' + bad.map((x) => x.target + (x.detail ? ' (' + x.detail + ')' : '')).join(', ') + '.');
    if (a.exit) {
      const w = a.lines.filter((l) => l.type === 'warning').pop();
      throw new Error((d && typeof d.error === 'string' && d.error) || (w && w.message) || 'sfk ' + argv[0] + ' failed (exit ' + a.exit + ').');
    }
    tell(out, o.ok !== undefined ? o.ok : opened.length ? 'Opened ' + opened.map((x) => x.target).join(', ') + '.' : 'Done.');
    return d;
  } catch (e) {
    tell(out, (o.fail || '') + e.message, true);
  } finally {
    if (b) b.disabled = false;
    focusBack(m, document.body);
  }
}
// A short note in out: red when bad; a success clears itself after 5 s. Without out, a failure goes to the banner.
function tell(out, text, bad) {
  if (!out) { if (bad && text) note('fail', el('p', { textContent: text })); return; }
  out.textContent = text || '';
  out.classList.toggle('err', !!bad);
  out.classList.toggle('okt', !bad && !!text);
  if (text && !bad) setTimeout(() => { if (out.textContent === text) out.textContent = ''; }, 5000);
}
// A job's output, line by line, until it ends: the last line is its result or error.
async function follow(n, onLines) {
  let from = 0, all = [];
  for (;;) {
    const r = await api('/api/jobs/' + n + '?from=' + from);
    from = r.next;
    all = all.concat(r.lines);
    if (r.lines.length) onLines(r.lines, all);
    if (r.done) return { lines: all, exit: r.exit, end: all.filter((l) => l.type === 'result' || l.type === 'error').pop() || null };
    await new Promise((res) => setTimeout(res, 1000));
  }
}
async function job(argv, onLines, n) {
  const f = await follow(n !== undefined ? n : (await sfk(argv)).job, onLines || (() => {}));
  if (!f.end) throw Object.assign(new Error('sfk ' + argv.join(' ') + ' stopped before it finished'), { code: 'stopped' });
  if (f.end.type === 'error') throw Object.assign(new Error(f.end.message), { code: f.end.code });
  return f.end.data;
}
// Reads again every 5 s while the tab is visible; never two at once, none while a dialog is open or the token is refused.
function every(fn) {
  let busy = false;
  const tick = async () => {
    if (busy || document.hidden || DEAD || document.querySelector('dialog[open]')) return;
    busy = true;
    try { await fn(); } finally { busy = false; }
  };
  tick();
  setInterval(tick, 5000);
  document.addEventListener('visibilitychange', tick);
}
function confirmDialog(title, sub, text, cmd, okLabel, danger) {
  const d = $('confirm');
  $('confirm-h').textContent = title;
  $('confirm-sub').textContent = sub;
  $('confirm-text').textContent = text;
  if (cmd) fill($('confirm-cmd'), 'Same as ', code(cmd));
  else fill($('confirm-cmd'));
  const ok = $('confirm-ok');
  ok.textContent = okLabel;
  ok.className = 'sfa-btn ' + (danger ? 'sfa-btn--danger' : 'sfa-btn--primary');
  const m = focusMark(document.body);
  d.returnValue = '';
  d.showModal();
  return new Promise((res) => d.addEventListener('close', () => {
    // An opener that was rebuilt leaves the focus in the closed dialog.
    if (d.contains(document.activeElement)) document.activeElement.blur();
    focusBack(m, document.body);
    res(d.returnValue === 'ok');
  }, { once: true }));
}

const dark = matchMedia('(prefers-color-scheme: dark)');
let themePref = document.documentElement.dataset.pref || 'system';
function applyTheme(t) {
  if (t) themePref = t;
  document.documentElement.dataset.theme = themePref === 'system' ? (dark.matches ? 'dark' : 'light') : themePref;
}
dark.addEventListener('change', () => applyTheme());
applyTheme();

function moduleOn(name) { const m = MODULES.find((x) => x.name === name); return !!(m && m.on); }
function toggleMenu(btn, menu, open) {
  const show = open === undefined ? menu.hidden : open;
  menu.hidden = !show;
  btn.setAttribute('aria-expanded', String(show));
}
// The header follows sfk modules: Systems only with Targets on, Sessions only with Claude sessions on.
async function header() {
  const [mods, stacks, settings] = await Promise.allSettled([sfk(['modules']), sfk(['stacks']), sfk(['settings'])]);
  if (DEAD) return new Promise(() => {});
  if (settings.status === 'fulfilled') { SETTINGS = settings.value; applyTheme(SETTINGS.ui && SETTINGS.ui.theme); }
  if (mods.status === 'fulfilled') MODULES = mods.value;
  MODULES_ERR = mods.status === 'rejected' ? mods.reason : null;
  const list = stacks.status === 'fulfilled' ? stacks.value : [];
  STACKS = list;
  const def = list.find((s) => s.default) || list[0];
  stackName = STACK || (def ? def.name : null);
  $('stack-value').textContent = stackName || 'none';
  fill($('stack-menu'), list.map((s) => el('a', { className: 'sfa-menu__item', 'aria-current': s.name === stackName ? 'true' : null, href: location.pathname + '?stack=' + encodeURIComponent(s.name) },
    el('span', { className: 'sfa-menu__check', 'aria-hidden': 'true', textContent: s.name === stackName ? '✓' : '' }),
    el('span', { className: 'sfa-menu__text' }, el('span', { className: 'sfa-menu__label sfa-menu__label--mono', textContent: s.name }), el('span', { className: 'sfa-menu__desc sfa-menu__desc--mono', textContent: tilde(s.path) })))),
    el('hr', { className: 'sfa-menu__sep', 'aria-hidden': 'true' }), el('p', { className: 'sfa-menu__note', textContent: 'sfk stacks lists them; sfk stacks add <folder> adds one (you run it).' }));
  $('nav-systems').hidden = !moduleOn('targets');
  $('nav-sessions').hidden = !moduleOn('sessions');
  const cur = document.querySelector('.sfa-header__tab[aria-current="page"]');
  if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
  const setup = MODULES.filter((m) => m.state === 'needs-setup').length;
  $('gear-dot').hidden = !setup;
  $('gear').setAttribute('aria-label', setup ? 'Settings, ' + plural(setup, 'module needs', 'modules need') + ' setup' : 'Settings');
  for (const a of document.querySelectorAll('[data-go]')) a.href = go(a.dataset.go);
  if (stacks.status === 'rejected' && stacks.reason.code !== 'http-403') note('fail', [el('strong', { textContent: 'sfk stacks failed.' }), el('p', { textContent: stacks.reason.message })]);
  else if (!list.length && TOKEN) note('warn', [el('strong', { textContent: 'No stack is registered.' }), el('p', {}, 'Register one in your terminal with ', code('sfk stacks add <stack folder>'), ', then reload.')]);
  else if (STACK && !list.some((s) => s.name === STACK)) note('fail', [el('strong', { textContent: 'No stack ' + STACK + '.' }), el('p', { textContent: 'Pick a registered stack from the stack menu.' })]);
}
$('stack-btn').addEventListener('click', () => toggleMenu($('stack-btn'), $('stack-menu')));
document.addEventListener('click', (e) => { if (!e.target.closest('.sfa-header__stack-wrap')) toggleMenu($('stack-btn'), $('stack-menu'), false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('stack-menu').hidden) { toggleMenu($('stack-btn'), $('stack-menu'), false); $('stack-btn').focus(); } });
$('stack-menu').parentElement.addEventListener('focusout', (e) => { if (!e.currentTarget.contains(e.relatedTarget)) toggleMenu($('stack-btn'), $('stack-menu'), false); });
// Never settles without a token: no page loads or polls.
const READY = TOKEN ? header() : (noToken(), new Promise(() => {}));
`;

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const tab = (nav: string, name: string, href: string, label: string, extra = ''): string =>
  `<a class="sfa-header__tab" data-go="${href}" href="${href}"${nav === name ? ' aria-current="page"' : ''}${extra}>${label}</a>`;

export function render(p: Page, ctx: Ctx): string {
  const json = (v: string): string => JSON.stringify(v).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en" data-pref="${esc(ctx.theme)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.title)} · stackfork</title>
<link rel="icon" href="${favicon}">
<style>
${designSystemCss}
${css}
${p.css ?? ''}
</style>
</head>
<body>
<header class="sfa-header">
  <div class="sfa-header__bar">
    <a class="sfa-header__logo" data-go="/" href="/">${logo}stackfork</a>
    <div class="sfa-header__stack-wrap sfa-menu-anchor">
      <button type="button" class="sfa-header__stack" id="stack-btn" aria-expanded="false" aria-controls="stack-menu" title="Switch stack"><span class="sfa-header__stack-label">stack</span><span class="sfa-header__stack-value" id="stack-value">…</span><span class="sfa-header__stack-label" aria-hidden="true">▾</span></button>
      <div class="sfa-menu" id="stack-menu" tabindex="-1" hidden></div>
    </div>
    <nav class="sfa-header__nav" aria-label="Modules">
      <div class="sfa-header__group" role="group" aria-label="Stack module">
        <span class="sfa-header__group-label" aria-hidden="true">Stack</span>
        ${tab(p.nav, 'workspaces', '/', 'Workspaces')}
        ${tab(p.nav, 'sessions', '/sessions', 'Sessions', ' id="nav-sessions" hidden')}
        ${tab(p.nav, 'systems', '/systems', 'Systems', ' id="nav-systems" hidden')}
        ${tab(p.nav, 'config', '/config', 'Config')}
        ${tab(p.nav, 'health', '/health', 'Health')}
      </div>
    </nav>
    <span class="sfa-header__spacer"></span>
    <a class="sfa-btn sfa-btn--primary" data-go="/new" href="/new">New workspace</a>
    <a class="sfa-header__gear" id="gear" data-go="/settings" href="/settings" aria-label="Settings"${p.nav === 'settings' ? ' aria-current="page"' : ''}>${gear}<span class="sfa-header__gear-dot" id="gear-dot" aria-hidden="true" hidden></span></a>
  </div>
</header>
<div id="banner-note"></div>
${p.body}
<dialog class="sfa-dialog" id="confirm" aria-labelledby="confirm-h" aria-describedby="confirm-text">
  <form method="dialog">
    <div class="sfa-dialog__head"><h2 class="sfa-dialog__title" id="confirm-h"></h2><p class="sfa-dialog__sub" id="confirm-sub"></p></div>
    <div class="sfa-dialog__body"><p id="confirm-text"></p></div>
    <div class="sfa-dialog__foot">
      <p class="sfa-effects__foot" id="confirm-cmd"></p>
      <div class="sfa-dialog__actions end"><button value="ok" id="confirm-ok"></button><button value="cancel" class="sfa-btn" autofocus>Cancel</button></div>
    </div>
  </form>
</dialog>
<script>
const HOME = ${json(ctx.home)}, HUB = ${json(ctx.hub)};
${common}
${p.script}
</script>
</body>
</html>`;
}
