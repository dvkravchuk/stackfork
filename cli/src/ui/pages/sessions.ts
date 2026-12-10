import type { Page } from './shell.js';

export const sessions: Page = {
  title: 'Claude sessions',
  nav: 'sessions',
  css: `
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8) var(--space-16); padding: var(--space-10) var(--space-24); border-bottom: 1px solid var(--line); }
tr.group td { background: var(--surface-2); }
.title { font-size: 13px; font-weight: 500; }
.asks { font-size: 11.5px; color: var(--ink-2); }
td.act { text-align: right; white-space: nowrap; }
.phone { display: none; }
@media (max-width: 640px) {
  .bar { padding-left: var(--space-16); padding-right: var(--space-16); }
  .wide { display: none; }
  .phone { display: inline; }
  #rows td:first-child { min-width: 9em; }
}
`,
  body: `
<div class="sub">
  <h1>Claude sessions</h1>
  <span class="meta" id="what"></span>
  <span class="grow"></span>
  <span class="meta" id="read"></span>
  <button type="button" class="sfa-btn" id="again">Read again</button>
</div>
<div class="bar">
  <label class="sfa-field sfa-field--inline"><span class="sfa-field__label">Search</span><input type="search" id="q" placeholder="title, id, folder…" autocomplete="off"></label>
  <span class="row" style="flex-wrap: nowrap; gap: var(--space-8)"><span class="meta">Source</span><div class="sfa-seg" role="group" aria-label="Source" id="src"></div></span>
  <label class="sfa-check"><input type="checkbox" id="waiting"><span class="sfa-check__label">Waiting only <span class="muted" id="waiting-n"></span></span></label>
  <label class="sfa-check"><input type="checkbox" id="archived"><span class="sfa-check__label">Archived too</span></label>
  <span class="grow"></span>
  <span class="meta" id="total"></span>
</div>
<main>
  <div id="off" hidden></div>
  <span id="msg" class="err" role="status"></span>
  <div class="table-box wrapx"><table class="list"><thead><tr><th>Session</th><th class="wide">Source</th><th>Last activity</th><th class="wide">Folder</th><th><span class="sfa-vh">Open</span></th></tr></thead><tbody id="rows"><tr><td colspan="5" class="muted">Reading…</td></tr></tbody></table></div>
  <p class="small" id="hidden"></p>
  <p class="small">Each group is <code>sfk sessions &lt;id&gt; --archived</code>, newest first. Open and Resume run <code>sfk open &lt;id&gt; --claude --session &lt;session&gt;</code>.</p>
</main>`,
  script: `
const ONLY = Q.get('ws');
let groups = [], source = 'all', seq = 0, none = 'Reading…', read = '';
async function load() {
  if (!moduleOn('sessions')) {
    $('again').disabled = true;
    document.querySelector('.table-box').hidden = true;
    document.querySelector('.bar').hidden = true;
    const off = $('off');
    off.hidden = false;
    fill(off, el('div', { className: 'sfa-banner sfa-banner--note' }, el('strong', { textContent: 'Claude sessions are off.' }),
      el('p', {}, 'This page lists the Claude sessions of each workspace. Turn Claude sessions on in ', el('a', { href: go('/settings'), textContent: 'Settings' }), '.')));
    return;
  }
  const my = ++seq;
  const m = document.activeElement === $('again') ? focusMark(document.body) : null;
  $('again').disabled = true;
  tell($('msg'), '');
  try {
    const rows = (await sfk(['ls'].concat(stackName ? ['--stack', stackName] : []))).filter((r) => (!stackName || r.stack === stackName || r.id === 'main') && (!ONLY || r.id === ONLY));
    const got = await Promise.all(rows.map((r) => sfk(['sessions', r.id, '--archived']).then((d) => ({ ws: r, sessions: d.sessions, error: null }), (e) => ({ ws: r, sessions: [], error: e.message }))));
    if (my !== seq) return;
    groups = got;
    none = ONLY ? 'No workspace ' + ONLY + '.' : 'No workspace.';
    read = 'Read ' + clock();
  } catch (e) {
    if (my !== seq) return;
    none = '';
    tell($('msg'), e.message, true);
  }
  $('again').disabled = false;
  render();
  focusBack(m, document.body);
}
function render() {
  $('what').textContent = ONLY ? 'Workspace ' + ONLY + ', from Claude Desktop and the CLI' : 'Every workspace of stack ' + (stackName || '') + ', from Claude Desktop and the CLI';
  const arch = $('archived').checked, wonly = $('waiting').checked;
  const all = groups.flatMap((g) => g.sessions).filter((s) => arch || !s.archived);
  const waits = all.filter(asking).length, hidden = arch ? 0 : groups.reduce((n, g) => n + g.sessions.filter((s) => s.archived).length, 0);
  $('read').textContent = groups.length ? read + ' · ' + waits + ' waiting for permission' : read;
  $('waiting-n').textContent = groups.length ? String(waits) : '';
  $('hidden').textContent = hidden ? plural(hidden, 'archived session') + ' hidden. Archived too shows them.' : '';
  const n = (s) => all.filter((x) => s === 'all' || x.source === s).length;
  fill($('src'), [['all', 'All'], ['desktop', 'desktop'], ['cli', 'cli']].map(([s, label]) => {
    const b = el('button', { type: 'button', className: 'sfa-seg__item', 'aria-pressed': String(source === s), 'data-key': 'src-' + s }, label + ' ', el('span', { className: 'sfa-seg__count', textContent: n(s) }));
    b.addEventListener('click', () => { source = s; render(); });
    return b;
  }));
  const q = $('q').value.trim().toLowerCase();
  const filtered = q || source !== 'all' || wonly;
  const hit = (g, s) => (arch || !s.archived) && (source === 'all' || s.source === source) && (!wonly || asking(s)) && (!q || [s.title, s.id, s.cwd, g.ws.id].some((v) => String(v || '').toLowerCase().includes(q)));
  const out = [];
  let shown = 0, wsShown = 0;
  for (const g of groups) {
    const list = g.sessions.filter((s) => hit(g, s));
    if (filtered && !list.length) continue;
    const nWait = list.filter(asking).length;
    shown += list.length;
    wsShown++;
    const on = g.ws.state === 'running';
    out.push(el('tr', { className: 'group' }, el('td', { colSpan: 5 }, el('span', { className: 'row' },
      g.ws.id === 'main' ? el('strong', { className: 'mono', textContent: 'main' }) : el('a', { className: 'mono', style: 'font-weight: 600', href: go('/ws/' + encodeURIComponent(g.ws.id)), textContent: g.ws.id }),
      el('span', {}, el('span', { className: 'sfa-dot sfa-dot--' + (on ? 'ok' : 'idle'), 'aria-hidden': 'true' }), ' ' + (on ? 'running' : 'stopped')),
      el('span', { className: 'mono small', textContent: g.ws.id === 'main' ? 'usual ports' : g.ws.portStart ? g.ws.portStart + '-' + g.ws.portEnd : '' }),
      el('span', { className: 'mono small', textContent: tilde(g.ws.root) }),
      el('span', { className: 'grow' }),
      nWait ? el('span', { className: 'sfa-turn sfa-turn--you', textContent: nWait + ' waiting' }) : null,
      g.error ? null : el('span', { className: 'small', textContent: plural(list.length, 'session') })))));
    if (g.error) out.push(el('tr', {}, el('td', { colSpan: 5, className: 'err', textContent: g.error })));
    for (const s of list) out.push(sessionRow(g.ws, s));
  }
  let empty = null;
  if (!out.length && groups.length && filtered) {
    const c = el('button', { type: 'button', className: 'sfa-btn', textContent: 'Clear filters' });
    c.addEventListener('click', () => { $('q').value = ''; source = 'all'; $('waiting').checked = false; render(); $('q').focus(); });
    empty = el('tr', {}, el('td', { colSpan: 5, className: 'muted' }, el('span', { className: 'row' }, 'No session matches these filters.', c)));
  } else if (!out.length) {
    const text = groups.length ? 'No session.' : none;
    empty = text ? el('tr', {}, el('td', { colSpan: 5, className: 'muted', textContent: text })) : null;
  }
  fill($('rows'), out.length ? out : empty);
  $('total').textContent = !groups.length ? '' : filtered ? shown + ' of ' + plural(all.length, 'session') : plural(shown, 'session') + ' in ' + plural(wsShown, 'workspace');
}
function sessionRow(ws, s) {
  const desktop = s.source === 'desktop', w = s.waiting;
  const root = ws.root || '';
  const folder = s.cwd === root ? '.' : s.cwd.startsWith(root + '/') ? s.cwd.slice(root.length + 1) : tilde(s.cwd);
  const b = el('button', { type: 'button', className: 'sfa-btn' + (asking(s) ? ' sfa-btn--primary' : ''), title: 'sfk open ' + ws.id + ' --claude --session ' + s.id, 'aria-label': (desktop ? 'Open in Claude Desktop' : 'Resume') + ': ' + (s.title || s.id) },
    desktop ? el('span', {}, 'Open', el('span', { className: 'wide', textContent: ' in Claude Desktop' })) : 'Resume');
  const said = el('div', { className: 'small', role: 'status', style: 'white-space: normal; max-width: 260px; margin-left: auto' });
  b.addEventListener('click', () => action(['open', ws.id, '--claude', '--session', s.id], { button: b, out: said }));
  return el('tr', { 'data-key': ws.id + ' ' + s.id },
    el('td', {}, el('div', { className: 'row' }, el('span', { className: 'title', textContent: s.title || '(no title yet)' }),
      w ? el('span', { className: 'sfa-turn sfa-turn--you', textContent: asking(s) ? 'waiting for permission' : 'waiting: ' + w.for }) : null,
      w && asks(w) ? el('span', { className: 'mono asks', textContent: asks(w) }) : null,
      w && w.since ? el('span', { className: 'small', textContent: 'asked ' + ago(w.since) }) : null), el('div', { className: 'mono small' }, s.id + (s.archived ? ' · archived' : ''), el('span', { className: 'phone', textContent: ' · ' + s.source }))),
    el('td', { className: 'wide' }, el('span', { className: 'sfa-tag sfa-tag--mono' + (desktop ? ' sfa-tag--claude' : ''), textContent: s.source })),
    el('td', { textContent: ago(s.lastActivityAt) }),
    el('td', { className: 'mono wide', textContent: folder }),
    el('td', { className: 'act' }, b, said));
}
$('q').addEventListener('input', render);
$('again').addEventListener('click', load);
$('archived').addEventListener('change', render);
$('waiting').addEventListener('change', render);
READY.then(load);
`,
};
