import type { Page } from './shell.js';

// Shared by the Workspaces list and a workspace's own pages: Open buttons, and Up/Down and Remove, which first show
// what they will do (--dry-run) and then run that plan only (--expect), as jobs.
export const wsActions = `
function openLabel(name) { return name === 'code' ? 'VS Code' : name; }
function openButtons(id, running, prefix, strong) {
  const out = [];
  if (id !== 'main' && SETTINGS && SETTINGS.open && SETTINGS.open.code) out.push(btn((prefix || '') + 'VS Code', ['open', id, '--code']));
  if (moduleOn('sessions')) out.push(btn((prefix || '') + 'Claude', ['open', id, '--claude'], strong ? 'sfa-btn--strong' : ''));
  if (running) out.push(btn('Dashboard', ['open', id, '--dashboard']));
  return out;
}
function btn(label, argv, cls) {
  const b = el('button', { type: 'button', className: 'sfa-btn ' + (cls || ''), textContent: label, title: 'sfk ' + argv.join(' ') });
  b.addEventListener('click', () => action(argv, { button: b }));
  return b;
}
const running = {}, previews = {};
const LIFE = { up: 'Starting…', down: 'Stopping…', rm: 'Removing…' };
const SEE = { up: 'What Up does', down: 'What Down does', rm: 'What Remove does' };
const KIND = { 'aspire-start': 'aspire', 'aspire-stop': 'aspire', 'rm-hooks': 'hooks', worktree: 'git', 'claude-settings': 'claude', noop: 'sfk', archive: 'files', delete: 'files', mirror: 'files', registry: 'ports' };
// A page that places lifePreview(id) itself sets lifeInline; on any other page the preview opens in a dialog.
let lifeInline = false, lifeDlg = null;
// Up, Down and Remove jobs that still run after a reload or from another tab; only is one workspace's id.
async function resumeJobs(after, reload, only) {
  let live = [];
  try { live = await api('/api/jobs'); } catch (e) { return; }
  for (const j of live) {
    const a = j.argv || [], id = a[1];
    if (LIFE[a[0]] && id && (a.length === 2 || (a.length === 4 && a[2] === '--expect')) && !running[id] && (!only || id === only) && (j.stack || null) === (STACK || null)) lifecycle(id, a, LIFE[a[0]], after, reload, j.n);
  }
}
function lifeButtons(id, state, after, reload) {
  const out = [];
  const busy = running[id], removing = !!busy && busy.verb === 'rm', open = previews[id] ? previews[id].verb : null;
  const up = state === 'running' ? 'down' : 'up';
  const b = el('button', { type: 'button', className: 'sfa-btn ' + (up === 'up' ? 'sfa-btn--primary' : ''), disabled: !!busy, 'aria-expanded': String(open === up), 'data-life': id + ' ' + up,
    textContent: busy && !removing ? busy.label : up === 'up' ? 'Up' : 'Down', title: 'Shows what sfk ' + up + ' ' + id + ' will do' });
  b.addEventListener('click', () => review(id, up, after, reload, true, b.dataset.life));
  out.push(b);
  if (id !== 'main') {
    const rm = el('button', { type: 'button', className: 'sfa-btn sfa-btn--danger', disabled: !!busy, 'aria-expanded': String(open === 'rm'), 'data-life': id + ' rm',
      textContent: removing ? busy.label : 'Remove…', title: 'Shows what sfk rm ' + id + ' will do' });
    rm.addEventListener('click', () => review(id, 'rm', after, reload, true));
    out.push(rm);
  }
  return out;
}
// The plan from --dry-run; a second click on the same button closes it. from: the data-life of the button that gets focus back.
async function review(id, verb, after, reload, toggle, from) {
  const was = previews[id];
  if (toggle && was && was.verb === verb) { delete previews[id]; return showPreview(id, after); }
  const p = previews[id] = { verb, after, reload, d: null, err: null, changed: null, from };
  showPreview(id, after);
  try { p.d = await sfk([verb, id, '--dry-run']); } catch (e) { p.err = e.message; }
  if (previews[id] === p) showPreview(id, after);
}
function showPreview(id, after) {
  after();
  if (lifeInline) return;
  const box = lifePreview(id);
  if (!box) { if (lifeDlg && lifeDlg.open) lifeDlg.close(); return; }
  if (!lifeDlg) {
    lifeDlg = el('dialog', { className: 'sfa-dialog', style: 'width: min(600px, calc(100% - 32px))' });
    lifeDlg.addEventListener('close', () => {
      const k = lifeDlg.dataset.id, p = previews[k];
      if (p) { delete previews[k]; p.after(); lifeFocus(p.from || k + ' ' + p.verb); }
    });
    document.body.append(lifeDlg);
  }
  lifeDlg.dataset.id = id;
  lifeDlg.setAttribute('aria-labelledby', 'pv-h-' + id);
  fill(lifeDlg, box);
  if (!lifeDlg.open) lifeDlg.showModal();
}
function lifeFocus(key) { const b = document.querySelector('[data-life="' + CSS.escape(key) + '"]'); if (b) b.focus(); }
function fxRow(kind, cls, text, cmd) {
  return el('li', { className: 'sfa-effects__row' }, el('span', { className: 'sfa-effects__kind' + (cls ? ' sfa-effects__kind--' + cls : ''), textContent: kind }),
    el('span', { className: 'sfa-effects__body' }, el('span', { className: 'sfa-effects__text', textContent: short(text) }), cmd ? el('code', { className: 'sfa-effects__cmd', textContent: short(cmd) }) : null));
}
function lifePreview(id) {
  const p = previews[id];
  if (!p) return null;
  const cmd = 'sfk ' + p.verb + ' ' + id, d = p.d, rm = p.verb === 'rm';
  const cancel = el('button', { type: 'button', className: 'sfa-btn', textContent: 'Cancel' });
  cancel.addEventListener('click', () => { delete previews[id]; showPreview(id, p.after); lifeFocus(p.from || id + ' ' + p.verb); });
  const again = el('button', { type: 'button', className: 'sfa-btn', textContent: 'Review again' });
  again.addEventListener('click', () => review(id, p.verb, p.after, p.reload, false, p.from));
  let body, foot = [el('span', { className: 'grow' }), cancel];
  if (p.changed) {
    body = el('div', { className: 'sfa-banner sfa-banner--warn', role: 'alert' }, el('strong', { textContent: 'The plan changed after you reviewed it, so nothing ran.' }), el('p', { textContent: p.changed }));
    foot.push(again);
  } else if (p.err) {
    body = el('p', { className: 'err', role: 'alert', textContent: 'sfk ' + p.verb + ' ' + id + ' --dry-run: ' + p.err });
    foot.push(again);
  } else if (!d) {
    body = el('p', { className: 'small', role: 'status', textContent: 'Reading the plan…' });
  } else {
    const fx = (d.effects || []).map((e) => fxRow(KIND[e.step] || e.step, e.step === 'noop' ? 'sfk' : '', e.text, typeof e.cmd === 'string' ? e.cmd : null));
    const bad = (d.problems || []).map((x) => fxRow('blocked', 'blocked', x.text));
    body = [fx.length || bad.length ? el('ol', { className: 'sfa-effects__list' }, fx, bad) : el('p', { className: 'sfa-effects__nothing', textContent: 'Nothing to do.' }),
      (d.notes || []).map((n) => el('p', { className: 'sfa-effects__foot', textContent: short(n.text) })),
      d.blocked ? el('p', { className: 'sfa-effects__foot warnt', textContent: 'Run stays off until these are fixed.' + (rm ? ' sfk rm --force in a terminal removes it anyway.' : '') }) : null];
    foot.unshift(el('p', { className: 'sfa-effects__foot', style: 'min-width: 0' }, 'plan ', el('span', { className: 'sfa-effects__plan', textContent: d.plan }), d.blocked ? null : [' · same as ', code(cmd + ' --expect ' + d.plan)]));
    const run = el('button', { type: 'button', className: 'sfa-btn ' + (rm ? 'sfa-btn--danger' : 'sfa-btn--primary'), textContent: 'Run', 'aria-label': 'Run ' + cmd, disabled: !!d.blocked || !!running[id] });
    run.addEventListener('click', () => { delete previews[id]; showPreview(id, p.after); lifecycle(id, [p.verb, id, '--expect', d.plan], LIFE[p.verb], p.after, p.reload); });
    foot.push(d.blocked ? again : run);
  }
  const h = 'pv-h-' + id;
  return el('div', { className: 'sfa-effects', role: 'region', 'aria-labelledby': h, 'data-key': 'pv-' + id,
    style: 'padding: var(--space-10) var(--space-12); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--radius-8)' },
    el('div', { className: 'sfa-effects__head' }, el('h3', { className: 'sfa-effects__title', id: h, textContent: SEE[p.verb] }), el('span', { className: 'sfa-effects__hint' }, 'from ', code(cmd + ' --dry-run'))),
    body,
    el('div', { style: 'display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-6) var(--space-8); padding-top: var(--space-8); border-top: 1px solid var(--line-2)' }, foot));
}
async function lifecycle(id, argv, label, after, reload, n) {
  running[id] = { label, verb: argv[0], line: 'sfk ' + argv.join(' ') };
  after();
  let err = null;
  try {
    await job(argv, (ls) => {
      const l = ls.filter((x) => x.type === 'progress' || x.type === 'log' || x.type === 'warning').pop();
      if (l) running[id].line = l.type === 'log' ? l.line : l.type === 'warning' ? l.message : l.step + (l.status === 'start' ? '…' : ' done');
      after();
    }, n);
  } catch (e) { err = e; }
  const changed = !!err && err.code === 'changed';
  if (changed) previews[id] = { verb: argv[0], after, reload, d: null, err: null, changed: err.message };
  if (!err && argv[0] === 'rm' && location.pathname.startsWith('/ws/')) return location.assign(go('/'));
  if (reload) await reload();
  delete running[id];
  say(err && !changed ? 'sfk ' + argv.join(' ') + ': ' + err.message.replace(' (--force removes it anyway)', ' (sfk rm --force in a terminal removes it anyway)') : '', !!err && !changed);
  if (changed) showPreview(id, after); else after();
}
function say(text, bad) { const m = $('msg'); if (!m) return; m.textContent = text || ''; m.classList.toggle('err', !!bad); m.classList.remove('okt'); }
// A read's own error goes once a later read works; a note from a button stays.
let loadErr = '';
function loadSaid(e) {
  if (e) return say(loadErr = e.message, true);
  if (loadErr && $('msg').textContent === loadErr) say('');
  loadErr = '';
}
`;

