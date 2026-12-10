import { modelFns } from './configModel.js';
import type { Page } from './shell.js';

// The stack's files, as a form per entry or as text. sfk config get reads a file with its parsed value; the form's
// edits go to sfk config edit as a list of {path, value|remove}, the text to sfk config write. Both check the new
// file in a copy of the stack folder first (--dry-run: the diff and the check), then write it. secrets.jsonc shows
// names only and takes one value at a time through sfk config secret, value on stdin.
export const config: Page = {
  title: 'Stack config',
  nav: 'config',
  css: `
#check-list { padding: 0 var(--space-24) var(--space-12); background: var(--surface-2); border-bottom: 1px solid var(--line); }
.crow { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-4) var(--space-10); }
.linkbtn { font: inherit; font-family: var(--font-mono); font-size: 11.5px; border: none; background: transparent; padding: 0; color: var(--link); cursor: pointer; }
#dirty { display: inline-flex; align-items: center; gap: var(--space-6); }
#toast:empty { display: none; }
.split { display: flex; flex-wrap: wrap; gap: var(--space-16); align-items: flex-start; }
.files { flex: 1 1 260px; max-width: 340px; background: var(--card); border: 1px solid var(--line); border-radius: var(--radius-10); padding: var(--space-8); display: flex; flex-direction: column; gap: var(--space-2); }
.files > .sfa-field { padding: var(--space-4) var(--space-4) var(--space-8); }
.fgroup { margin-top: var(--space-4); padding-top: var(--space-4); border-top: 1px solid var(--line-2); display: flex; flex-direction: column; gap: var(--space-2); }
.fgroup > .sfa-disclosure { width: 100%; }
.ghead { padding: var(--space-6) var(--space-8) var(--space-2) 26px; font-size: 10.5px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
.item { font: inherit; display: grid; grid-template-columns: 8px minmax(0, 1fr) auto; align-items: center; gap: var(--space-8); width: 100%; min-height: 30px; padding: 3px var(--space-8) 3px 18px; border: none; border-radius: var(--radius-6); background: transparent; color: var(--ink); cursor: pointer; text-align: left; }
.item:hover { background: var(--surface-2); }
.item[aria-current="true"] { background: var(--select); box-shadow: inset 0 0 0 1px var(--select-line); }
.item > .mono { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.item > .sum { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 140px; }
.dot-dirty { background: var(--claude); }
.dot-warn { background: var(--warn); }
.dot-fail { background: var(--fail); }
.dot-none { visibility: hidden; }
.legend { margin: var(--space-8) var(--space-8) var(--space-4); font-size: 11px; color: var(--muted); display: flex; flex-wrap: wrap; gap: var(--space-4) var(--space-10); }
.legend > span { display: inline-flex; align-items: center; gap: 5px; }
.nomatch { padding: var(--space-12) var(--space-8); font-size: 12px; color: var(--muted); }
.edit { flex: 999 1 560px; min-width: 0; display: flex; flex-direction: column; gap: var(--space-12); }
#form { display: flex; flex-direction: column; gap: var(--space-12); }
.card { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius-10); min-width: 0; overflow: hidden; }
.card.open { overflow: visible; }
.card > header { padding: var(--space-12) var(--space-16); border-bottom: 1px solid var(--line-2); display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-4) var(--space-8); }
.card h3 { font-size: 13.5px; font-weight: 600; }
.card h3 .n { font-weight: 400; color: var(--muted); }
#preview { border-color: var(--select-line); }
.lbl { font-size: 11.5px; color: var(--muted); }
.cbody { padding: var(--space-12) var(--space-16); display: flex; flex-direction: column; gap: var(--space-8); min-width: 0; }
.cbody + .cbody { border-top: 1px solid var(--line-2); }
.grid { padding: var(--space-14) var(--space-16); display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--space-12) var(--space-16); }
.grid0 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--space-10) var(--space-16); }
.full { grid-column: 1 / -1; }
.cfoot { padding: var(--space-10) var(--space-16); border-top: 1px solid var(--line-2); font-size: 11.5px; color: var(--muted); }
.headcard { padding: var(--space-14) var(--space-16); display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-6) var(--space-14); }
.headcard > div { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
.headcard h2 { font-family: var(--font-mono); font-size: 17px; font-weight: 600; overflow-wrap: anywhere; }
.crumbs { font-family: var(--font-mono); font-size: 11.5px; color: var(--muted); overflow-wrap: anywhere; }
.rov { display: flex; align-items: center; min-height: 32px; padding: 0 var(--space-10); border: 1px dashed var(--line); border-radius: var(--radius-6); font-family: var(--font-mono); font-size: 12px; color: var(--ink-2); overflow-wrap: anywhere; }
[data-pre].chg { box-shadow: inset 3px 0 0 var(--claude); }
.sfa-field[data-pre].chg, .sfa-check[data-pre].chg { box-shadow: none; }
.sfa-field.chg :is(input, select, textarea) { border-color: var(--claude); }
.sfa-check.chg code { color: var(--claude); }
.dep { padding: var(--space-12) var(--space-16); border-top: 1px solid var(--line-2); display: flex; flex-direction: column; gap: var(--space-8); min-width: 0; }
.depname { font-size: 13px; font-weight: 600; }
.dep .env, .dep .addrow, .dep > .small { margin-left: var(--space-12); }
.dep .env { padding-left: var(--space-12); border-left: 2px solid var(--line-2); }
.dep .env.chg { border-left-color: var(--claude); box-shadow: none; }
.env { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) auto; gap: var(--space-8); align-items: center; }
.key { font-family: var(--font-mono); font-size: 12px; color: var(--ink-2); overflow-wrap: anywhere; }
.val { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) 3px; min-height: 28px; padding: 0 var(--space-8); border: 1px solid var(--line-2); border-radius: var(--radius-6); background: var(--surface-2); min-width: 0; }
.val > .mono { font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
.acts { display: flex; gap: var(--space-2); }
.none { font-size: 12px; color: var(--muted); }
.ebt { margin-left: var(--space-12); padding: var(--space-8) var(--space-10); border: 1px dashed var(--dash); border-radius: var(--radius-8); display: flex; flex-direction: column; gap: var(--space-6); }
.ebt .r { display: grid; grid-template-columns: 70px minmax(0, 1fr) minmax(0, 1.2fr); gap: var(--space-8); align-items: center; font-size: 12px; }
.ebt .r > .sfa-tag { justify-self: start; }
.ebt .mono { overflow-wrap: anywhere; }
.users { font: inherit; display: grid; grid-template-columns: minmax(150px, 1fr) minmax(0, 1.4fr) auto; gap: var(--space-10); align-items: center; width: 100%; min-height: 38px; padding: var(--space-4) var(--space-16); border: none; border-top: 1px solid var(--line-2); background: transparent; color: var(--ink); cursor: pointer; text-align: left; }
.users:hover { background: var(--surface-2); }
.users > .mono { font-size: 12.5px; overflow-wrap: anywhere; }
.users > .how { font-size: 11.5px; color: var(--ink-2); }
.repos td { vertical-align: top; }
.repos td:first-child { font-family: var(--font-mono); font-weight: 500; padding-top: var(--space-14); }
.secacts { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--space-10) var(--space-16); }
.secacts > div { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-4); }
.pw { display: flex; flex-direction: column; gap: var(--space-8); padding: var(--space-12); border: 1px solid var(--select-line); border-radius: var(--radius-8); background: var(--select); }
.pw .sfa-field { max-width: 420px; }
.editor { width: 100%; min-height: 60vh; resize: vertical; padding: var(--space-12); border: 1px solid var(--line); border-radius: var(--radius-8); background: var(--card); color: var(--ink); font-family: var(--font-mono); font-size: 12px; line-height: 1.5; tab-size: 2; white-space: pre; overflow-wrap: normal; overflow-x: auto; }
.editor:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.diff { margin: 0; max-height: 360px; overflow: auto; padding: var(--space-10) var(--space-12); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--radius-8); font-family: var(--font-mono); font-size: 11.5px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.diff .add { color: var(--done-text); background: var(--done-bg); }
.diff .del { color: var(--fail-text); background: var(--fail-bg); }
.diff .hunk { color: var(--muted); }
.addnav { margin: var(--space-4) 0 var(--space-4) 18px; }
.vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.refs { margin: 0; padding-left: var(--space-16); font-size: 12px; overflow-wrap: anywhere; }
#name-note:empty { display: none; }
#name-note { display: flex; flex-direction: column; gap: var(--space-6); margin-top: var(--space-10); }
.chkrows { display: flex; flex-direction: column; gap: var(--space-6); }
.chkrows:empty { display: none; }
@media (max-width: 640px) {
  .files { max-width: none; }
  #check-list { padding-left: var(--space-16); padding-right: var(--space-16); }
  .env, .users, .ebt .r { grid-template-columns: minmax(0, 1fr); }
  .sfa-menu--picker { width: calc(100vw - 2 * var(--space-24)); }
}
`,
  body: `
<div class="sub">
  <h1>Stack config</h1>
  <code class="sfa-code" id="dir"></code>
  <span id="check"><span class="meta">sfk check …</span></span>
  <span class="grow"></span>
  <div class="sfa-seg" role="group" aria-label="View">
    <button type="button" class="sfa-seg__item" id="v-form" aria-pressed="true">Form</button>
    <button type="button" class="sfa-seg__item" id="v-jsonc" aria-pressed="false">JSONC</button>
  </div>
  <span class="meta" id="dirty" role="status"></span>
  <button type="button" class="sfa-btn" id="revert" disabled>Revert</button>
  <button type="button" class="sfa-btn sfa-btn--primary" id="save" disabled>Save…</button>
</div>
<div id="check-list" hidden></div>
<main>
  <div id="toast" role="status"></div>
  <div class="split">
    <nav class="files" aria-label="Config files" id="files">
      <div class="sfa-field"><label class="sfa-field__label" for="q">Search entries</label><input type="search" id="q" placeholder="shop-web, sql-dev, redis-local…" autocomplete="off" spellcheck="false"></div>
      <div id="tree"></div>
      <p class="legend"><span><span class="sfa-dot dot-fail" aria-hidden="true"></span>sfk check error</span><span><span class="sfa-dot dot-warn" aria-hidden="true"></span>sfk check warns</span><span><span class="sfa-dot dot-dirty" aria-hidden="true"></span>unsaved</span></p>
    </nav>
    <section class="edit" id="edit" aria-label="Selected entry">
      <div id="head"></div>
      <div id="form"><p class="empty">Reading…</p></div>
      <section class="card" id="preview" aria-label="Change preview" hidden></section>
    </section>
  </div>
</main>
<dialog class="sfa-dialog" id="name-dlg" aria-labelledby="name-h" aria-describedby="name-sub">
  <form method="dialog">
    <div class="sfa-dialog__head"><h2 class="sfa-dialog__title" id="name-h"></h2><p class="sfa-dialog__sub mono" id="name-sub"></p></div>
    <div class="sfa-dialog__body">
      <div class="sfa-field sfa-field--mono"><label class="sfa-field__label" for="name-in">Name</label><input type="text" id="name-in" autocomplete="off" spellcheck="false" aria-describedby="name-err name-note"><span class="sfa-field__hint err" id="name-err" aria-live="polite"></span></div>
      <div id="name-note"></div>
    </div>
    <div class="sfa-dialog__foot"><div class="sfa-dialog__actions end"><button value="ok" id="name-ok" class="sfa-btn sfa-btn--primary"></button><button value="cancel" class="sfa-btn">Cancel</button></div></div>
  </form>
</dialog>`,
  script: `
${modelFns.map((f) => f.toString()).join('\n')}
const NL = String.fromCharCode(10);
const TEXT_FILES = ['stack.jsonc', 'services.jsonc', 'externals.jsonc', 'personal.jsonc', 'secrets.example.jsonc'];
const NAV_FILES = ['stack.jsonc', 'services.jsonc', 'externals.jsonc', 'personal.jsonc', 'secrets.jsonc', 'secrets.example.jsonc'];
const ICON = {
  caret: '<svg class="sfa-disclosure__caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  edit: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>',
  x: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  trash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg>',
  lock: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
};
const F = {};
let names = { Secrets: [], ConnectionStrings: [] }, namesErr = null, loaded = false, mode = 'form', sel = Q.get('entry'), jfile = null, query = '';
let closed = {}, editing = null, picker = false, ebt = {}, replaceOpen = false, secSay = null, toast = null, chk = null, checkAt = null, checkOpen = false;
let running = [], preview = null, textPreview = null, busy = false, extChk = {};
const KIND = { svc: 'service', ext: 'external', env: 'environment', repo: 'repo' };
const FILE = { svc: 'services.jsonc', ext: 'externals.jsonc', env: 'externals.jsonc', repo: 'stack.jsonc' };

const arr = (v) => Array.isArray(v) ? v : [];
const keys = (v) => isObj(v) ? Object.keys(v) : [];
const enc = (x) => encodeURIComponent(typeof x === 'string' ? x : JSON.stringify(x));
const fid = (f, path) => 'f-' + enc([f].concat(path));
const pre = (f, path) => JSON.stringify([f].concat(path));
const caret = () => el('span', { innerHTML: ICON.caret, style: 'display: contents' });
const tone = (t) => t === 'local' ? 'local' : /dev/i.test(t) ? 'dev' : /stage/i.test(t) ? 'stage' : 'other';
const str = (s) => s === '' ? undefined : s;
const numOr = (s) => s.trim() === '' ? undefined : /^[0-9]+$/.test(s.trim()) ? Number(s.trim()) : s;
const lines = (s) => { const l = s.split(NL).map((x) => x.trim()).filter(Boolean); return l.length ? l : undefined; };
function at(v, path) { for (const k of path) { if (v === null || typeof v !== 'object') return undefined; v = v[k]; } return v; }
function overlap(a, b) { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return false; return true; }
function D(f) { return F[f] ? F[f].doc : null; }
function svcs() { const d = D('services.jsonc'); return d && isObj(d.services) ? d.services : {}; }
function exts() { const d = D('externals.jsonc'); return isObj(d) ? d : {}; }
function envKey(X) { return keys(X).find((e) => e.toLowerCase() === 'env'); }
function docs() { const o = {}; for (const f of ['stack.jsonc', 'services.jsonc', 'externals.jsonc', 'personal.jsonc']) o[f] = D(f) || {}; return o; }
function sourceOf(k, u) { return (isObj(u) && u.from) || k; }
function usesOf(s) { return isObj(s) && isObj(s.uses) ? s.uses : {}; }

// Reading
async function loadFile(f) {
  try {
    const g = await sfk(['config', 'get', f]);
    let bad = g.parseError || null;
    if (!bad && g.text !== null && g.value === undefined) bad = 'sfk config get gave no parsed value.';
    if (!bad && g.value !== null && g.value !== undefined && !isObj(g.value)) bad = 'The file is not a JSON object.';
    const saved = bad ? null : isObj(g.value) ? g.value : {};
    F[f] = { path: g.path, hash: g.hash, text: g.text, parseError: bad, saved, doc: clone(saved), err: null };
  } catch (e) { F[f] = { err: e.message, saved: null, doc: null, text: null }; }
}
async function loadNames() {
  try { const g = await sfk(['config', 'get', 'secrets.jsonc']); names = g.names || { Secrets: [], ConnectionStrings: [] }; namesErr = null; }
  catch (e) { names = { Secrets: [], ConnectionStrings: [] }; namesErr = e.message; }
}
async function loadLs() {
  try {
    const rows = await sfk(['ls'].concat(stackName ? ['--stack', stackName] : []));
    running = arr(rows).filter((r) => r.id !== 'main' && r.state === 'running' && (!stackName || !r.stack || r.stack === stackName));
  } catch (e) { running = []; }
}
async function loadAll() {
  await Promise.all(TEXT_FILES.map(loadFile).concat([loadNames()]));
  const p = F['stack.jsonc'] && F['stack.jsonc'].path;
  if (p) $('dir').textContent = tilde(p.slice(0, p.length - 'stack.jsonc'.length - 1));
}

// Changes
function allUnits() { const out = []; for (const f of TEXT_FILES) if (D(f)) for (const u of units(F[f].saved, F[f].doc)) out.push([f].concat(u)); return out; }
function textDirty() { return mode === 'jsonc' && !!$('text') && !!F[jfile] && $('text').value !== (F[jfile].text || ''); }
function anyDirty() { return allUnits().length > 0 || textDirty(); }
function dirtyEntry(e, U) { return U.some((u) => u[0] === e.file && e.pre.some((p) => overlap(u.slice(1), p))); }
// A number or a boolean stays one while its text still reads as one.
function typed(t, was) {
  if (typeof was === 'number' && t.trim() !== '' && !isNaN(Number(t))) return Number(t);
  if (typeof was === 'boolean' && (t === 'true' || t === 'false')) return t === 'true';
  return t;
}
function put(f, path, v) {
  note();
  const x = F[f];
  if (!x || !x.doc) return;
  let o = x.doc;
  for (let i = 0; i < path.length - 1; i++) {
    const k = path[i];
    if (o[k] === null || typeof o[k] !== 'object') { if (v === undefined) return; o[k] = typeof path[i + 1] === 'number' ? [] : {}; }
    o = o[k];
  }
  const k = path[path.length - 1];
  if (v === undefined) { if (Array.isArray(o)) o.splice(k, 1); else delete o[k]; } else o[k] = v;
  edited();
}
function edited() {
  toast = null;
  renderToast();
  dropPreview();
  renderSub();
  renderNav();
  renderHead();
  mark();
}
function rename(f, path, a, b) {
  const obj = at(D(f), path), o = {};
  for (const k of Object.keys(obj)) o[k === a ? b : k] = obj[k];
  put(f, path, o);
}
function setDocs(nd) {
  note();
  for (const f of Object.keys(nd)) if (F[f] && F[f].doc && !same(F[f].doc, nd[f])) F[f].doc = nd[f];
  edited();
}
function focusId(id) { const n = $(id); if (n) n.focus(); }

// Add, rename and remove a service, an external, an environment of external x or a repo: edits like any other, saved with Save.
function taken(kind, x) {
  if (kind === 'svc') return keys(svcs()).concat(keys((D('services.jsonc') || {}).groups));
  if (kind === 'ext') return keys(exts());
  if (kind === 'env') return keys(exts()[x]);
  return arr((D('stack.jsonc') || {}).repos).map((r) => String(isObj(r) ? r.folder : ''));
}
// The name, or null when cancelled. problem(name) says why a name can't be used.
function askName(title, sub, value, problem, okLabel, notes) {
  const d = $('name-dlg'), i = $('name-in'), ok = $('name-ok'), err = $('name-err');
  $('name-h').textContent = title;
  $('name-sub').textContent = sub;
  fill($('name-note'), notes || null);
  ok.textContent = okLabel;
  i.value = value;
  err.textContent = '';
  ok.disabled = !!problem(value);
  i.oninput = () => { const p = problem(i.value.trim()); err.textContent = p || ''; ok.disabled = !!p; };
  const m = focusMark(document.body);
  d.returnValue = '';
  d.showModal();
  i.select();
  return new Promise((res) => d.addEventListener('close', () => {
    if (d.contains(document.activeElement)) document.activeElement.blur();
    focusBack(m, document.body);
    const n = i.value.trim();
    res(d.returnValue === 'ok' && !problem(n) ? n : null);
  }, { once: true }));
}
const ADD_NOTE = {
  svc: 'It starts empty: set its project under Run (yarn, npm, python, command, image or dockerfile in JSONC).',
  ext: 'Add its environments next, such as dev and stage.',
  env: 'It starts with an empty url. Consumers read each variable as {name}.',
  repo: 'A folder under the stack root with the repo checked out. Its base branch starts as main.',
};
async function addEntry(kind, x) {
  const f = FILE[kind];
  const n = await askName(kind === 'env' ? 'Add an environment to ' + x : kind === 'ext' ? 'Add an external' : 'Add a ' + KIND[kind], f,
    '', (v) => nameProblem(v, taken(kind, x), kind === 'env'), 'Add', el('p', { className: 'small', textContent: ADD_NOTE[kind] }));
  if (!n) return;
  if (kind === 'svc' || kind === 'ext') { put(f, kind === 'svc' ? ['services', n] : [n], {}); pick(kind + ':' + n, true); return; }
  if (kind === 'env') {
    put(f, [x, n], { url: '' });
    editing = rowId(f, [x, n], 'url');
    renderForm();
    focusId('ev-' + enc(editing));
    return;
  }
  const i = arr(D(f).repos).length;
  put(f, ['repos', i], { folder: n, base: 'main' });
  renderForm();
  focusId(fid(f, ['repos', i, 'base']));
}
const LEFT = {
  svc: (o) => 'Not changed: target picks saved in workspaces for ' + o + ', and running workspaces until their next sfk up.',
  ext: () => 'Not changed: the sfk ext names of its environments, and running workspaces until their next sfk up.',
  env: (o) => 'Not changed: workspaces whose saved target is ' + o + ', a default set in secrets.jsonc, and its sfk ext name.',
  repo: (o) => 'Not changed: the folder itself. Rename ' + o + ' under the stack root yourself; workspaces made before keep repos/' + o + '.',
};
function refList(R) { return el('ul', { className: 'refs' }, R.map((r) => el('li', { className: 'mono', textContent: r.where }))); }
async function renameEntry(kind, old, x) {
  const R = refsTo(docs(), kind, old, x), others = taken(kind, x).filter((t) => t !== old);
  const twin = kind === 'svc' ? Object.hasOwn(exts(), old) && 'externals.jsonc' : kind === 'ext' ? Object.hasOwn(svcs(), old) && 'services.jsonc' : false;
  const nu = await askName('Rename ' + KIND[kind] + ' ' + old, FILE[kind] + (x ? ' › ' + x : ''), old,
    (n) => n === old ? 'Type a new name.' : nameProblem(n, others, kind === 'env'), 'Rename',
    [R.length ? [el('p', { className: 'small', textContent: 'Also changes ' + plural(R.length, 'place') + ' that name it:' }), refList(R)] : el('p', { className: 'small', textContent: 'Nothing else in the stack files names it.' }),
      el('p', { className: 'small', textContent: LEFT[kind](old) }),
      twin ? el('div', { className: 'sfa-banner sfa-banner--warn sfa-banner--compact' }, el('p', { textContent: twin + ' has ' + old + ' too. A uses entry gets local from the service and the environments from the external only while the two share a name: rename that one to the same name.' })) : null]);
  if (!nu) return;
  setDocs(renameIn(docs(), kind, old, nu, x).docs);
  const t = { text: 'Renamed ' + old + ' to ' + nu + (R.length ? ' in ' + plural(R.length + 1, 'place') : '') + '. Save writes it.' };
  if (kind === 'svc' || kind === 'ext') { await pick(kind + ':' + nu, true); toast = t; renderToast(); return; }
  toast = t;
  renderToast();
  renderForm();
  focusId(kind === 'env' ? 'env-rn-' + enc(nu) : 'repo-rn-' + taken('repo').indexOf(nu));
}
async function removeEntry(kind, name, x, path) {
  const R = refsTo(docs(), kind, name, x).filter((r) => !r.self);
  const ok = await confirmDialog('Remove ' + KIND[kind] + ' ' + name + '?', FILE[kind] + (x ? ' › ' + x : ''),
    (R.length ? 'These still name it and break: ' + R.map((r) => r.where).join(', ') + '. ' : 'Nothing else in the stack files names it. ') + 'It goes when you save; Revert brings it back.', null, 'Remove', true);
  if (!ok) return;
  put(FILE[kind], path, undefined);
  if (kind === 'svc' || kind === 'ext') { sel = null; render(); focusId('entry-title'); return; }
  renderForm();
  focusId(kind === 'env' ? 'add-env' : 'add-repo');
}
function mark() {
  const U = allUnits();
  for (const n of $('form').querySelectorAll('[data-pre]')) {
    const p = JSON.parse(n.dataset.pre);
    n.classList.toggle('chg', U.some((u) => u[0] === p[0] && overlap(u.slice(1), p.slice(1))));
  }
}

// Entries
function entries() {
  const out = [], s = D('stack.jsonc'), p = D('personal.jsonc');
  if (s) {
    out.push({ key: 'stack:repos', kind: 'stack', file: 'stack.jsonc', name: 'Repos', path: 'repos', sum: plural(arr(s.repos).length, 'repo'), pre: [['repos']] });
    out.push({ key: 'stack:workspace', kind: 'stack', file: 'stack.jsonc', name: 'Workspace', path: 'workspace', sum: isObj(s.workspace) && s.workspace.idMax ? 'idMax ' + s.workspace.idMax : '', pre: [['workspace']] });
    out.push({ key: 'stack:hooks', kind: 'stack', file: 'stack.jsonc', name: 'Hooks', path: 'hooks, rm', sum: plural(arr(s.hooks).length, 'hook'), pre: [['hooks'], ['rm']] });
  }
  for (const [n, v] of Object.entries(svcs())) out.push({ key: 'svc:' + n, kind: 'svc', file: 'services.jsonc', name: n, group: (isObj(v) && v.group) || 'Top level', path: 'services.' + n, sum: 'uses ' + keys(usesOf(v)).length + ' · env ' + keys(v && v.env).length, pre: [['services', n]] });
  for (const [n, v] of Object.entries(exts())) out.push({ key: 'ext:' + n, kind: 'ext', file: 'externals.jsonc', name: n, path: n, sum: keys(v).filter((e) => e !== envKey(v)).join(' · '), pre: [[n]] });
  if (p) {
    out.push({ key: 'per:Personal', kind: 'per', file: 'personal.jsonc', name: 'Personal', path: 'Personal', sum: plural(keys(p.Personal).length, 'value'), pre: [['Personal']] });
    out.push({ key: 'per:Services', kind: 'per', file: 'personal.jsonc', name: 'Services', path: 'Services', sum: plural(keys(p.Services).length, 'override'), pre: [['Services']] });
  }
  const R = scanRefs(docs());
  for (const sec of ['ConnectionStrings', 'Secrets']) {
    const kind = sec === 'Secrets' ? 'secret' : 'cs', list = arr(names[sec]).slice();
    for (const r of R) { const t = tokOf(r.token); if (t.kind === kind && !list.some((n) => n.toLowerCase() === t.name.toLowerCase())) list.push(t.name); }
    for (const n of list) out.push({ key: 'sec:' + sec + ':' + n, kind: 'sec', file: 'secrets.jsonc', name: n, group: sec, sec, n, path: sec + '.' + n, st: secStatus(n, sec, names, R), pre: [] });
  }
  return out;
}
function entryByKey(k) { const E = entries(); return E.find((e) => e.key === k) || E.find((e) => e.key.toLowerCase() === String(k).toLowerCase()) || null; }
function cur() {
  const E = entries();
  return E.find((e) => e.key === sel) || E.find((e) => e.key.toLowerCase() === String(sel).toLowerCase()) || E.find((e) => e.kind === 'svc') || E[0] || null;
}
function checkMarks() {
  const m = {};
  if (!chk) return m;
  for (const x of arr(chk.errors)) { const k = entryOfMessage(x); if (k) m[k] = 'fail'; }
  for (const x of arr(chk.warnings)) { const k = entryOfMessage(x); if (k && !m[k]) m[k] = 'warn'; }
  return m;
}
function ownerOf(r) {
  const p = r.path;
  if (r.file === 'services.jsonc' && p[0] === 'services') return { key: 'svc:' + p[1], name: p[1], depth: 2 };
  if (r.file === 'externals.jsonc') return { key: 'ext:' + p[0], name: p[0], depth: 1 };
  if (r.file === 'personal.jsonc') return p[0] === 'Services' ? { key: 'per:Services', name: 'personal › ' + p[1], depth: 2 } : { key: 'per:Personal', name: 'personal', depth: 0 };
  return { key: p[0] === 'rm' ? 'stack:hooks' : 'stack:' + p[0], name: 'stack › ' + p[0], depth: 1 };
}
async function pick(key, fromForm) {
  const e = entryByKey(key);
  if (!e) return;
  if (mode === 'jsonc' && e.file !== jfile && textDirty() && !(await confirmDialog('Leave ' + jfile + '?', 'Your edits are not saved.', 'They go when you open another file.', null, 'Leave', true))) return;
  sel = e.key;
  editing = null; picker = false; replaceOpen = false; secSay = null;
  const q = new URLSearchParams(location.search);
  q.set('entry', sel);
  q.delete('file');
  history.replaceState(null, '', location.pathname + '?' + q);
  if (mode === 'jsonc' && e.file !== jfile) { jfile = e.file; dropPreview(); }
  render();
  if (fromForm && $('entry-title')) $('entry-title').focus();
}

// Subbar, toast, check
function renderSub() {
  const n = allUnits().length, td = textDirty(), d = mode === 'form' ? n > 0 : td;
  fill($('dirty'), el('span', { className: 'sfa-dot ' + (d ? 'dot-dirty' : 'dot-none'), 'aria-hidden': 'true' }),
    mode === 'form' ? (n ? plural(n, 'unsaved change') : 'No unsaved changes') : (td ? 'Unsaved changes' : 'No unsaved changes'));
  $('revert').disabled = !d || busy;
  $('save').disabled = !d || busy;
  for (const [id, m] of [['v-form', 'form'], ['v-jsonc', 'jsonc']]) {
    const b = $(id), lock = (n > 0 || td) && mode !== m;
    b.setAttribute('aria-pressed', String(mode === m));
    b.disabled = lock;
    b.title = lock ? 'Save or revert first' : '';
  }
}
function renderToast() {
  fill($('toast'), toast ? el('div', { className: 'sfa-banner sfa-banner--ok sfa-banner--compact' },
    el('p', {}, toast.text, arr(toast.cmds).map((c, i) => [i ? ', ' : ' ', code(c)])),
    el('button', { type: 'button', className: 'sfa-btn sfa-btn--small', textContent: 'Dismiss', onclick: () => { toast = null; renderToast(); } })) : null);
}
async function checkLine() {
  try { chk = await sfk(['check']); checkAt = new Date(); }
  catch (e) { chk = null; fill($('check'), el('span', { className: 'meta', textContent: 'sfk check: ' + e.message })); $('check-list').hidden = true; renderNav(); return; }
  renderCheck();
  renderNav();
}
function renderCheck() {
  if (!chk) return;
  const ne = arr(chk.errors).length, nw = arr(chk.warnings).length, t = ne ? 'down' : nw ? 'warn' : 'ok';
  fill($('check'), el('button', { type: 'button', id: 'check-btn', className: 'sfa-disclosure', 'aria-expanded': String(checkOpen), 'aria-controls': 'check-list', onclick: () => { checkOpen = !checkOpen; renderCheck(); } },
    caret(), el('span', { className: 'sfa-dot sfa-dot--' + t, 'aria-hidden': 'true' }), code('sfk check'), el('span', { className: 'sfa-disclosure__summary', textContent: plural(ne, 'error') + ' · ' + plural(nw, 'warning') })));
  const row = (m, err) => {
    const e = entryByKey(entryOfMessage(m) || '');
    return el('div', { className: 'crow' }, el('span', { className: 'sfa-dot sfa-dot--' + (err ? 'down' : 'warn'), 'aria-hidden': 'true' }),
      err ? el('span', { className: 'sfa-tag sfa-tag--fail', textContent: 'error' }) : null,
      e ? el('button', { type: 'button', className: 'linkbtn', textContent: e.file + ' › ' + e.name, onclick: () => pick(e.key, true) }) : null,
      el('span', { textContent: short(m) }));
  };
  $('check-list').hidden = !checkOpen;
  fill($('check-list'), el('div', { className: 'sfa-banner sfa-banner--' + (ne ? 'fail' : nw ? 'warn' : 'ok') },
    arr(chk.errors).map((m) => row(m, true)), arr(chk.warnings).map((m) => row(m, false)), ne + nw ? null : el('p', { textContent: 'No errors or warnings.' }),
    el('p', { className: 'small' }, 'Last run ', code('sfk check'), ' at ' + clock(checkAt) + '. It checks the saved files; Save checks your edits in a copy of the stack folder first.')));
}

// Navigator
function renderNav() {
  const E = entries(), U = allUnits(), marks = checkMarks(), q = query.toLowerCase(), cu = cur();
  const match = (e) => !q || e.name.toLowerCase().includes(q) || (e.group || '').toLowerCase().includes(q) || e.file.includes(q);
  let any = false;
  const blocks = NAV_FILES.map((f) => {
    if (f === 'secrets.example.jsonc') {
      if (q && !f.includes(q)) return null;
      any = true;
      return el('div', { className: 'fgroup' }, el('button', { type: 'button', className: 'item', 'data-key': f, 'aria-current': String(mode === 'jsonc' && jfile === f), onclick: () => openJsonc(f) },
        el('span', { className: 'sfa-dot dot-none', 'aria-hidden': 'true' }), el('span', { className: 'mono', textContent: f }), el('span', { className: 'sum', textContent: 'JSONC only' })));
    }
    const all = E.filter((e) => e.file === f), shown = all.filter(match), x = F[f];
    const bad = f === 'secrets.jsonc' ? namesErr : x && (x.err || x.parseError);
    if (q && !shown.length && !(bad && f.includes(q))) return null;
    any = true;
    const open = !!q || !closed[f], id = 'files-' + f.split('.').join('-'), n = U.filter((u) => u[0] === f).length;
    const groups = [];
    for (const e of shown) { const g = e.group || ''; if (!groups.includes(g)) groups.push(g); }
    if (groups.includes('Top level')) { groups.splice(groups.indexOf('Top level'), 1); groups.unshift('Top level'); }
    const item = (e) => {
      const m = marks[e.key], dot = m === 'fail' ? 'fail' : dirtyEntry(e, U) ? 'dirty' : m === 'warn' ? 'warn' : 'none';
      return el('button', { type: 'button', className: 'item', 'data-key': e.key, 'aria-current': String(!!cu && cu.key === e.key && !(mode === 'jsonc' && jfile !== e.file)), onclick: () => pick(e.key) },
        el('span', { className: 'sfa-dot dot-' + dot, 'aria-hidden': 'true' }), el('span', { className: 'mono', textContent: e.name }),
        e.st ? el('span', { className: 'sfa-tag sfa-tag--' + (e.st === 'set' ? 'done' : e.st === 'missing' ? 'fail' : 'other'), textContent: e.st }) : el('span', { className: 'sum', textContent: e.sum }));
    };
    return el('div', { className: 'fgroup' },
      el('button', { type: 'button', className: 'sfa-disclosure', 'aria-expanded': String(open), 'aria-controls': id, onclick: () => { if (q) return; closed[f] = !closed[f]; renderNav(); } },
        caret(), el('span', { className: 'sfa-disclosure__title mono', textContent: f }), el('span', { className: 'sfa-disclosure__summary', textContent: String(all.length) }), el('span', { className: 'grow' }),
        n ? el('span', { className: 'sfa-tag sfa-tag--claude', textContent: n + ' unsaved' }) : null),
      el('div', { id, hidden: !open },
        bad ? el('button', { type: 'button', className: 'item', 'data-key': 'bad:' + f, onclick: () => openJsonc(f), title: bad },
          el('span', { className: 'sfa-dot dot-fail', 'aria-hidden': 'true' }), el('span', { className: 'mono', textContent: f === 'secrets.jsonc' || (x && x.err) ? 'could not read it' : 'not valid JSONC' }), el('span', { className: 'sum', textContent: f === 'secrets.jsonc' ? '' : 'edit in JSONC' })) : null,
        groups.map((g) => [(g && g !== 'Top level') || groups.length > 1 ? el('div', { className: 'ghead', textContent: g }) : null, shown.filter((e) => (e.group || '') === g).map(item)]),
        mode === 'form' && D(f) && (f === 'services.jsonc' || f === 'externals.jsonc') ? el('button', { type: 'button', id: 'add-' + f.split('.')[0], className: 'sfa-btn sfa-btn--small sfa-btn--ghost addnav',
          textContent: f === 'services.jsonc' ? '+ Add service' : '+ Add external', onclick: () => addEntry(f === 'services.jsonc' ? 'svc' : 'ext') }) : null));
  });
  fill($('tree'), blocks, any ? null : el('p', { className: 'nomatch', textContent: 'Nothing matches “' + query + '”.' }));
}

// Main area
function render() { note(); renderNav(); renderToast(); renderHead(); renderCheck(); if (mode === 'form') renderForm(); else renderText(); renderSub(); }
function subOf(e) {
  if (e.kind === 'svc') { const s = svcs()[e.name] || {}; return (s.group ? 'group ' + s.group : 'top level') + ' · ' + e.sum; }
  if (e.kind === 'ext') return (e.sum || 'no environment') + ' · used by ' + extUsers(e.name).length;
  if (e.kind === 'sec') return 'used by ' + secUsers(e.sec, e.n, scanRefs(docs())).length;
  return e.sum;
}
function renderHead() {
  const e = cur();
  if (mode === 'jsonc' && (!e || e.file !== jfile)) {
    fill($('head'), el('div', { className: 'card headcard' }, el('div', {}, el('span', { className: 'crumbs', textContent: 'stack folder' }), el('h2', { id: 'entry-title', tabIndex: -1, textContent: jfile }))));
    return;
  }
  if (!e) { fill($('head')); return; }
  fill($('head'), el('div', { className: 'card headcard' },
    el('div', {}, el('span', { className: 'crumbs', textContent: e.file + ' › ' + e.path }), el('h2', { id: 'entry-title', tabIndex: -1, textContent: e.name })),
    dirtyEntry(e, allUnits()) ? el('span', { className: 'sfa-tag sfa-tag--claude', textContent: 'unsaved' }) : null,
    el('span', { className: 'grow' }), el('span', { className: 'meta', textContent: subOf(e) }),
    mode === 'form' && (e.kind === 'svc' || e.kind === 'ext') ? [
      el('button', { type: 'button', className: 'sfa-btn sfa-btn--small', 'aria-label': 'Rename ' + KIND[e.kind] + ' ' + e.name, textContent: 'Rename…', onclick: () => renameEntry(e.kind, e.name) }),
      el('button', { type: 'button', className: 'sfa-btn sfa-btn--small sfa-btn--danger', 'aria-label': 'Remove ' + KIND[e.kind] + ' ' + e.name, textContent: 'Remove…',
        onclick: () => removeEntry(e.kind, e.name, undefined, e.kind === 'svc' ? ['services', e.name] : [e.name]) })] : null));
}
function renderForm() {
  const e = cur(), box = $('form');
  if (!e) { fill(box, el('p', { className: 'empty', textContent: loaded ? 'No entry to show: the stack files are empty or could not be read. Use the JSONC view.' : 'Reading…' })); return; }
  fill(box, e.kind === 'svc' ? formService(e.name) : e.kind === 'ext' ? formExternal(e.name) : e.kind === 'sec' ? formSecret(e)
    : e.key === 'stack:repos' ? formRepos() : e.key === 'stack:workspace' ? formWorkspace() : e.key === 'stack:hooks' ? formHooks()
    : e.key === 'per:Personal' ? formPersonal() : formOverrides());
  mark();
}

// Building blocks
function card(title, n, hint, ...kids) {
  return el('section', { className: 'card' }, el('header', {}, el('h3', {}, title, n === null || n === undefined ? null : el('span', { className: 'n', textContent: ' ' + n })), hint ? el('span', { className: 'lbl' }, hint) : null), kids);
}
function input(f, path, o) {
  o = o || {};
  const v = at(D(f), path), area = !!o.area;
  const text = Array.isArray(v) ? v.join(NL) : v === undefined || v === null ? '' : String(v);
  const i = el(area ? 'textarea' : 'input', { id: fid(f, path), type: area ? undefined : 'text', value: text, placeholder: o.ph || '', spellcheck: false, autocomplete: 'off',
    inputMode: o.num ? 'numeric' : undefined, rows: area ? Math.min(8, Math.max(2, text.split(NL).length + 1)) : undefined, 'aria-label': o.aria, 'aria-describedby': o.hintId });
  i.addEventListener('input', () => put(f, path, (o.conv || (area ? lines : str))(i.value)));
  return i;
}
function field(f, path, label, o) {
  o = o || {};
  const id = fid(f, path), hid = o.hint ? id + '-h' : undefined;
  return el('div', { className: 'sfa-field sfa-field--mono' + (o.full ? ' full' : ''), 'data-pre': pre(f, path) },
    el('label', { className: 'sfa-field__label', for: id, textContent: label }), input(f, path, Object.assign({}, o, { hintId: hid })),
    o.hint ? el('span', { className: 'sfa-field__hint', id: hid }, o.hint) : null);
}
function cell(f, path, aria, o) { return el('span', { className: 'sfa-field sfa-field--mono', 'data-pre': pre(f, path) }, input(f, path, Object.assign({ aria }, o || {}))); }
function ro(label, text, full) { return el('div', { className: 'sfa-field' + (full ? ' full' : '') }, el('span', { className: 'sfa-field__label', textContent: label }), el('span', { className: 'rov', textContent: text })); }
function flag(f, path, label, hint) {
  const v = at(D(f), path), s = at(F[f].saved, path);
  const i = el('input', { type: 'checkbox', id: fid(f, path), checked: v === true });
  i.addEventListener('change', () => put(f, path, i.checked ? true : s === false ? false : undefined));
  return el('label', { className: 'sfa-check', 'data-pre': pre(f, path) }, i, el('span', { className: 'sfa-check__label' }, code(label), el('span', { className: 'sfa-check__hint', textContent: hint })));
}
function choice(f, path, label, opts, none, onPick) {
  const v = at(D(f), path), id = fid(f, path);
  const s = el('select', { id }, el('option', { value: '', textContent: none }), opts.map((o) => el('option', { value: o.value, textContent: o.label || o.value })));
  if (v !== undefined && v !== null && !opts.some((o) => o.value === v)) s.append(el('option', { value: String(v), textContent: v + ' · not one of the choices' }));
  s.value = v === undefined || v === null ? '' : String(v);
  s.addEventListener('change', () => (onPick || ((x) => put(f, path, x === '' ? undefined : x)))(s.value));
  return el('div', { className: 'sfa-field', 'data-pre': pre(f, path) }, el('label', { className: 'sfa-field__label', for: id, textContent: label }), s);
}
function link(text, key, title, t) {
  return el('a', { className: 'sfa-tag sfa-tag--mono sfa-tag--' + t, href: go('/config?entry=' + encodeURIComponent(key)), title, textContent: text, onclick: (ev) => { ev.preventDefault(); pick(key, true); } });
}
function plainTag(text, title, t) { return el('span', { className: 'sfa-tag sfa-tag--mono sfa-tag--' + (t || 'other'), title, textContent: text }); }
function chip(s) {
  const t = s.tok;
  if (s.kind === 'var') return plainTag(t, 'Filled from the picked target', 'claude');
  if (s.kind === 'cs') return link(t, 'sec:ConnectionStrings:' + s.name, 'Connection string ' + s.name + ' in secrets.jsonc', 'you');
  if (s.kind === 'secret') return link(t, 'sec:Secrets:' + s.name, 'Secret ' + s.name + ' in secrets.jsonc', 'you');
  if (s.kind === 'cfg') return /^Personal:/i.test(s.name) ? link(t, 'per:Personal', 'A value in personal.jsonc', 'other') : plainTag(t, 'A config value');
  if (s.kind === 'svc' && Object.hasOwn(svcs(), s.name)) return link(t, 'svc:' + s.name, 'From service ' + s.name, 'other');
  return plainTag(t, 'Filled by sfk');
}
function chips(v) {
  if (String(v) === '') return el('span', { className: 'small', textContent: '(empty)' });
  return segs(v).map((s) => s.text !== undefined ? el('span', { className: 'mono', textContent: s.text }) : chip(s));
}

// Env rows: the {VAR: template} object at path
function rowId(f, path, k) { return JSON.stringify([f].concat(path, [k])); }
function envRows(f, path, o) {
  o = o || {};
  const obj = at(D(f), path), ks = keys(obj);
  return [ks.length ? ks.map((k) => envRow(f, path, k, obj[k], o)) : el('p', { className: 'none', textContent: o.empty || 'No variable yet.' }),
    el('div', { className: 'row addrow' }, el('button', { type: 'button', className: 'sfa-btn sfa-btn--small', textContent: '+ Add variable', onclick: () => addVar(f, path, o.seed || '') }),
      o.foot ? el('span', { className: 'small' }, o.foot) : null, o.after || null)];
}
function envRow(f, path, k, v, o) {
  const id = rowId(f, path, k), scalar = v === null || typeof v !== 'object', label = (n) => (o.tpl ? 'Template for ' : 'Value of ') + n;
  if (editing === id && scalar) {
    let now = k;
    const row = el('div', { className: 'env', 'data-pre': pre(f, path.concat([k])), 'data-key': id });
    const nm = el('input', { type: 'text', id: 'en-' + enc(id), value: k, 'aria-label': 'Variable name', spellcheck: false, autocomplete: 'off' });
    const val = el('input', { type: 'text', id: 'ev-' + enc(id), value: v === null ? '' : String(v), 'aria-label': label(k), spellcheck: false, autocomplete: 'off' });
    nm.addEventListener('change', () => {
      const n = nm.value.trim();
      if (!n || n === now || Object.hasOwn(at(D(f), path) || {}, n)) { nm.value = now; return; }
      rename(f, path, now, n);
      now = n;
      editing = rowId(f, path, n);
      row.dataset.pre = pre(f, path.concat([n]));
      val.setAttribute('aria-label', label(n));
      mark();
    });
    val.addEventListener('input', () => put(f, path.concat([now]), typed(val.value, at(F[f] && F[f].saved, path.concat([now])))));
    const done = () => {
      nm.dispatchEvent(new Event('change'));
      editing = null;
      renderForm();
      const b = $('ee-' + enc(rowId(f, path, now)));
      if (b) b.focus();
    };
    for (const i of [nm, val]) i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === 'Escape') { ev.preventDefault(); done(); } });
    fill(row, el('span', { className: 'sfa-field sfa-field--mono' }, nm), el('span', { className: 'sfa-field sfa-field--mono' }, val),
      el('button', { type: 'button', className: 'sfa-btn sfa-btn--small', textContent: 'Done', onclick: done }));
    return row;
  }
  return el('div', { className: 'env', 'data-pre': pre(f, path.concat([k])), 'data-key': id },
    el('span', { className: 'key', textContent: k }),
    el('span', { className: 'val' }, scalar ? chips(v === null ? '' : v) : el('span', { className: 'small', textContent: 'object: edit in JSONC' })),
    el('span', { className: 'acts' },
      scalar ? el('button', { type: 'button', id: 'ee-' + enc(id), className: 'sfa-btn sfa-btn--small sfa-btn--icon sfa-btn--ghost', 'aria-label': 'Edit ' + k, innerHTML: ICON.edit,
        onclick: () => { editing = id; renderForm(); const n = $('ev-' + enc(id)); if (n) n.focus(); } }) : null,
      el('button', { type: 'button', className: 'sfa-btn sfa-btn--small sfa-btn--icon sfa-btn--ghost', 'aria-label': 'Remove ' + k, innerHTML: ICON.x,
        onclick: () => { put(f, path.concat([k]), undefined); renderForm(); } })));
}
function addVar(f, path, seed) {
  const obj = at(D(f), path);
  let n = 'NewVariable', i = 1;
  while (isObj(obj) && Object.hasOwn(obj, n)) n = 'NewVariable' + (++i);
  put(f, path.concat([n]), seed);
  editing = rowId(f, path, n);
  renderForm();
  const x = $('en-' + enc(editing));
  if (x) { x.focus(); x.select(); }
}
function usedCard(list, empty, extra) {
  return el('section', { className: 'card' }, el('header', {}, el('h3', {}, 'Used by', el('span', { className: 'n', textContent: ' ' + list.length }))),
    list.length ? list.map((u) => el('button', { type: 'button', className: 'users', onclick: () => pick(u.key, true) },
      el('span', { className: 'mono', textContent: u.name }), el('span', { className: 'mono how', textContent: u.how }), el('span', { className: 'small', textContent: u.note || '' })))
      : el('p', { className: 'cbody none', textContent: empty }), extra || null);
}
function dedupe(list) { const seen = new Set(); return list.filter((u) => { const k = u.key + NL + u.how; if (seen.has(k)) return false; seen.add(k); return true; }); }

// Service
function wsHint(off) {
  if (typeof off !== 'number') return 'an offset in the workspace port window';
  return running.length ? running.map((r) => r.id + ' → ' + (r.portStart + off)).join(' · ') : 'no running workspace';
}
function formService(n) {
  const f = 'services.jsonc', P = ['services', n], s = isObj(svcs()[n]) ? svcs()[n] : {}, p = (k) => P.concat(k);
  const run = ['project', 'yarn', 'npm', 'python', 'command', 'image', 'dockerfile'].find((k) => s[k] !== undefined) || 'project';
  const groups = keys((D(f) || {}).groups);
  const gopts = groups.map((g) => ({ value: g, label: g + ' (group)' })).concat(keys(svcs()).filter((x) => x !== n && !groups.includes(x)).map((x) => ({ value: x })));
  const ports = isObj(s.ports) ? s.ports : {}, wp = isObj(s.workspacePorts) ? s.workspacePorts : {};
  const runCard = card('Run', null, 'How sfk starts it in main and in every workspace', el('div', { className: 'grid' },
    field(f, p([run]), run, { full: true }),
    run === 'yarn' || run === 'npm' ? field(f, p(['script']), 'script', { ph: 'start' }) : null,
    run === 'command' ? field(f, p(['cwd']), 'cwd', { ph: 'the stack folder' }) : null,
    run === 'project' ? field(f, p(['launchProfile']), 'launchProfile', { ph: 'the first profile' }) : null,
    choice(f, p(['group']), 'group · its dashboard parent', gopts, 'none'),
    Object.entries(ports).map(([ep, v]) => Array.isArray(v) ? ro('ports.' + ep + ' · pool', 'pool ' + v.join(', ')) : field(f, p(['ports', ep]), 'ports.' + ep + ' · main', { num: true, conv: numOr })),
    Object.entries(wp).map(([ep, v]) => field(f, p(['workspacePorts', ep]), 'workspacePorts.' + ep + ' · offset', { num: true, conv: numOr, hint: wsHint(v) })),
    field(f, p(['health']), 'health', { ph: 'no health check' }),
    field(f, p(['home']), 'home · shown under Apps', { ph: 'no home page' }),
    field(f, p(['url']), 'url · what consumers get as {url}', { ph: '{self.https.url} or {self.http.url}' }),
    field(f, p(['apiKey']), 'apiKey · what consumers get as {apiKey}', { ph: 'no API key', hint: s.apiKey ? chips(s.apiKey) : undefined }),
    field(f, p(['icon']), 'icon', { ph: 'Aspire icon name' }),
    s.args !== undefined ? ro('args · edit in JSONC', arr(s.args).join(' '), true) : null,
    s.workspaceArgs !== undefined ? ro('workspaceArgs · edit in JSONC', arr(s.workspaceArgs).join(' '), true) : null,
    flag(f, p(['autoStart']), 'autoStart', 'starts with the stack; off means you start it'),
    flag(f, p(['sharedPorts']), 'sharedPorts', 'keeps main’s ports in every workspace'),
    flag(f, p(['otel']), 'otel', 'sends traces (sfk ls shows it)')));
  const uses = usesOf(s), D0 = docs(), pov = at(D('personal.jsonc'), ['Services', n, 'uses']) || {};
  const taken = new Set(Object.entries(uses).flatMap(([k, u]) => [k, sourceOf(k, u)]));
  const addDep = (x, svc) => {
    const X = exts()[x] || {}, envs = keys(X).filter((e) => e !== envKey(X));
    put(f, p(['uses', x]), svc ? { default: 'local', env: {} } : envKey(X) ? { default: envs[0] } : { default: envs[0], env: {} });
    picker = false;
    renderForm();
  };
  const pickList = (id, label, list, svc) => [el('p', { className: 'sfa-menu__group', id, textContent: label }),
    el('div', { className: 'sfa-menu__picks', role: 'group', 'aria-labelledby': id }, list.length ? list.map((x) => el('button', { type: 'button', className: 'sfa-btn sfa-btn--small', onclick: () => addDep(x, svc) }, el('span', { className: 'mono', textContent: x })))
      : el('span', { className: 'small', textContent: 'none left' }))];
  const usesCard = el('section', { className: 'card' + (picker ? ' open' : '') },
    el('header', {}, el('h3', {}, 'Uses', el('span', { className: 'n', textContent: ' ' + keys(uses).length })),
      el('span', { className: 'lbl', textContent: 'The default target of each dependency. A running workspace switches targets under Workspaces › Services.' }), el('span', { className: 'grow' }),
      el('div', { className: 'sfa-menu-anchor' },
        el('button', { type: 'button', id: 'add-dep-btn', className: 'sfa-btn sfa-btn--small', 'aria-haspopup': 'dialog', 'aria-expanded': String(picker), 'aria-controls': 'add-dep', textContent: '+ Add dependency', onclick: () => { picker = !picker; renderForm(); } }),
        picker ? el('div', { className: 'sfa-menu sfa-menu--picker sfa-menu--end', id: 'add-dep', role: 'dialog', 'aria-label': 'Add dependency' },
          pickList('add-dep-svcs', 'Services of the stack', keys(svcs()).filter((x) => x !== n && !taken.has(x)), true),
          pickList('add-dep-exts', 'Externals', keys(exts()).filter((x) => !taken.has(x)), false),
          el('p', { className: 'sfa-menu__note', textContent: 'A service starts on local, an external on its first environment. Add its variables after.' })) : null)),
    keys(uses).length ? Object.entries(uses).map(([k, u]) => depRow(n, k, isObj(u) ? u : {}, D0, pov)) : el('p', { className: 'cbody none', textContent: 'It doesn’t use another service or external.' }));
  const users = [];
  for (const [t, x] of Object.entries(svcs())) if (t !== n) for (const [k, u] of Object.entries(usesOf(x)))
    if (sourceOf(k, u) === n) users.push({ key: 'svc:' + t, name: t, how: 'uses ' + k, note: isObj(u) && u.default === 'local' ? 'default local' : 'can switch to local' });
  for (const r of scanRefs(D0)) { const t = tokOf(r.token); if (t.kind === 'svc' && t.name === n) { const o = ownerOf(r); if (o.key !== 'svc:' + n) users.push({ key: o.key, name: o.name, how: '{' + r.token + '}', note: r.path.slice(o.depth).join('.') }); } }
  const kids = keys(svcs()).filter((x) => isObj(svcs()[x]) && svcs()[x].group === n);
  return [runCard, usesCard,
    card('Env', null, 'Set in main and in every workspace. A chip links to the entry it reads.', el('div', { className: 'cbody' }, envRows(f, p(['env']), { tpl: true, foot: 'Templates: {cs:<name>} {secret:<name>} {<service>.http.url} {self.apiKey} {cfg:Personal:<name>}' }))),
    card('Workspace overrides', null, 'workspaceEnv goes on top of Env, only inside a workspace; main keeps the values above.', el('div', { className: 'cbody' }, envRows(f, p(['workspaceEnv']), { tpl: true }))),
    usedCard(dedupe(users), 'No other service uses it.', kids.length ? el('p', { className: 'cfoot' }, 'Under it in the dashboard (their group): ', kids.map((x, i) => [i ? ' ' : '', link(x, 'svc:' + x, 'Service ' + x, 'other')])) : null)];
}
function depRow(n, k, u, D0, pov) {
  const f = 'services.jsonc', P = ['services', n, 'uses', k], src = sourceOf(k, u), X = exts()[src], isSvc = Object.hasOwn(svcs(), src);
  const ts = targetsOf(D0, n, k, u), id = fid(f, P.concat(['default']));
  const s = el('select', { id }, u.default === undefined ? el('option', { value: '', textContent: 'none' }) : null, ts.map((t) => el('option', { value: t.name, textContent: t.name + ' · ' + t.desc })));
  if (u.default !== undefined && !ts.some((t) => t.name === u.default)) s.append(el('option', { value: String(u.default), textContent: u.default + ' · not a target' }));
  s.value = u.default === undefined ? '' : String(u.default);
  s.addEventListener('change', () => put(f, P.concat(['default']), s.value || undefined));
  const over = isObj(pov[k]) ? pov[k].default : undefined, eb = isObj(u.envByTarget) ? u.envByTarget : null, ek = n + '/' + k, bid = 'ebt-' + enc(ek);
  const ebBtn = eb ? el('button', { type: 'button', className: 'sfa-disclosure', 'aria-expanded': String(!!ebt[ek]), 'aria-controls': bid,
    onclick: (ev) => { ebt[ek] = !ebt[ek]; ev.currentTarget.setAttribute('aria-expanded', String(ebt[ek])); $(bid).hidden = !ebt[ek]; } },
    caret(), el('span', { className: 'sfa-disclosure__title mono', textContent: 'envByTarget' }), el('span', { className: 'sfa-disclosure__summary', textContent: keys(eb).join(', ') })) : null;
  const xenv = isObj(X) ? envKey(X) : undefined;
  let env;
  if (!isSvc && !isObj(X)) env = [el('p', { className: 'small', textContent: 'A switch of its own: its targets come from envByTarget.' }), ebBtn ? el('div', { className: 'row addrow' }, ebBtn) : null];
  else if (xenv && !isObj(u.env)) env = [el('p', { className: 'small' }, 'No env here: it takes the env of ', link('externals.jsonc › ' + src, 'ext:' + src, 'External ' + src, 'other'), ' (' + keys(X[xenv]).join(', ') + ').'),
    el('div', { className: 'row addrow' }, el('button', { type: 'button', className: 'sfa-btn sfa-btn--small', textContent: '+ Add variable', onclick: () => addVar(f, P.concat(['env']), '{url}') }), ebBtn)];
  else env = envRows(f, P.concat(['env']), { tpl: true, seed: '{url}', empty: xenv ? 'Empty: it takes the env of externals.jsonc › ' + src + '.' : 'Sets no variable yet: sfk check wants at least one.', after: ebBtn });
  return el('div', { className: 'dep', 'data-pre': pre(f, P) },
    el('div', { className: 'row' }, el('span', { className: 'mono depname', textContent: k }),
      el('span', { className: 'lbl' }, 'from ', isSvc ? link(src, 'svc:' + src, 'Service ' + src, 'other') : isObj(X) ? link(src, 'ext:' + src, 'External ' + src, 'other') : el('span', { className: 'mono', textContent: 'its own switch' })),
      el('span', { className: 'grow' }), el('label', { className: 'lbl', for: id, textContent: 'default' }), el('span', { className: 'sfa-field sfa-field--mono' }, s),
      el('button', { type: 'button', className: 'sfa-btn sfa-btn--small sfa-btn--icon sfa-btn--ghost', 'aria-label': 'Remove dependency ' + k, innerHTML: ICON.trash, onclick: () => { put(f, P, undefined); renderForm(); } })),
    over ? el('p', { className: 'small' }, 'Your default in personal.jsonc: ', code(over), '.') : null,
    env,
    eb ? el('div', { id: bid, className: 'ebt', hidden: !ebt[ek] },
      Object.entries(eb).map(([t, vars]) => keys(vars).length ? Object.entries(vars).map(([vk, vv]) => el('div', { className: 'r' }, el('span', { className: 'sfa-tag sfa-tag--' + tone(t), textContent: t }), el('span', { className: 'mono key', textContent: vk }), el('span', { className: 'mono', textContent: typeof vv === 'string' ? vv : JSON.stringify(vv) })))
        : el('div', { className: 'r' }, el('span', { className: 'sfa-tag sfa-tag--' + tone(t), textContent: t }), el('span', { className: 'small', textContent: 'sets nothing more' }))),
      el('span', { className: 'small', textContent: 'Added on top of env only when this target is picked. Edit it in JSONC.' })) : null);
}

// External
function extUsers(x) {
  const X = exts()[x] || {}, envs = keys(X).filter((e) => e !== envKey(X)), out = [], via = new Set();
  for (const [S, s] of Object.entries(svcs())) for (const [k, u] of Object.entries(usesOf(s))) {
    if (sourceOf(k, u) !== x) continue;
    via.add(k);
    const d = isObj(u) ? u.default : undefined, on = envs.find((e) => e.toLowerCase() === String(d).toLowerCase());
    out.push(on ? { key: 'svc:' + S, name: S, how: 'uses ' + k + ' → ' + on, note: 'default target' } : { key: 'svc:' + S, name: S, how: 'uses ' + k + ' → ' + (d || 'none'), note: 'can switch to ' + envs.join(', ') });
  }
  for (const h of arr((D('stack.jsonc') || {}).hooks)) {
    const w = String((isObj(h) && h.when) || ''), i = w.indexOf('=');
    if (i > 0 && via.has(w.slice(0, i)) && envs.some((e) => e.toLowerCase() === w.slice(i + 1).toLowerCase())) out.push({ key: 'stack:hooks', name: 'stack › hooks', how: w, note: 'a hook' });
  }
  return out;
}
function formExternal(x) {
  const f = 'externals.jsonc', X = isObj(exts()[x]) ? exts()[x] : {}, eb = envKey(X);
  const envCards = keys(X).filter((e) => e !== eb).map((e) => {
    const v = isObj(X[e]) ? X[e] : {}, h = hostOf(v.url), cn = extCheckName(x, e, v);
    return el('section', { className: 'card' },
      el('header', {}, el('h3', { textContent: e }), el('span', { className: 'lbl', textContent: (h ? 'host ' + h : 'no url') + (cn ? ' · sfk ext ' + cn : '') }), el('span', { className: 'grow' }),
        el('button', { type: 'button', id: 'env-rn-' + enc(e), className: 'sfa-btn sfa-btn--small sfa-btn--icon sfa-btn--ghost', 'aria-label': 'Rename environment ' + e, innerHTML: ICON.edit, onclick: () => renameEntry('env', e, x) }),
        el('button', { type: 'button', className: 'sfa-btn sfa-btn--small sfa-btn--icon sfa-btn--ghost', 'aria-label': 'Remove environment ' + e, innerHTML: ICON.trash, onclick: () => removeEntry('env', e, x, [x, e]) })),
      el('div', { className: 'cbody' }, isObj(X[e]) ? envRows(f, [x, e], { empty: 'No variable: sfk check wants at least one.', foot: 'Consumers read each variable as {name}; apiKey is {secret:<name>}; health is the path sfk doctor checks.' }) : el('p', { className: 'none', textContent: 'Not an object: edit it in JSONC.' })));
  });
  return [envCards.length ? envCards : el('p', { className: 'empty', textContent: 'No environment yet.' }),
    el('div', { className: 'row' }, el('button', { type: 'button', id: 'add-env', className: 'sfa-btn sfa-btn--small', textContent: '+ Add environment', onclick: () => addEntry('env', x) })),
    eb ? card('env', null, 'The env a consumer gets when its uses entry has none. Single words such as {url} come from the picked environment.', el('div', { className: 'cbody' }, envRows(f, [x, eb], { tpl: true }))) : null,
    usedCard(extUsers(x), 'No service uses it.'),
    checkCard(x)];
}
// sfk doctor --ext for each saved environment it can check, at once; a row per environment.
function checkList(x) {
  const X = (F['externals.jsonc'].saved || {})[x];
  return isObj(X) ? keys(X).filter((e) => e.toLowerCase() !== 'env').map((e) => ({ e, n: extCheckName(x, e, X[e]) })).filter((r) => r.n) : [];
}
function chkRow(r) {
  const ok = r.status === 'ok';
  return el('div', { className: 'crow' }, el('span', { className: 'sfa-dot sfa-dot--' + (ok ? 'ok' : r.status === 'warn' ? 'warn' : 'down'), 'aria-hidden': 'true' }),
    el('span', { className: 'sfa-tag sfa-tag--' + (ok ? 'done' : r.status === 'warn' ? 'other' : 'fail'), textContent: r.status }),
    el('span', { className: 'mono', textContent: r.n }), el('span', { className: 'small', textContent: short(r.detail) }));
}
function checkCard(x) {
  const list = checkList(x), c = extChk[x];
  return el('section', { className: 'card' },
    el('header', {}, el('h3', { textContent: 'Check' }), el('span', { className: 'lbl', textContent: 'Asks each environment now, as sfk doctor does. It reads the saved file.' })),
    el('div', { className: 'cbody' },
      el('div', { className: 'row' }, el('button', { type: 'button', id: 'ext-check', className: 'sfa-btn', textContent: c && c.busy ? 'Checking…' : 'Check', disabled: !list.length || !!(c && c.busy), onclick: () => runExtCheck(x) }),
        list.length ? list.map((r) => cli('sfk doctor --ext ' + r.n)) : el('span', { className: 'small', textContent: 'No saved environment with an http url or a connection string: nothing to check.' })),
      el('div', { id: 'ext-chk', className: 'chkrows', role: 'status' }, c && c.rows ? [c.rows.map(chkRow), el('p', { className: 'small', textContent: 'Checked at ' + clock(c.at) + '.' })] : null)),
    el('p', { className: 'cfoot' }, 'Its health and keys are also on ', el('a', { href: go('/systems'), textContent: 'Systems' }), '.'));
}
async function runExtCheck(x) {
  const list = checkList(x), b = $('ext-check');
  extChk[x] = { busy: true };
  if (b) { b.disabled = true; b.textContent = 'Checking…'; }
  if ($('ext-chk')) fill($('ext-chk'), el('p', { className: 'small', textContent: 'Checking ' + plural(list.length, 'environment') + '…' }));
  const rows = await Promise.all(list.map(async (r) => {
    try {
      const c = arr((await sfk(['doctor', '--ext', r.n].concat(stackName ? ['--stack', stackName] : []))).checks)[0];
      return Object.assign({}, r, c ? { status: String(c.status), detail: String(c.detail || '') } : { status: 'fail', detail: 'sfk doctor gave no row.' });
    } catch (e) { return Object.assign({}, r, { status: 'fail', detail: e.message }); }
  }));
  extChk[x] = { rows, at: new Date() };
  const e = cur();
  if (mode !== 'form' || !e || e.key !== 'ext:' + x) return;
  const box = $('ext-chk'), btn = $('ext-check');
  if (box) fill(box, rows.map(chkRow), el('p', { className: 'small', textContent: 'Checked at ' + clock(extChk[x].at) + '.' }));
  if (btn) { btn.disabled = false; btn.textContent = 'Check'; }
}

// Secret
function secUsers(sec, n, R) {
  const kind = sec === 'Secrets' ? 'secret' : 'cs', low = n.toLowerCase(), out = [], vias = [];
  for (const r of R) {
    const t = tokOf(r.token);
    if (t.kind !== kind || t.name.toLowerCase() !== low) continue;
    const o = ownerOf(r);
    out.push({ key: o.key, name: o.name, how: r.path.slice(o.depth).join('.'), note: r.file });
    if (r.file === 'externals.jsonc' && r.path.length >= 3) vias.push({ x: r.path[0], env: r.path[1], v: r.path[2] });
  }
  for (const w of vias) for (const [S, s] of Object.entries(svcs())) for (const [k, u] of Object.entries(usesOf(s))) {
    if (sourceOf(k, u) !== w.x) continue;
    const X = exts()[w.x] || {}, env = isObj(u) && isObj(u.env) && keys(u.env).length ? u.env : envKey(X) ? X[envKey(X)] : {};
    if (Object.values(isObj(env) ? env : {}).some((v) => typeof v === 'string' && v.includes('{' + w.v + '}'))) out.push({ key: 'svc:' + S, name: S, how: 'uses ' + k + ' → ' + w.x + ' ' + w.env, note: 'via externals.jsonc' });
  }
  return dedupe(out);
}
function formSecret(e) {
  const sec = e.sec, n = e.n, cs = sec === 'ConnectionStrings', ref = sec + ':' + n, csFlag = cs ? ' --cs' : '';
  const R = scanRefs(docs()), st = secStatus(n, sec, names, R), users = secUsers(sec, n, R), ok = /^[A-Za-z0-9_.-]{1,128}$/.test(n);
  const say = el('p', { id: 'sec-say', className: 'small', role: 'status' });
  const copy = el('button', { type: 'button', className: 'sfa-btn', textContent: 'Copy', disabled: st === 'missing' });
  copy.addEventListener('click', () => action(['ext', cs ? n : 'Secrets:' + n, '--copy'], { button: copy, out: say, ok: 'Copied ' + ref + ' to the clipboard. The value did not pass through this page.' }));
  const pw = el('input', { type: 'password', id: 'pw', autocomplete: 'new-password' });
  const save = el('button', { type: 'submit', className: 'sfa-btn sfa-btn--primary', textContent: 'Save', disabled: true });
  pw.addEventListener('input', () => { save.disabled = !pw.value; });
  const form = el('form', { className: 'pw', id: 'pw-panel' },
    el('div', { className: 'sfa-field sfa-field--mono' }, el('label', { className: 'sfa-field__label', for: 'pw' }, 'New value for ', el('span', { className: 'mono', textContent: n })), pw),
    el('div', { className: 'row' }, save, el('button', { type: 'button', className: 'sfa-btn', textContent: 'Cancel', onclick: () => { replaceOpen = false; renderForm(); if ($('set-btn')) $('set-btn').focus(); } }),
      el('span', { className: 'small' }, 'Write-only: ', code('sfk config secret ' + n + csFlag), ' reads it over stdin into secrets.jsonc. It is not shown back and not kept by this page.')));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!pw.value) return;
    save.disabled = true;
    try {
      await sfkIn(['config', 'secret', n].concat(cs ? ['--cs'] : []), pw.value);
      pw.value = '';
      replaceOpen = false;
      secSay = { text: (st === 'missing' ? 'Set ' : 'Replaced ') + ref + '. Services that read it get it on their next restart.' };
      await loadNames();
      render();
      checkLine();
    } catch (x) { tell(say, x.message, true); save.disabled = false; }
  });
  return [el('section', { className: 'card' }, el('div', { className: 'cbody' },
      el('div', { className: 'row' }, el('span', { className: 'sfa-tag sfa-tag--' + (st === 'set' ? 'done' : st === 'missing' ? 'fail' : 'other'), textContent: st }),
        el('span', { className: 'meta', textContent: st === 'missing' ? 'referenced, but not in secrets.jsonc' : st === 'unused' ? 'in secrets.jsonc, nothing references it' : 'in secrets.jsonc' })),
      el('div', { className: 'sfa-banner sfa-banner--note sfa-banner--compact' }, el('span', { innerHTML: ICON.lock, style: 'display: contents' }), el('p', { textContent: 'The value is never sent to this page.' })),
      ok ? null : el('div', { className: 'sfa-banner sfa-banner--warn' }, el('p', { textContent: 'This name has a character other than letters, digits and _ . - so sfk config secret can’t set it. Rename the reference.' })),
      el('div', { className: 'secacts' },
        el('div', {}, copy, cli('sfk ext ' + (cs ? n : 'Secrets:' + n) + ' --copy')),
        el('div', {}, el('button', { type: 'button', id: 'set-btn', className: 'sfa-btn', disabled: !ok, 'aria-expanded': String(replaceOpen), 'aria-controls': 'pw-panel', textContent: st === 'missing' ? 'Set…' : 'Replace…',
          onclick: () => { replaceOpen = !replaceOpen; secSay = null; renderForm(); if (replaceOpen && $('pw')) $('pw').focus(); } }), cli('sfk config secret ' + n + csFlag)),
        el('div', {}, el('button', { type: 'button', className: 'sfa-btn sfa-btn--danger', textContent: 'Remove', disabled: !ok || st === 'missing' || users.length > 0, onclick: () => removeSecret(sec, n, say) }),
          cli('sfk config secret ' + n + csFlag + ' --remove'),
          el('span', { className: 'small', textContent: st === 'missing' ? 'Not in the file.' : users.length ? 'Used by ' + users.length + ': remove those references first.' : 'Nothing uses it.' }))),
      replaceOpen && ok ? form : null,
      secSay ? el('div', { className: 'sfa-banner sfa-banner--ok sfa-banner--compact' }, el('p', { textContent: secSay.text })) : null,
      say)),
    usedCard(users, 'No service or external references it. Safe to remove.'),
    el('p', { className: 'small' }, 'secrets.jsonc is read-denied inside workspaces, so a Claude session there can’t open it. This page gets only the names; Copy runs ', code('sfk ext ' + (cs ? '<name>' : 'Secrets:<name>') + ' --copy'), ' and the value goes to the clipboard.')];
}
async function sfkIn(argv, stdin) {
  const r = await api('/api/sfk', { argv, stdin, stack: STACK || undefined });
  const e = lastOf(r);
  if (e.type === 'error') throw Object.assign(new Error(e.message), { code: e.code });
  return e.data;
}
async function removeSecret(sec, n, say) {
  const cs = sec === 'ConnectionStrings', ref = sec + ':' + n;
  if (!(await confirmDialog('Remove ' + ref + '?', 'secrets.jsonc', 'The value goes from secrets.jsonc; a copy stays in the hub’s backups.', 'sfk config secret ' + n + (cs ? ' --cs' : '') + ' --remove', 'Remove', true))) return;
  try {
    await sfkIn(['config', 'secret', n].concat(cs ? ['--cs'] : [], ['--remove']), '');
    await loadNames();
    toast = { text: 'Removed ' + ref + ' from secrets.jsonc. Nothing to save.' };
    if (!entryByKey(sel)) sel = null;
    render();
    checkLine();
  } catch (x) { tell(say, x.message, true); }
}

// Stack
function formRepos() {
  const f = 'stack.jsonc', rs = arr(D(f).repos);
  return card('Repos', rs.length, 'A workspace gets a worktree of each, detached at origin/<base>. Copy files come from main; setup runs once on sfk new.',
    rs.length ? el('div', { className: 'wrapx' }, el('table', { className: 'list repos' },
      el('thead', {}, el('tr', {}, el('th', { textContent: 'Folder' }), el('th', { textContent: 'Base branch' }), el('th', { textContent: 'Copy files' }), el('th', { textContent: 'Setup' }), el('th', {}, el('span', { className: 'vh', textContent: 'Actions' })))),
      el('tbody', {}, rs.map((r, i) => {
        const folder = isObj(r) && typeof r.folder === 'string' && r.folder ? r.folder : null, name = folder || '#' + i;
        return el('tr', {}, el('td', { 'data-pre': pre(f, ['repos', i]), textContent: name }),
          el('td', {}, cell(f, ['repos', i, 'base'], 'Base branch of ' + name)),
          el('td', {}, cell(f, ['repos', i, 'copy'], 'Copy files of ' + name + ', one per line', { area: true, ph: 'nothing to copy' })),
          el('td', {}, cell(f, ['repos', i, 'setup'], 'Setup of ' + name + ', one command per line', { area: true, ph: 'no setup' })),
          el('td', {}, el('span', { className: 'acts' },
            folder ? el('button', { type: 'button', id: 'repo-rn-' + i, className: 'sfa-btn sfa-btn--small sfa-btn--icon sfa-btn--ghost', 'aria-label': 'Rename repo ' + name, innerHTML: ICON.edit, onclick: () => renameEntry('repo', folder) }) : null,
            el('button', { type: 'button', className: 'sfa-btn sfa-btn--small sfa-btn--icon sfa-btn--ghost', 'aria-label': 'Remove repo ' + name, innerHTML: ICON.trash, onclick: () => removeEntry('repo', name, undefined, ['repos', i]) }))));
      })))) : el('p', { className: 'cbody none', textContent: 'No repo yet.' }),
    el('div', { className: 'cfoot row' }, el('button', { type: 'button', id: 'add-repo', className: 'sfa-btn sfa-btn--small', textContent: '+ Add repo', onclick: () => addEntry('repo') }),
      el('span', { textContent: 'Copy files and setup commands: one per line. A new base branch applies to workspaces made after the save.' })));
}
function formWorkspace() {
  const f = 'stack.jsonc';
  return card('Workspace', null, 'How sfk new names a workspace.', el('div', { className: 'grid' },
      field(f, ['workspace', 'idPattern'], 'idPattern · a regex sfk new checks', { ph: '^[a-z0-9][a-z0-9-]*$' }),
      field(f, ['workspace', 'idMax'], 'idMax · longest id', { num: true, conv: numOr, ph: '24' })),
    el('p', { className: 'cfoot' }, 'The port pool and the open commands are per machine, in ', el('a', { href: go('/settings'), textContent: 'Settings' }), '.'));
}
function whenHint(w) {
  const s = String(w || ''), i = s.indexOf('=');
  if (i < 1) return 'usesKey=target';
  const k = s.slice(0, i), m = keys(svcs()).filter((x) => Object.hasOwn(usesOf(svcs()[x]), k));
  return m.length ? 'matches ' + m.join(', ') + ' on ' + s.slice(i + 1) : 'no service has a uses entry ' + k;
}
function formHooks() {
  const f = 'stack.jsonc', hs = arr(D(f).hooks);
  return [card('Hooks', hs.length, 'Commands sfk runs for a workspace when a service with that uses entry is on that target.',
      hs.length ? hs.map((h, i) => el('div', { className: 'dep', 'data-pre': pre(f, ['hooks', i]) },
        el('div', { className: 'row' }, el('span', { className: 'lbl', textContent: 'Hook ' + (i + 1) }), el('span', { className: 'grow' }),
          el('button', { type: 'button', className: 'sfa-btn sfa-btn--small sfa-btn--icon sfa-btn--ghost', 'aria-label': 'Remove hook ' + (i + 1), innerHTML: ICON.trash,
            onclick: () => { put(f, ['hooks', i], undefined); renderForm(); focusId('add-hook'); } })),
        el('div', { className: 'grid0' },
          field(f, ['hooks', i, 'when'], 'when', { hint: whenHint(isObj(h) && h.when) }),
          field(f, ['hooks', i, 'up'], 'up · before a matching service starts', { full: true }),
          field(f, ['hooks', i, 'rm'], 'rm · on sfk rm', { full: true, ph: 'nothing' }))))
        : el('p', { className: 'cbody none', textContent: 'No hook yet.' }),
      el('div', { className: 'cfoot row' }, el('button', { type: 'button', id: 'add-hook', className: 'sfa-btn sfa-btn--small', textContent: '+ Add hook',
        onclick: () => { const i = hs.length; put(f, ['hooks', i], { when: '', up: '' }); renderForm(); focusId(fid(f, ['hooks', i, 'when'])); } }),
        el('span', { textContent: 'Tokens: {cfg:<path>} {workspace} {-workspace} {-ws}. A failed up hook is a warning; the service starts anyway.' }))),
    card('Removing a workspace', null, 'What sfk rm does with files in the workspace. Globs * and ? work; one per line.', el('div', { className: 'grid' },
      field(f, ['rm', 'disposable'], 'rm.disposable · deleted without asking', { area: true, ph: 'nothing' }),
      field(f, ['rm', 'archive'], 'rm.archive · kept before sfk rm', { area: true, ph: 'nothing' })))];
}

// Personal
function formPersonal() {
  const f = 'personal.jsonc';
  const users = scanRefs(docs()).filter((r) => { const t = tokOf(r.token); return t.kind === 'cfg' && /^Personal:/i.test(t.name); })
    .map((r) => { const o = ownerOf(r); return { key: o.key, name: o.name, how: '{' + r.token + '}', note: r.path.slice(o.depth).join('.') }; });
  return [card('Personal', null, 'Yours only: personal.jsonc is not shared with the team. Templates and hooks read a value as {cfg:Personal:<name>}.', el('div', { className: 'cbody' }, envRows(f, ['Personal'], {}))),
    usedCard(dedupe(users), 'Nothing reads these values.'),
    el('p', { className: 'small', textContent: 'No Secrets or ConnectionStrings here: they belong in secrets.jsonc.' })];
}
function formOverrides() {
  const f = 'personal.jsonc', S = at(D(f), ['Services']), D0 = docs(), have = keys(S);
  const cards = have.map((n) => {
    const s = svcs()[n];
    const sels = Object.entries(usesOf(s)).map(([k, u]) => {
      const ts = targetsOf(D0, n, k, isObj(u) ? u : {});
      if (ts.length < 2) return null;
      return choice(f, ['Services', n, 'uses', k, 'default'], 'uses.' + k + ' · services.jsonc says ' + ((isObj(u) && u.default) || 'none'), ts.map((t) => ({ value: t.name, label: t.name + ' · ' + t.desc })), 'as in services.jsonc',
        (v) => put(f, ['Services', n, 'uses', k], v === '' ? undefined : { default: v }));
    }).filter(Boolean);
    return el('section', { className: 'card' }, el('header', {}, el('h3', {}, link(n, 'svc:' + n, 'Service ' + n, 'other')),
        el('span', { className: 'lbl', textContent: s ? 'On top of services.jsonc › ' + n : 'Not in services.jsonc: sfk check flags it.' }), el('span', { className: 'grow' }),
        el('button', { type: 'button', className: 'sfa-btn sfa-btn--small', textContent: 'Remove override', onclick: () => { put(f, ['Services', n], undefined); renderForm(); } })),
      el('div', { className: 'cbody' }, envRows(f, ['Services', n, 'env'], { tpl: true }), sels.length ? el('div', { className: 'grid0' }, sels) : null));
  });
  const left = keys(svcs()).filter((x) => !have.includes(x));
  const add = el('select', { id: 'ovr-add' }, el('option', { value: '', textContent: 'Pick a service' }), left.map((x) => el('option', { value: x, textContent: x })));
  add.addEventListener('change', () => { if (add.value) { put(f, ['Services', add.value], { env: {} }); renderForm(); } });
  return [cards.length ? cards : el('p', { className: 'empty', textContent: 'No override yet.' }),
    left.length ? el('div', { className: 'row' }, el('label', { className: 'lbl', for: 'ovr-add', textContent: 'Override another service' }), el('span', { className: 'sfa-field' }, add)) : null,
    el('p', { className: 'small', textContent: 'Your env and default targets on top of services.jsonc. No Secrets or ConnectionStrings here: they belong in secrets.jsonc.' })];
}

// Save: a dry run of each changed file, then the writes in that order
function dropPreview() { preview = null; textPreview = null; $('preview').hidden = true; fill($('preview')); }
function lastOf(r) { return r.lines.filter((l) => l.type === 'result' || l.type === 'error').pop() || { type: 'error', message: 'no result (exit ' + r.exit + ')' }; }
function resultOf(r) {
  const e = lastOf(r);
  return e.type === 'error' ? e : Object.assign({}, e, { data: Object.assign({ errors: [], warnings: [], diff: '' }, e.data) });
}
function diffLines(d) {
  return el('pre', { className: 'diff' }, String(d || '').split(NL).map((l) =>
    el('span', { className: l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : l.startsWith('@@') ? 'hunk' : '', textContent: l + NL })));
}
function banners(d) {
  return [d.errors.length ? el('div', { className: 'sfa-banner sfa-banner--fail' }, el('strong', { textContent: plural(d.errors.length, 'error') + ': nothing is written until ' + (d.errors.length === 1 ? 'it is' : 'they are') + ' fixed.' }), d.errors.map((x) => el('p', { textContent: short(x) }))) : null,
    d.warnings.length ? el('div', { className: 'sfa-banner sfa-banner--warn' }, el('strong', { textContent: plural(d.warnings.length, 'warning') + ': ' + (d.warnings.length === 1 ? 'it doesn’t' : 'they don’t') + ' stop the write.' }), d.warnings.map((x) => el('p', { textContent: short(x) }))) : null];
}
function effects() {
  return el('div', { className: 'cbody sfa-effects' },
    running.length ? [el('p', { className: 'sfa-effects__hint', textContent: 'Running workspaces keep their snapshot until sfk up <id> takes a new one:' }),
      el('ol', { className: 'sfa-effects__list' }, running.map((r) => el('li', { className: 'sfa-effects__row' }, el('span', { className: 'sfa-effects__kind sfa-effects__kind--sfk', textContent: 'sfk' }),
        el('span', { className: 'sfa-effects__body' }, el('span', { className: 'sfa-effects__text' }, el('a', { className: 'mono', href: go('/ws/' + encodeURIComponent(r.id)), textContent: r.id })), el('span', { className: 'sfa-effects__cmd', textContent: 'sfk up ' + r.id })))))]
      : el('p', { className: 'sfa-effects__nothing', textContent: 'No running workspace is affected.' }),
    el('p', { className: 'sfa-effects__foot' }, 'main picks it up on its next ', code('sfk up'), '.'));
}
function setBusy(b, label) { busy = b; $('save').textContent = label || 'Save…'; renderSub(); }
async function editCall(f, ops, hash, dry) {
  try { return resultOf(await api('/api/sfk', { argv: ['config', 'edit', f, '--expect', hash].concat(dry ? ['--dry-run'] : []), stdin: JSON.stringify(ops), stack: STACK || undefined })); }
  catch (e) { return { type: 'error', message: e.message, code: e.code }; }
}
async function save() {
  if (mode === 'jsonc') return review();
  const todo = TEXT_FILES.filter((f) => D(f) && diffOps(F[f].saved, F[f].doc).length);
  if (!todo.length) return;
  const snap = JSON.stringify(todo.map((f) => D(f)));
  setBusy(true, 'Checking…');
  const out = [];
  for (const f of todo) { const ops = diffOps(F[f].saved, F[f].doc); out.push({ f, ops, hash: F[f].hash, end: await editCall(f, ops, F[f].hash, true) }); }
  setBusy(false);
  if (mode !== 'form' || JSON.stringify(todo.map((f) => D(f))) !== snap) return;
  preview = out;
  renderPreview();
}
function renderPreview() {
  const box = $('preview');
  if (!preview) return;
  box.hidden = false;
  const bad = preview.some((p) => p.end.type === 'error' || p.end.data.errors.length);
  const write = el('button', { type: 'button', className: 'sfa-btn sfa-btn--primary', textContent: 'Write ' + (preview.length === 1 ? preview[0].f : preview.length + ' files'), disabled: bad, onclick: () => writeAll(write) });
  fill(box, el('header', {}, el('h3', { textContent: 'Change preview' }), el('span', { className: 'lbl', textContent: 'Edited in place: comments and formatting stay. Each file is checked in a copy of the stack folder.' })),
    preview.map((p) => el('div', { className: 'cbody' },
      el('div', { className: 'row' }, el('strong', { className: 'mono', textContent: p.f }), el('span', { className: 'grow' }), cli('sfk config edit ' + p.f + ' --expect ' + p.hash + ' --dry-run')),
      p.end.type === 'error' ? el('div', { className: 'sfa-banner sfa-banner--fail' }, el('p', { textContent: p.end.code === 'changed' ? p.f + ' changed on disk since this page read it. Revert reads it again; your edits here go.' : p.end.message }))
        : [p.end.data.diff.trim() ? diffLines(p.end.data.diff) : el('p', { className: 'sfa-effects__nothing', textContent: 'The text stays the same.' }), banners(p.end.data)])),
    effects(),
    el('div', { className: 'cfoot row' }, el('span', { className: 'grow' }), el('button', { type: 'button', className: 'sfa-btn', textContent: 'Keep editing', onclick: () => { dropPreview(); renderSub(); } }), write));
  box.scrollIntoView({ block: 'nearest' });
}
async function writeAll(btn) {
  btn.disabled = true;
  setBusy(true, 'Writing…');
  const done = [];
  let fail = null;
  for (const p of preview) {
    const end = await editCall(p.f, p.ops, p.hash, false);
    if (end.type === 'error' || !end.data.written) { fail = Object.assign({}, p, { end }); break; }
    done.push(p.f);
  }
  await Promise.all(done.map(loadFile));
  setBusy(false);
  dropPreview();
  render();
  if (fail) { preview = [fail]; renderPreview(); }
  if (done.length) savedToast(done, fail && fail.f);
}
async function savedToast(files, failed) {
  const head = 'Saved ' + files.join(', ') + (failed ? '; ' + failed + ' was not written' : '');
  const t = { text: head + '. sfk check is running…' };
  toast = t;
  renderToast();
  await Promise.all([checkLine(), loadLs()]);
  if (toast !== t) return;
  t.text = head + (chk ? ' · sfk check: ' + plural(arr(chk.errors).length, 'error') + ', ' + plural(arr(chk.warnings).length, 'warning') : '')
    + '. main picks it up on its next sfk up' + (running.length ? '; running workspaces keep their snapshot until' : '.');
  t.cmds = running.map((r) => 'sfk up ' + r.id);
  renderToast();
}

// JSONC view: the whole file as text, saved through sfk config write
function openJsonc(f) {
  if (mode === 'jsonc' && jfile === f) return;
  if (anyDirty()) { tell(null, 'Save or revert your edits first.', true); return; }
  setMode('jsonc', f);
}
function setMode(m, f) {
  if (m === mode && !f) return;
  mode = m;
  picker = false;
  dropPreview();
  if (m === 'jsonc') { const e = cur(); jfile = f || (e ? e.file : 'stack.jsonc'); }
  render();
}
function renderText() {
  const f = jfile, x = F[f], box = $('form');
  if (f === 'secrets.jsonc') {
    fill(box, card('secrets.jsonc', null, null, el('div', { className: 'cbody' }, el('p', { textContent: 'secrets.jsonc is read-denied inside workspaces, and this page gets only its names. Edit it in your editor, or set one value from the Form view.' }))));
    return;
  }
  if (!x || x.err) { fill(box, el('div', { className: 'sfa-banner sfa-banner--fail' }, el('strong', { textContent: 'sfk config get ' + f + ' failed.' }), el('p', { textContent: x ? x.err : 'Not read yet.' }))); return; }
  const old = $('text'), kept = old && old.getAttribute('aria-label') === f ? old.value : null, body = kept ?? (x.text || '');
  const ta = el('textarea', { id: 'text', className: 'editor', spellcheck: false, value: body, 'aria-label': f });
  ta.addEventListener('input', () => { if (textPreview) dropPreview(); renderSub(); });
  fill(box, el('section', { className: 'card' },
    el('header', {}, el('h3', { className: 'mono', textContent: f }), el('span', { className: 'lbl mono', textContent: tilde(x.path) }), el('span', { className: 'grow' }), el('span', { className: 'lbl mono', textContent: x.text === null ? 'no file yet' : 'hash ' + x.hash })),
    x.parseError ? el('div', { className: 'cbody' }, el('div', { className: 'sfa-banner sfa-banner--fail' }, el('strong', { textContent: 'The Form view can’t show this file.' }), el('p', { textContent: short(x.parseError) }))) : null,
    el('div', { className: 'cbody' }, ta, el('p', { className: 'small' }, 'Save checks the new text in a copy of the stack folder first; only a clean check replaces the file, and the old text goes to ', code(tilde(HUB) + '/backups'), '. Same as ',
      code('sfk config write ' + f + ' --expect ' + x.hash), '. A workspace picks the change up on its next sfk up.'))));
  const e = cur(), p = e && e.file === f ? e.pre[0] : null;
  const k = p ? '"' + p[p.length - 1] + '"' : null;
  let at = -1;
  for (let j = k ? body.indexOf(k) : -1; j >= 0; j = body.indexOf(k, j + 1)) if (body.slice(j + k.length).trimStart().startsWith(':')) { at = j; break; }
  if (at >= 0) { ta.setSelectionRange(at, at); ta.scrollTop = Math.max(0, (body.slice(0, at).split(NL).length - 4) * 18); }
}
async function review() {
  const f = jfile, x = F[f], text = $('text').value;
  setBusy(true, 'Checking…');
  let r = null, error = null;
  try { r = await api('/api/sfk', { argv: ['config', 'write', f, '--expect', x.hash, '--dry-run'], stdin: text, stack: STACK || undefined }); } catch (e) { error = e.message; }
  setBusy(false);
  if (mode !== 'jsonc' || jfile !== f || !$('text') || $('text').value !== text) return;
  textPreview = { f, text, hash: x.hash, r, error };
  renderTextPreview();
}
function renderTextPreview() {
  const p = textPreview, box = $('preview');
  if (!p) return;
  box.hidden = false;
  const end = p.r ? resultOf(p.r) : { type: 'error', message: p.error };
  const head = el('header', {}, el('h3', { textContent: 'Change preview' }), el('span', { className: 'grow' }), cli('sfk config write ' + p.f + ' --expect ' + p.hash + ' --dry-run'));
  const close = el('button', { type: 'button', className: 'sfa-btn', textContent: 'Keep editing', onclick: () => { dropPreview(); renderSub(); if ($('text')) $('text').focus({ preventScroll: true }); } });
  if (end.type === 'error') {
    fill(box, head, el('div', { className: 'cbody' }, el('div', { className: 'sfa-banner sfa-banner--fail' }, el('p', { textContent: end.code === 'changed' ? p.f + ' changed since you opened it. Revert loses your edits; copy them first if you need them.' : end.message }))),
      el('div', { className: 'cfoot row' }, el('span', { className: 'grow' }), close));
    return;
  }
  const d = end.data;
  const write = el('button', { type: 'button', className: 'sfa-btn sfa-btn--primary', textContent: 'Write ' + p.f, disabled: d.errors.length > 0 });
  write.addEventListener('click', async () => {
    write.disabled = true;
    try {
      const r = await api('/api/sfk', { argv: ['config', 'write', p.f, '--expect', p.hash], stdin: p.text, stack: STACK || undefined });
      const e = lastOf(r);
      if (e.type === 'error' || !e.data.written) { textPreview = Object.assign({}, p, { r, error: null }); renderTextPreview(); return; }
      dropPreview();
      await loadFile(p.f);
      render();
      savedToast([p.f]);
    } catch (x) { textPreview = Object.assign({}, p, { r: null, error: x.message }); renderTextPreview(); }
  });
  fill(box, head, el('div', { className: 'cbody' }, d.diff.trim() ? diffLines(d.diff) : el('p', { className: 'sfa-effects__nothing', textContent: 'The text is the same as the file.' }), banners(d),
      d.errors.length ? null : el('div', { className: 'sfa-banner sfa-banner--ok' }, el('p', { textContent: 'The check passed in a copy of the stack folder.' }))),
    effects(), el('div', { className: 'cfoot row' }, el('span', { className: 'grow' }), close, write));
  box.scrollIntoView({ block: 'nearest' });
}

// Wiring
$('q').addEventListener('input', () => { query = $('q').value.trim(); renderNav(); });
$('v-form').addEventListener('click', () => setMode('form'));
$('v-jsonc').addEventListener('click', () => setMode('jsonc'));
// Reads every file again: also the way out of a conflict, which needs the new hash.
$('revert').addEventListener('click', async () => {
  editing = null; picker = false; toast = null;
  dropPreview();
  setBusy(true);
  await loadAll();
  setBusy(false);
  render();
});
$('save').addEventListener('click', save);
document.addEventListener('click', (e) => { if (picker && !e.target.closest('#add-dep, #add-dep-btn')) { picker = false; renderForm(); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && picker) { picker = false; renderForm(); if ($('add-dep-btn')) $('add-dep-btn').focus(); } });
addEventListener('beforeunload', (e) => { if (anyDirty()) e.preventDefault(); });
READY.then(async () => {
  checkLine();
  await Promise.all([loadAll(), loadLs()]);
  const fq = Q.get('file');
  if (!sel && fq && NAV_FILES.includes(fq)) {
    const first = entries().find((e) => e.file === fq);
    if (first) sel = first.key; else { mode = 'jsonc'; jfile = fq; }
  }
  loaded = true;
  render();
});
`,
};
