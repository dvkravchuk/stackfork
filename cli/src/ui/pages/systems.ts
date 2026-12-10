import type { Page } from './shell.js';

export const systems: Page = {
  title: 'Systems',
  nav: 'systems',
  css: `
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8) var(--space-16); padding: var(--space-10) var(--space-24); border-bottom: 1px solid var(--line); }
.split { display: flex; flex-wrap: wrap; gap: var(--space-16); align-items: flex-start; }
.split > .table-box { flex: 999 1 560px; min-width: 0; }
.split > aside { flex: 1 1 300px; position: sticky; top: var(--space-16); }
tr.pick { cursor: pointer; }
tr.pick:hover td { background: var(--surface-2); }
tr.pick[aria-selected="true"] td { background: var(--select); }
tr.pick[aria-selected="true"] td:first-child { box-shadow: inset 1px 0 0 var(--select-line); }
.legend { display: flex; flex-wrap: wrap; gap: var(--space-4) var(--space-12); font-size: 11.5px; color: var(--ink-2); }
.kv { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: var(--space-6) var(--space-12); font-size: 12.5px; }
.kv > * { overflow-wrap: anywhere; }
.kv > :nth-child(odd) { color: var(--muted); }
.mask { font-family: var(--font-mono); color: var(--ink-2); letter-spacing: 0.1em; }
@media (max-width: 640px) { .bar { padding-left: var(--space-16); padding-right: var(--space-16); } .split > aside { position: static; } .list .wide { display: none; } }
`,
  body: `
<div class="sub">
  <h1>Systems</h1>
  <span class="meta" id="what"></span>
  <span class="grow"></span>
  <span class="meta" id="checked">Logins not checked yet</span>
  <button type="button" class="sfa-btn" id="check">Check logins</button>
  <code class="sfa-cli">sfk doctor --json</code>
</div>
<div class="bar">
  <label class="sfa-field sfa-field--inline"><span class="sfa-field__label">Search</span><input type="search" id="q" placeholder="name, kind, host…" autocomplete="off"></label>
  <div class="sfa-seg" role="group" aria-label="Kind" id="kinds"></div>
  <span class="grow"></span>
  <span class="legend"><span><span class="sfa-dot sfa-dot--ok"></span> answers</span><span><span class="sfa-dot sfa-dot--warn"></span> login failed or secret missing</span><span><span class="sfa-dot sfa-dot--down"></span> no answer</span><span><span class="sfa-dot sfa-dot--idle"></span> off (local, not running)</span><span><span class="sfa-dot sfa-dot--na"></span> not checked</span></span>
</div>
<main>
  <span id="msg" class="err" role="status"></span>
  <div id="off" hidden></div>
  <div class="split" id="split">
    <div class="table-box wrapx"><table class="list"><thead><tr><th>System</th><th class="wide">Address</th><th class="wide">Health check</th><th>Login</th></tr></thead><tbody id="rows"><tr><td colspan="4" class="muted">Reading…</td></tr></tbody></table></div>
    <aside class="panel" id="detail" aria-live="polite"></aside>
  </div>
</main>`,
  script: `
let list = [], kind = 'all', pick = null;
const checks = {};
function dotOf(x) {
  const c = checks[x.name];
  if (!c) return x.missing.length ? ['warn', 'secret missing'] : ['na', 'not checked'];
  let d = String(c.detail).replace(/^\\S+ {2}/, '');
  if (x.health && d.startsWith(x.health + ' ')) d = d.slice(x.health.length + 1);
  if (c.status === 'ok') return ['ok', d];
  if (c.status === 'off') return ['idle', d];
  return [x.missing.length || !/unreachable|no answer/.test(d) ? 'warn' : 'down', d];
}
function address(x) { return x.url || (x.host ? x.host + (x.port ? ':' + x.port : '') : ''); }
function render() {
  $('what').textContent = 'External systems of stack ' + (stackName || '') + ', from sfk ext';
  const kinds = [...new Set(list.map((x) => x.kind))].sort();
  fill($('kinds'), ['all'].concat(kinds).map((k) => {
    const b = el('button', { type: 'button', className: 'sfa-seg__item', 'aria-pressed': String(kind === k), 'data-key': 'kind-' + k }, (k === 'all' ? 'All' : k) + ' ', el('span', { className: 'sfa-seg__count', textContent: list.filter((x) => k === 'all' || x.kind === k).length }));
    b.addEventListener('click', () => { kind = k; render(); });
    return b;
  }));
  const q = $('q').value.trim().toLowerCase();
  const shown = list.filter((x) => (kind === 'all' || x.kind === kind) && (!q || [x.name, x.kind, address(x)].some((v) => String(v).toLowerCase().includes(q))));
  if (!shown.some((x) => x.name === pick)) pick = shown.length ? shown[0].name : null;
  fill($('rows'), shown.length ? shown.map((x) => {
    const [dot, word] = dotOf(x);
    const tr = el('tr', { className: 'pick', 'aria-selected': String(x.name === pick), tabIndex: 0, 'data-key': 'sys-' + x.name },
      el('td', {}, el('div', { className: 'mono', style: 'font-weight: 500; white-space: nowrap', textContent: x.name }), el('div', { className: 'small', textContent: x.kind })),
      el('td', { className: 'mono small wide', textContent: address(x) }),
      el('td', { className: (x.health ? 'mono small' : 'small') + ' wide', textContent: x.health || 'none' }),
      el('td', {}, el('span', { className: 'row', style: 'flex-wrap: nowrap' }, el('span', { className: 'sfa-dot sfa-dot--' + dot, 'aria-hidden': 'true' }), el('span', { className: 'small', style: 'color: var(--ink-2); overflow-wrap: normal', textContent: word }))));
    const choose = () => { pick = x.name; render(); $('detail').scrollIntoView({ block: 'nearest' }); };
    tr.addEventListener('click', choose);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } });
    return tr;
  }) : el('tr', {}, el('td', { colSpan: 4, className: 'muted', textContent: list.length ? 'No system matches.' : 'The stack has no external systems (externals.jsonc).' })));
  renderDetail(list.find((x) => x.name === pick));
}
function renderDetail(x) {
  if (!x) { fill($('detail'), el('p', { className: 'muted', textContent: 'Pick a system to see where it is and copy its secret.' })); return; }
  const [dot, word] = dotOf(x);
  const what = x.kind === 'service' ? 'API key' : 'Connection string';
  const copy = el('button', { type: 'button', className: 'sfa-btn', textContent: 'Copy', disabled: x.missing.length > 0 });
  const said = el('p', { className: 'small', role: 'status' });
  copy.addEventListener('click', () => action(['ext', x.name, '--copy'], { button: copy, out: said, ok: 'Copied. It is on the clipboard, not on this page.' }));
  const none = x.hasSecret === false;
  fill($('detail'),
    el('h2', { className: 'mono', style: 'overflow-wrap: anywhere', textContent: x.name }),
    el('p', { className: 'small', textContent: x.kind }),
    el('div', { className: 'kv' },
      el('span', { textContent: 'Address' }), safeUrl(x.url) ? ext(x.url, x.url, 'mono') : el('span', { className: 'mono', textContent: address(x) }),
      el('span', { textContent: 'Health check' }), el('span', { className: x.health ? 'mono' : 'muted', textContent: x.health || 'none' }),
      el('span', { textContent: 'Login' }), el('span', {}, el('span', { className: 'sfa-dot sfa-dot--' + dot, 'aria-hidden': 'true' }), ' ' + word),
      el('span', { textContent: what }),
      x.missing.length ? el('span', { className: 'warnt', textContent: 'missing ' + x.missing.join(', ') + ' in secrets.jsonc' }) : none ? el('span', { className: 'muted', textContent: 'none' }) : el('span', { className: 'row' }, el('span', { className: 'mask', textContent: '••••••••••' }), copy)),
    said,
    none ? null : el('p', { className: 'small', style: 'border-top: 1px solid var(--line-2); padding-top: var(--space-10)' }, 'Copy runs ', code('sfk ext ' + x.name + ' --copy'), ': the value goes to the clipboard and never reaches this page.'));
}
async function load() {
  if (!moduleOn('targets')) {
    $('split').hidden = true;
    $('check').disabled = true;
    const off = $('off');
    off.hidden = false;
    fill(off, el('div', { className: 'sfa-banner sfa-banner--note' }, el('strong', { textContent: 'Targets are off.' }),
      el('p', {}, 'Systems lists the external systems a dependency can point at. Turn Targets on in ', el('a', { href: go('/settings'), textContent: 'Settings' }), '.')));
    return;
  }
  try { list = await sfk(['ext']); } catch (e) { $('msg').textContent = e.message; $('split').hidden = true; return; }
  render();
  check(true);
}
async function check(cached) {
  const m = !cached && document.activeElement === $('check') ? focusMark(document.body) : null;
  $('check').disabled = true;
  $('checked').textContent = 'Checking…';
  try {
    const d = await sfk(['doctor'].concat(cached ? ['--cached-only'] : [], stackName ? ['--stack', stackName] : []));
    for (const c of d.checks) checks[c.name] = c;
    const mine = list.map((x) => checks[x.name]).filter(Boolean);
    $('checked').textContent = d.cached === false ? 'Logins not checked yet' : 'Checked ' + (d.cached ? since(d.at) : clock()) + ' · ' + mine.filter((c) => c.status === 'ok').length + ' answer · ' + mine.filter((c) => c.status !== 'ok' && c.status !== 'off').length + ' need a look';
  } catch (e) { $('msg').textContent = e.message; $('checked').textContent = 'Check failed'; }
  $('check').disabled = false;
  render();
  focusBack(m, document.body);
}
$('check').addEventListener('click', () => check(false));
$('q').addEventListener('input', render);
READY.then(load);
`,
};