export const workspaces: Page = {
  title: 'Workspaces',
  nav: 'workspaces',
  css: `
.wscard { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius-10); padding: var(--space-14) var(--space-16); display: flex; flex-direction: column; gap: var(--space-12); }
.wscard.need { border-color: var(--you); }
.wscard h2 { font-family: var(--font-mono); font-size: 15px; font-weight: 600; }
.wscard h2 a { color: var(--ink); }
.wscard > .sfa-banner { flex-direction: row; flex-wrap: wrap; align-items: center; gap: var(--space-6) var(--space-10); }
.wscard > .sfa-banner svg { width: 16px; height: 16px; flex: none; }
.facts { display: grid; grid-template-columns: 72px minmax(0, 1fr); gap: var(--space-8) var(--space-12); align-items: baseline; font-size: 12.5px; }
.facts > .label { color: var(--muted); }
.facts .mono { font-size: 12px; }
.repo { display: flex; flex-wrap: wrap; gap: var(--space-2) var(--space-14); font-family: var(--font-mono); font-size: 12px; }
.repo > :first-child { min-width: 216px; }
.repo > .br { min-width: 272px; color: var(--ink-2); overflow-wrap: anywhere; }
.repo > .last { flex: 1 1 160px; min-width: 0; font-family: var(--font-sans); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cardfoot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-6); padding-top: var(--space-12); border-top: 1px solid var(--line-2); }
.jobline { font-size: 12px; color: var(--claude-text); overflow-wrap: anywhere; }
.yout { color: var(--you); }
#msg { font-size: 12px; }
#msg:not(.err) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
@media (max-width: 640px) { #msg { flex-basis: 100%; min-height: 17px; } .repo > :first-child, .repo > .br { min-width: 0; } }
#filter { min-height: 34px; }
#filter:empty { visibility: hidden; }
.sub code { white-space: nowrap; }
`,
  body: `
<div class="sub">
  <h1>Workspaces</h1>
  <span class="meta" id="count">from <code>sfk ls --json</code></span>
  <div class="sfa-seg" role="group" aria-label="Show" id="filter"></div>
  <div class="row" role="group" aria-label="Modules" id="mods"></div>
  <span id="msg" role="status"></span>
</div>
<main><section aria-label="Workspaces" id="list" style="display: flex; flex-direction: column; gap: var(--space-12)"><p class="small">Reading workspaces…</p></section></main>`,
  script: `
${wsActions}
lifeInline = true;
let rows = null, lastLs = '', show = 'all', gitErr = '', gitAt = 0, gitBusy = false, lastMore = '';
const sessions = {}, repos = {}, details = {};
const FILTERS = [['all', 'All'], ['running', 'Running'], ['stopped', 'Stopped'], ['need', 'Needs you']];
const WAIT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.75"></circle><path d="M12 6.75v6M12 16.5v.75"></path></svg>';
function waits(id) { return moduleOn('sessions') && Array.isArray(sessions[id]) ? sessions[id].filter(asking) : []; }
// The newest Claude session's last activity: active within the hour, else idle for how long.
function activity(id) {
  const s = sessions[id];
  if (!moduleOn('sessions') || !Array.isArray(s)) return '';
  const t = Math.max(0, ...s.map((x) => Date.parse(x.lastActivityAt) || 0));
  if (!t) return '';
  const m = (Date.now() - t) / 60000;
  return m < 60 ? 'active ' + ago(new Date(t).toISOString()) : 'idle ' + (m < 1440 ? Math.round(m / 60) + ' h' : plural(Math.round(m / 1440), 'day'));
}
// From sfk ls <id>: how many services run, which are unhealthy, and each dependency pointed away from its default.
function summary(d) {
  const res = (d.resources || []).filter((r) => r.type !== 'Group');
  const bad = res.filter((r) => r.state === 'FailedToStart' || r.state === 'RuntimeUnhealthy' || (r.state === 'Running' && r.health === 'Unhealthy'));
  const moved = new Set();
  for (const r of res) for (const [dep, s] of Object.entries(r.switches || {})) if (s.switched && s.current) moved.add(dep + ' → ' + s.current);
  return { up: res.filter((r) => r.state === 'Running').length, of: res.length, bad: bad.map((r) => r.name), moved: [...moved].sort() };
}
function readDetail(id) {
  const keep = (v) => { if (id in details) details[id] = v; };
  return sfk(['ls', id].concat(id === 'main' && stackName ? ['--stack', stackName] : [])).then((d) => keep(summary(d)), (e) => keep({ err: e.message }));
}
function svcLine(r, main) {
  const d = details[r.id];
  if (!d || d.err) return el('span', { className: d ? 'small err' : 'muted', textContent: d ? 'sfk ls ' + r.id + ': ' + d.err : '…' });
  const text = d.up + ' of ' + d.of + ' running';
  return el('div', { className: 'row', style: 'gap: var(--space-4) var(--space-8)' },
    main ? el('span', { textContent: text }) : el('a', { href: go('/ws/' + encodeURIComponent(r.id) + '/services'), textContent: text }),
    d.bad.length ? el('span', { className: 'warnt', textContent: '· ' + d.bad.length + ' unhealthy: ' + d.bad.join(', ') }) : null);
}
function targetsLine(r) {
  const d = details[r.id];
  if (!d || d.err) return el('span', { className: 'muted', textContent: d ? 'not known' : '…' });
  return el('span', { className: 'mono' + (d.moved.length ? '' : ' muted'), textContent: d.moved.length ? d.moved.join(' · ') : 'defaults' });
}
function shows(f, r) { return f === 'all' || (f === 'need' ? waits(r.id).length > 0 : r.state === f); }
function render() {
  if (!rows) return;
  const n = (f) => rows.filter((r) => shows(f, r)).length;
  fill($('count'), stackName ? plural(Math.max(rows.length - 1, 0), 'workspace') + ' and main in stack ' + stackName + ' · ' + n('running') + ' running · ' : 'No stack registered · ', 'from ', code('sfk ls --json'));
  fill($('filter'), FILTERS.filter(([f]) => f !== 'need' || moduleOn('sessions')).map(([f, label]) => {
    const b = el('button', { type: 'button', className: 'sfa-seg__item', 'aria-pressed': String(show === f), 'data-key': 'filter-' + f }, label + ' ', el('span', { className: 'sfa-seg__count', textContent: n(f) }));
    b.addEventListener('click', () => { show = f; render(); });
    return b;
  }));
  const shown = rows.filter((r) => shows(show, r));
  fill($('list'), shown.length ? shown.map(card) : el('p', { className: 'empty', textContent: show === 'all' ? 'No workspace yet. New workspace makes one.' : show === 'need' ? 'No workspace needs you right now.' : 'No workspace is ' + show + '.' }));
}
// changed, unpushed and behind are what Remove would lose or what wants a pull; ahead alone is pushed work.
function gitState(x) {
  if (x.error) return { text: x.error, tone: 'warnt' };
  const n = (v, what) => (v > 0 ? v + ' ' + what : '');
  const parts = [n(x.changed, 'changed'), x.unpushed === null ? 'unpushed not known' : n(x.unpushed, 'unpushed'), n(x.behind, 'behind ' + x.base), n(x.ahead, 'ahead of ' + x.base)].filter(Boolean);
  const warn = x.changed > 0 || x.unpushed !== 0 || x.behind > 0;
  return { text: (!warn && x.ahead > 0 ? ['pushed'].concat(parts) : parts).join(' · ') || 'clean', tone: warn ? 'warnt' : x.ahead > 0 ? 'okt' : 'muted' };
}
function repoRow(x) {
  const g = gitState(x), c = x.lastCommit;
  return el('div', { className: 'repo' }, el('span', { textContent: x.folder }), el('span', { className: 'br', textContent: x.branch || 'detached' }),
    el('span', { className: g.tone, title: x.fetchedAt ? 'last fetch ' + ago(x.fetchedAt) : 'never fetched', textContent: g.text }),
    c ? el('span', { className: 'last', title: c.sha + ' ' + c.subject, textContent: c.sha + ' ' + c.subject + (c.at ? ' · ' + ago(c.at) : '') }) : null);
}
// From sfk ls --git; until it answers, the branches sfk ls gives. Past 4 repos, the clean ones after the 4th fold into one line.
function repoList(r, main) {
  const g = repos[r.id];
  if (Array.isArray(g) && g.length) {
    const clean = (x, i) => g.length > 4 && i >= 4 && gitState(x).text === 'clean';
    const rest = g.filter(clean);
    return [g.filter((x, i) => !clean(x, i)).map(repoRow), rest.length ? el('span', { className: 'small', textContent: rest.map((x) => x.folder).join(', ') + ' · clean' }) : null];
  }
  const branches = Object.entries(r.branches || {});
  return [branches.length ? branches.map(([f, b]) => el('div', { className: 'repo' }, el('span', { textContent: f }), el('span', { className: 'br', textContent: b })))
    : el('span', { className: 'muted', textContent: main ? 'every repo on its base branch' : 'none yet: each repo starts detached at origin/<base>; a branch comes with the first edit' }),
    g === undefined && gitErr ? el('span', { className: 'small err', textContent: 'sfk ls --git: ' + gitErr }) : null];
}
function card(r) {
  const on = r.state === 'running', main = r.id === 'main';
  const apps = on && r.apps.length ? r.apps.map((a) => ext(a.url, a.service + ' :' + (new URL(a.url).port || (a.url.startsWith('https') ? 443 : 80)), 'mono'))
    : [el('span', { className: 'muted', textContent: r.apps.length ? 'Up the workspace to open apps' : 'No service of the stack has a home page' })];
  const s = sessions[r.id], need = waits(r.id), w = need[0];
  const busy = running[r.id];
  return el('article', { className: 'wscard' + (w ? ' need' : ''), 'data-key': r.id },
    el('div', { className: 'row' },
      el('h2', {}, main ? el('span', { textContent: r.id }) : el('a', { href: go('/ws/' + encodeURIComponent(r.id)), textContent: r.id })),
      el('span', { className: 'sfa-state sfa-state--' + (on ? 'running' : 'stopped'), textContent: r.state }),
      el('span', { className: 'mono small', textContent: main ? 'usual ports' : r.portStart ? 'ports ' + r.portStart + '-' + r.portEnd : '' }),
      activity(r.id) ? el('span', { className: 'small', textContent: activity(r.id) }) : null),
    w ? el('div', { className: 'sfa-banner sfa-banner--warn', role: 'status' }, el('span', { 'aria-hidden': 'true', innerHTML: WAIT_ICON }),
      el('strong', { textContent: 'Claude waits for permission' + (asks(w.waiting) ? ': ' + asks(w.waiting) : '') }),
      el('span', { textContent: 'in “' + (w.title || w.id) + '”' + (w.waiting.since ? ' · ' + ago(w.waiting.since) : '') }),
      el('span', { className: 'grow' }), btn(w.source === 'desktop' ? 'Open in Claude Desktop' : 'Resume', ['open', r.id, '--claude', '--session', w.id])) : null,
    el('div', { className: 'facts' },
      el('span', { className: 'label', textContent: 'Apps' }), el('div', { className: 'row' }, apps),
      el('span', { className: 'label', textContent: 'Services' }), on ? svcLine(r, main) : el('span', { className: 'muted', textContent: 'not running' }),
      on && moduleOn('targets') ? [el('span', { className: 'label', textContent: 'Targets' }), targetsLine(r)] : null,
      el('span', { className: 'label', textContent: 'Repos' }),
      el('div', { style: 'display: flex; flex-direction: column; gap: var(--space-4); min-width: 0' }, repoList(r, main)),
      moduleOn('sessions') ? [el('span', { className: 'label', textContent: 'Sessions' }),
        el('div', { className: 'row', style: 'gap: var(--space-4) var(--space-8)' },
          s === undefined ? el('span', { className: 'muted', textContent: '…' })
            : s === null ? el('span', { className: 'muted', textContent: 'could not read' })
            : s.length ? el('a', { href: go('/sessions?ws=' + encodeURIComponent(r.id)), textContent: plural(s.length, 'Claude session') })
            : el('span', { className: 'muted', textContent: 'no Claude sessions' }),
          need.length ? el('span', { className: 'yout', textContent: '· ' + need.length + (need.length === 1 ? ' waits' : ' wait') + ' for permission' }) : null)] : null),
    busy ? el('p', { className: 'jobline', role: 'status' }, '● ' + busy.label + ' ', el('span', { className: 'mono', textContent: busy.line })) : null,
    el('div', { className: 'cardfoot' },
      el('span', { className: 'small', style: 'margin-right: 2px', textContent: 'Open' }), openButtons(r.id, on, '', !!w),
      el('span', { className: 'row', style: 'margin-left: auto; gap: var(--space-6)' }, lifeButtons(r.id, r.state, render, load))),
    lifePreview(r.id));
}
function moduleTags() {
  const word = (m) => m.state === 'needs-setup' ? 'needs setup' : m.name === 'ports' && m.on ? 'isolated' : m.state;
  fill($('mods'), MODULES.length ? el('span', { className: 'meta', textContent: 'Modules' }) : null,
    MODULES.filter((m) => !m.required).map((m) => el('a', { className: 'sfa-tag' + (m.state === 'needs-setup' ? ' sfa-tag--you' : ''), href: go('/settings') },
      el('span', { className: 'sfa-tag__note', textContent: m.title + ':' }), ' ' + word(m))));
}
function readSessions(id) {
  return sfk(['sessions', id]).then((d) => { sessions[id] = d.sessions; }, () => { if (!sessions[id]) sessions[id] = null; });
}
async function load() {
  try {
    const next = (await sfk(['ls'].concat(stackName ? ['--stack', stackName] : []))).filter((r) => !stackName || r.stack === stackName || r.id === 'main');
    const key = JSON.stringify(next);
    loadSaid();
    if (key !== lastLs) { lastLs = key; rows = next; render(); }
  } catch (e) {
    loadSaid(e);
    if (!rows) fill($('list'));
  }
  // A new workspace's sessions, and a running one's services, at once; the rest come with more() every 30 s.
  for (const r of moduleOn('sessions') ? rows || [] : []) {
    if (r.id in sessions) continue;
    sessions[r.id] = undefined;
    readSessions(r.id).then(render);
  }
  for (const r of rows || []) {
    if (r.state !== 'running') { delete details[r.id]; continue; }
    if (r.id in details) continue;
    details[r.id] = undefined;
    readDetail(r.id).then(render);
  }
}
// Git status, Claude sessions and each running stack's services read every repo, transcript and stack, so not each 5 s: on open, on focus and every 30 s.
async function more() {
  if (gitBusy || DEAD || document.hidden || Date.now() - gitAt < 5000) return;
  gitBusy = true;
  const git = sfk(['ls', '--git'].concat(stackName ? ['--stack', stackName] : [])).then((d) => {
    for (const r of d) repos[r.id] = r.repos;
    gitErr = '';
  }, (e) => { gitErr = e.message; });
  await Promise.allSettled([git].concat(moduleOn('sessions') ? (rows || []).filter((r) => r.id in sessions).map((r) => readSessions(r.id)) : [],
    (rows || []).filter((r) => r.state === 'running' && r.id in details).map((r) => readDetail(r.id))));
  gitAt = Date.now();
  gitBusy = false;
  const key = JSON.stringify([repos, sessions, gitErr, details, (rows || []).map((r) => activity(r.id))]);
  if (key !== lastMore) { lastMore = key; render(); }
}
READY.then(() => {
  moduleTags();
  every(load);
  more();
  setInterval(more, 30000);
  addEventListener('focus', more);
  document.addEventListener('visibilitychange', more);
  resumeJobs(render, load);
});
`,
};
