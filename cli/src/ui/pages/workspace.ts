import type { Page } from './shell.js';
import { wsActions } from './workspaces.js';

// A workspace's head and tabs; Overview and Services fill the rest from sfk ls and sfk ls <id>.
const css = `
.wshead { display: flex; flex-direction: column; gap: var(--space-10); padding: var(--space-14) var(--space-24) 0; background: var(--surface); border-bottom: 1px solid var(--line); }
.wshead .sfa-tabs { margin: 0 calc(-1 * var(--space-24)); }
.crumb { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-6) var(--space-10); min-height: 32px; }
#ws-state { min-width: 64px; min-height: 22px; }
#ws-ports { min-width: 120px; }
.crumb h1 { font-family: var(--font-mono); font-size: 17px; font-weight: 600; }
.grid3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: var(--space-16); align-items: stretch; }
.big { font-family: var(--font-mono); font-size: 22px; font-weight: 500; }
.portmap { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: var(--space-4) var(--space-12); font-family: var(--font-mono); font-size: 12px; }
.portmap span span { color: var(--ink-2); margin-left: var(--space-8); }
.app { display: flex; align-items: center; gap: var(--space-10); padding: var(--space-10) var(--space-12); border: 1px solid var(--line); border-radius: var(--radius-8); }
.app > div { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.app .mono { font-size: 12px; overflow-wrap: anywhere; }
#msg { font-size: 12px; min-height: 17px; }
#msg:not(.err) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.contents { display: contents; }
#ran:empty { display: none; }
#ran { padding: var(--space-12) var(--space-24) 0; }
#ran .sfa-banner { flex-wrap: wrap; }
#ran code { overflow-wrap: anywhere; }
.pbar { height: 6px; border-radius: var(--radius-pill); background: var(--chip-bg); overflow: hidden; }
.pbar > div { height: 100%; background: var(--ink-2); }
#diff { width: min(960px, calc(100% - 2 * var(--space-16))); }
#diff .sfa-dialog__body { display: flex; flex-direction: column; gap: var(--space-10); min-width: 0; }
.files { max-height: 220px; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius-8); }
.patch { margin: 0; max-height: 50vh; overflow: auto; padding: var(--space-8) var(--space-10); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--radius-8); font-family: var(--font-mono); font-size: 11.5px; line-height: 1.45; white-space: pre; }
.patch .pa { color: var(--ok); }
.patch .pd { color: var(--fail); }
.patch .ph { color: var(--muted); }
.patch .pf { font-weight: 600; }
@media (max-width: 640px) { .wshead { padding-left: var(--space-16); padding-right: var(--space-16); } .wshead .sfa-tabs { margin: 0 calc(-1 * var(--space-16)); } #ws-buttons { flex-basis: 100%; min-height: 70px; } #ran { padding-left: var(--space-16); padding-right: var(--space-16); } }
`;

const head = (tab: string): string => `
<div class="wshead">
  <div class="crumb">
    <a data-go="/" href="/">Workspaces</a><span class="muted" aria-hidden="true">/</span>
    <h1 id="ws-id"></h1>
    <span id="ws-state"></span>
    <span class="mono small" id="ws-ports"></span>
    <span class="grow"></span>
    <div class="row" id="ws-buttons"><span class="contents" id="ws-open"></span><div class="sfa-menu-anchor" id="apps-wrap" hidden><button type="button" class="sfa-btn" id="apps-btn" aria-expanded="false" aria-controls="apps-menu">Apps <svg class="sfa-menu__caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"></path></svg></button><div class="sfa-menu sfa-menu--end" id="apps-menu" hidden></div></div><span class="contents" id="ws-life"></span></div>
  </div>
  <span id="msg" role="status"></span>
  <nav class="sfa-tabs" aria-label="Workspace">
    <a class="sfa-tabs__tab" id="tab-overview"${tab === 'overview' ? ' aria-current="page"' : ''}>Overview</a>
    <a class="sfa-tabs__tab" id="tab-services"${tab === 'services' ? ' aria-current="page"' : ''}>Services</a>
    <a class="sfa-tabs__tab" id="tab-logs" href="#" hidden>Logs ↗</a>
    <a class="sfa-tabs__tab" id="tab-sessions">Sessions</a>
  </nav>
</div>
<div id="ran" role="status"></div>`;

const headScript = (tab: string): string => `
${wsActions}
const TAB = '${tab}';
const ID = decodeURIComponent(location.pathname.split('/')[2] || '');
let row = null, detail = null, chosen = null, gone = false, lastKey = '', busy = '', seq = 0;
document.title = ID + ' · stackfork';
$('ws-id').textContent = ID;
$('tab-overview').href = go('/ws/' + encodeURIComponent(ID));
$('tab-services').href = go('/ws/' + encodeURIComponent(ID) + '/services');
$('tab-sessions').href = go('/sessions?ws=' + encodeURIComponent(ID));
READY.then(() => { $('tab-sessions').hidden = !moduleOn('sessions'); });
function redraw() { renderHead(); renderBody(); }
function renderHead() {
  for (const x of document.querySelectorAll('.sfa-tabs, main, #bar')) x.hidden = gone;
  const job = running[ID];
  if (job) say('● ' + job.label + ' ' + job.line);
  const on = !!row && row.state === 'running', apps = on ? row.apps.filter((a) => safeUrl(a.url)) : [];
  $('apps-wrap').hidden = !apps.length;
  if (!apps.length) toggleMenu($('apps-btn'), $('apps-menu'), false);
  fill($('apps-menu'), apps.map((a) => el('a', { className: 'sfa-menu__item', href: a.url, target: '_blank', rel: 'noopener', 'data-key': 'app-' + a.service },
    el('span', { className: 'sfa-menu__text' }, el('span', { className: 'sfa-menu__label sfa-menu__label--mono', textContent: a.service }), el('span', { className: 'sfa-menu__desc sfa-menu__desc--mono', textContent: a.url })))),
    apps.length ? [el('hr', { className: 'sfa-menu__sep', 'aria-hidden': 'true' }), el('p', { className: 'sfa-menu__note' }, 'Same as ', code('sfk open ' + ID + ' --app <service>'))] : null);
  if (!row) { fill($('ws-state')); fill($('ws-ports')); fill($('ws-open')); fill($('ws-life')); return; }
  fill($('ws-state'), el('span', { className: 'sfa-state sfa-state--' + (on ? 'running' : 'stopped'), textContent: row.state }));
  $('ws-ports').textContent = row.portStart ? 'ports ' + row.portStart + '-' + row.portEnd : '';
  const life = lifeButtons(ID, row.state, redraw, loadWs);
  if (busy) for (const b of life) b.disabled = true;
  fill($('ws-open'), codeOn() ? runBtn('Open VS Code', ['open', ID, '--code']) : null, moduleOn('sessions') ? runBtn('Open Claude', ['open', ID, '--claude'], 'sfa-btn--strong') : null,
    on ? runBtn('Dashboard', ['open', ID, '--dashboard']) : null);
  fill($('ws-life'), life);
  const logs = $('tab-logs');
  logs.hidden = !on;
  logs.onclick = (e) => { e.preventDefault(); action(['open', ID, '--dashboard']); };
  logs.title = 'Logs live in the Aspire dashboard: sfk open ' + ID + ' --dashboard';
}
// The row from sfk ls; the resources from sfk ls <id>, which only a running stack has. Only the latest read lands.
async function loadWs() {
  const n = ++seq;
  try {
    const all = await sfk(ID === 'main' && stackName ? ['ls', '--stack', stackName] : ['ls']);
    if (n !== seq) return;
    row = all.find((r) => r.id === ID) || null;
    gone = !row;
    const d = row && row.state === 'running' ? await sfk(['ls', ID]).catch((e) => (e.code === 'not-running' ? null : Promise.reject(e))) : null;
    // A stopped stack's saved choices, for the Services tab: what its next start uses.
    const t = TAB === 'services' && row && row.state !== 'running' && moduleOn('targets') ? await sfk(['targets', ID]).catch((e) => ({ error: e.message })) : null;
    if (n !== seq) return;
    detail = d;
    chosen = t;
    loadSaid(gone ? new Error('No workspace ' + ID + ' (sfk ls lists them).') : null);
  } catch (e) { if (n !== seq) return; loadSaid(e); }
  const key = JSON.stringify([gone, row, detail, chosen, running[ID] || null]);
  if (key === lastKey) return;
  lastKey = key;
  redraw();
}
READY.then(() => { every(loadWs); resumeJobs(redraw, loadWs, ID); });
function codeOn() { return ID !== 'main' && !!(SETTINGS && SETTINGS.open && SETTINGS.open.code); }
// A button's command; once it worked, the Runs line under the head names it until Dismiss or the next one.
function runBtn(label, argv, cls, aria) {
  const b = el('button', { type: 'button', className: 'sfa-btn ' + (cls || ''), textContent: label, title: 'sfk ' + argv.join(' '), 'aria-label': aria });
  b.addEventListener('click', async () => {
    fill($('ran'));
    const d = await action(argv, { button: b, ok: '' });
    if (d !== undefined) ran(d && Array.isArray(d.opened) && d.opened.length ? 'Opened ' + d.opened.map((x) => x.target).join(', ') + '.' : '', 'sfk ' + argv.join(' '));
  });
  return b;
}
function ran(text, cmd, extra) {
  const x = el('button', { type: 'button', className: 'sfa-btn sfa-btn--small', textContent: 'Dismiss' });
  x.addEventListener('click', () => fill($('ran')));
  fill($('ran'), el('div', { className: 'sfa-banner sfa-banner--ok sfa-banner--compact' }, el('p', {}, text ? text + ' ' : '', 'Runs ', code(cmd)), x, extra));
}
$('apps-btn').addEventListener('click', () => toggleMenu($('apps-btn'), $('apps-menu')));
$('apps-menu').addEventListener('click', (e) => { if (e.target.closest('a')) toggleMenu($('apps-btn'), $('apps-menu'), false); });
document.addEventListener('click', (e) => { if (!e.target.closest('#apps-wrap')) toggleMenu($('apps-btn'), $('apps-menu'), false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('apps-menu').hidden) { toggleMenu($('apps-btn'), $('apps-menu'), false); $('apps-btn').focus(); } });
$('apps-wrap').addEventListener('focusout', (e) => { if (!e.currentTarget.contains(e.relatedTarget)) toggleMenu($('apps-btn'), $('apps-menu'), false); });
`;

export const overview: Page = {
  title: 'Workspace',
  nav: 'workspaces',
  css,
  body: `${head('overview')}
<main>
  <div class="grid3">
    <section class="panel" aria-labelledby="apps-h"><header><h2 id="apps-h">Apps</h2><span class="meta">services with a home page, on this workspace's ports</span></header><div id="apps" style="display: flex; flex-direction: column; gap: var(--space-8)"></div><p class="foot" id="apps-foot"></p></section>
    <section class="panel" aria-labelledby="dash-h"><header><h2 id="dash-h">Aspire dashboard</h2></header><p id="dash-text" style="color: var(--ink-2)"></p><div id="dash-btn"></div><p class="foot" id="dash-foot"></p></section>
    <section class="panel" aria-labelledby="ports-h"><header><h2 id="ports-h">Port window</h2><span class="grow"></span><span class="meta" id="ports-used"></span></header><span class="big" id="range"></span><div class="pbar" aria-hidden="true" id="ports-bar" hidden><div></div></div><div class="portmap" id="portmap"></div><p class="foot" id="ports-foot">Windows come from the port pool in <code>~/.stackfork/config.json</code>, one per workspace. <code>sfk rm</code> frees it.</p></section>
  </div>
  <section class="panel" id="targets-panel" aria-labelledby="targets-h" hidden><header><h2 id="targets-h">Targets</h2><span class="meta" id="targets-meta"></span></header><ul class="sfa-tiles" id="targets"></ul><p class="foot">A target is where a service's dependency points: local, dev, stage. The Services tab shows each one.</p></section>
  <section class="table-box" aria-labelledby="repos-h">
    <div class="row" style="padding: var(--space-12) var(--space-16)"><h2 id="repos-h" style="font-size: 15px; font-weight: 700">Repos</h2><span class="meta" id="repos-meta">git worktrees; each starts detached at origin/&lt;base&gt; and gets a branch on the first edit</span><span class="grow"></span><span class="mono small" id="root"></span></div>
    <div class="wrapx"><table class="list" style="min-width: 1000px"><thead><tr><th>Repo</th><th>Branch</th><th>vs base</th><th>Changed</th><th>Last commit</th><th style="text-align: right">Open</th></tr></thead><tbody id="repos"></tbody></table></div>
    <p class="small" id="repos-foot" style="padding: var(--space-10) var(--space-16)"></p>
  </section>
</main>
<dialog class="sfa-dialog" id="diff" aria-labelledby="diff-h" aria-describedby="diff-sub">
  <form method="dialog">
    <div class="sfa-dialog__head"><h2 class="sfa-dialog__title" id="diff-h"></h2><p class="sfa-dialog__sub" id="diff-sub"></p></div>
    <div class="sfa-dialog__body" id="diff-body"></div>
    <div class="sfa-dialog__foot">
      <p class="sfa-effects__foot" id="diff-cmd"></p>
      <div class="sfa-dialog__actions end"><button value="close" class="sfa-btn" autofocus>Close</button></div>
    </div>
  </form>
</dialog>`,
  script: `${headScript('overview')}
if (ID === 'main') {
  $('ports-foot').textContent = 'main runs on the usual ports, outside the port pool.';
  $('repos-meta').textContent = 'the main checkout of each repo';
}
function renderBody() {
  if (!row) return;
  if (!reposAt) loadRepos();
  const on = row.state === 'running';
  const res = detail ? detail.resources : [];
  const stateOf = (svc) => { const r = res.find((x) => x.name === svc); return r ? r.state : null; };
  fill($('apps'), row.apps.length ? row.apps.map((a) => {
    const st = stateOf(a.service);
    return el('div', { className: 'app' },
      el('span', { className: 'sfa-dot sfa-dot--' + (on && st === 'Running' ? 'ok' : 'idle'), 'aria-hidden': 'true' }),
      el('div', {}, el('span', {}, el('span', { className: 'mono', style: 'font-weight: 600', textContent: a.service }), ' ', el('span', { className: 'small', textContent: on ? (st || 'not started').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase() : 'stopped' })), el('span', { className: 'mono', textContent: a.url })),
      on && st === 'Running' ? ext(a.url, 'Open', 'sfa-btn') : null);
  }) : el('p', { className: 'muted', textContent: 'No service of the stack has "home" in services.jsonc.' }));
  fill($('apps-foot'), on ? ['Same as ', code('sfk open ' + ID + ' --app <service>')] : 'Up the workspace to open its apps.');
  const n = res.filter((r) => r.type !== 'Group').length;
  $('dash-text').textContent = on ? 'Resources, console logs, traces and metrics of ' + (n ? 'the ' + plural(n, 'service') : 'every service') + ' in this workspace.' : ID + ' is stopped. The dashboard starts with its stack.';
  fill($('dash-btn'), on ? runBtn('Open dashboard', ['open', ID, '--dashboard'], 'sfa-btn--primary') : null);
  fill($('dash-foot'), on ? ['The link carries a fresh login token, so it never shows here. Same as ', code('sfk open ' + ID + ' --dashboard')] : ['Use Up above. Same as ', code('sfk up ' + ID)]);
  $('range').textContent = row.portStart ? row.portStart + '-' + row.portEnd : 'usual ports';
  const portOf = (u) => { const m = /:(\\d+)/.exec(String(u).replace(/^[a-z]+:[/][/]/, '')); return m ? Number(m[1]) : null; };
  const ports = [];
  for (const r of res) for (const u of r.urls) { const p = portOf(u.url); if (p) ports.push([p, r.name]); }
  // Only the dashboard's port: its URL carries a login token.
  const dp = row.dashboardUrl ? portOf(row.dashboardUrl) : null;
  if (dp) ports.push([dp, 'dashboard']);
  ports.sort((a, b) => a[0] - b[0]);
  const uniq = [...new Map(ports.map((p) => [p[0], p])).values()];
  const size = row.portStart ? row.portEnd - row.portStart + 1 : 0, used = uniq.filter(([p]) => p >= row.portStart && p <= row.portEnd).length;
  $('ports-used').textContent = on && size ? used + ' of ' + size + ' used' : '';
  $('ports-bar').hidden = !(on && size);
  $('ports-bar').firstElementChild.style.width = (size ? Math.min(100, used * 100 / size) : 0) + '%';
  fill($('portmap'), on ? uniq.map(([p, n]) => el('span', { textContent: p }, el('span', { textContent: n })))
    : el('span', { className: 'small', style: 'font-family: var(--font-sans); grid-column: 1 / -1', textContent: 'Which service has which port shows while the stack runs.' }));
  const counts = {};
  for (const r of res) for (const v of Object.values(r.targets || {})) { const t = v.replace(/ \\(unavailable\\)$/, ''); counts[t] = (counts[t] || 0) + 1; }
  const kinds = Object.keys(counts);
  $('targets-panel').hidden = !moduleOn('targets') || !kinds.length;
  $('targets-meta').textContent = 'where the services of ' + ID + ' point, from sfk ls ' + ID;
  fill($('targets'), kinds.map((k) => el('li', { className: 'sfa-tile' }, el('span', { className: 'sfa-tile__count', textContent: counts[k] }),
    el('span', {}, el('span', { className: 'sfa-tag sfa-tag--' + (['local', 'dev', 'stage'].includes(k) ? k : 'other'), textContent: k })))));
  $('root').textContent = tilde(row.root || '');
}
// sfk ls --git runs git in every repo of the stack, so it reads once the row names the stack, then on focus (at most every 5 s) and every 30 s, not with the 5 s poll.
let repos, reposErr = null, reposAt = 0, reposBusy = false;
async function loadRepos() {
  if (reposBusy || DEAD || document.hidden || (ID !== 'main' && !row) || Date.now() - reposAt < 5000) return;
  reposBusy = true;
  const st = ID === 'main' ? stackName : row.stack;
  try {
    const all = await sfk(st ? ['ls', '--git', '--stack', st] : ['ls', '--git']);
    const r = all.find((x) => x.id === ID);
    repos = r ? r.repos : null;
    reposErr = null;
  } catch (e) { reposErr = e.message; }
  reposAt = Date.now();
  reposBusy = false;
  renderRepos();
}
function renderRepos() {
  const td = (text, cls) => el('td', { className: cls || '', style: 'white-space: nowrap', textContent: text });
  const one = (text) => el('tr', {}, el('td', { colSpan: 6, className: 'muted', textContent: text }));
  fill($('repos'), repos === undefined ? one(reposErr ? 'Could not read the repos.' : 'Reading the repos…')
    : repos === null ? one('No repos to read: ' + ID + ' is not a workspace of a registered stack.')
    : !repos.length ? one('No repos: ' + ID + ' has no workspace.json.')
    : repos.map((g) => {
      if (g.error) return el('tr', { 'data-key': 'repo-' + g.folder }, td(g.folder, 'mono'), el('td', { colSpan: 5, className: 'err', textContent: g.error === 'missing' ? 'The folder is missing: ' + tilde(g.path) : g.error }));
      const head = g.branch === null ? 'detached at origin/' + g.base : g.branch;
      const fresh = g.branch === null && !g.changed && !g.ahead;
      const ab = g.ahead === null || g.behind === null ? 'unknown' : g.ahead + ' ahead · ' + g.behind + ' behind';
      const c = g.lastCommit;
      return el('tr', { 'data-key': 'repo-' + g.folder },
        td(g.folder, 'mono'),
        el('td', {}, el('div', { className: 'mono', style: 'font-size: 12px', textContent: head }), fresh ? el('div', { className: 'small', textContent: 'no edits yet' }) : null),
        el('td', {}, el('div', { textContent: ab }), el('div', { className: 'small' }, el('span', { className: 'mono', textContent: 'vs origin/' + g.base }), g.fetchedAt ? ' · fetched ' + ago(g.fetchedAt) : ' · never fetched')),
        el('td', {}, el('div', { className: g.changed ? 'warnt' : 'muted', style: g.changed ? 'font-weight: 600' : '', textContent: g.changed ? plural(g.changed, 'file') : 'clean' }),
          g.unpushed === null ? el('div', { className: 'small warnt', textContent: 'unpushed not known' }) : g.unpushed ? el('div', { className: 'small', textContent: g.unpushed + ' not pushed' }) : null),
        el('td', {}, c ? el('div', { className: 'row', style: 'flex-wrap: nowrap; align-items: baseline' },
          el('span', { className: 'mono small', style: 'white-space: nowrap', textContent: c.sha }),
          el('span', { style: 'color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0', title: c.subject, textContent: c.subject }),
          el('span', { className: 'small', style: 'white-space: nowrap', textContent: ago(c.at) })) : el('span', { className: 'muted', textContent: 'no commit' })),
        el('td', {}, el('div', { className: 'row', style: 'flex-wrap: nowrap; justify-content: flex-end; gap: var(--space-6)' },
          codeOn() ? runBtn('VS Code', ['open', ID, '--code', g.folder], 'sfa-btn--small', 'Open ' + g.folder + ' in VS Code') : null, diffBtn(g))));
    }));
  fill($('repos-foot'), reposErr ? el('span', { className: 'err', textContent: 'sfk ls --git failed: ' + reposErr }) : reposAt ? ['Read at ' + clock(new Date(reposAt)) + '; again on focus and every 30 s. Same as ', code('sfk ls --git')] : null);
}
function diffArgv(g) { return ID === 'main' && stackName ? ['ls', 'main', '--diff', g.folder, '--stack', stackName] : ['ls', ID, '--diff', g.folder]; }
// Nothing to diff: no commit ahead of the base and a clean tree.
function diffBtn(g) {
  const b = el('button', { type: 'button', className: 'sfa-btn sfa-btn--small', textContent: 'Diff', 'aria-label': 'Diff ' + g.folder + ' against origin/' + g.base,
    title: 'sfk ' + diffArgv(g).join(' '), disabled: g.ahead === 0 && !g.changed });
  b.addEventListener('click', () => showDiff(g));
  return b;
}
let diffSeq = 0;
async function showDiff(g) {
  const d = $('diff'), n = ++diffSeq;
  $('diff-h').textContent = 'Diff of ' + g.folder;
  $('diff-sub').textContent = 'Against origin/' + g.base + ', with uncommitted and untracked files.';
  fill($('diff-body'), el('p', { className: 'small', role: 'status', textContent: 'Reading the diff…' }));
  const argv = diffArgv(g);
  fill($('diff-cmd'), 'Same as ', code('sfk ' + argv.join(' ')));
  const m = focusMark(document.body);
  d.addEventListener('close', () => {
    if (d.contains(document.activeElement)) document.activeElement.blur();
    focusBack(m, document.body);
  }, { once: true });
  d.showModal();
  let body;
  try { body = diffView(await sfk(argv)); } catch (e) { body = el('p', { className: 'err', role: 'alert', textContent: 'sfk ' + argv.join(' ') + ': ' + e.message }); }
  if (n === diffSeq && d.open) fill($('diff-body'), body);
}
function diffView(x) {
  if (!x.files.length) return el('p', { className: 'muted', textContent: 'No changes against origin/' + x.base + '.' });
  const word = { A: 'added', M: 'changed', D: 'deleted', T: 'type changed', '?': 'untracked' };
  const th = (t, s) => el('th', { textContent: t, style: s || '' });
  return [
    el('p', { className: 'small' }, plural(x.files.length, 'file') + ' since the merge base ', el('span', { className: 'mono', textContent: String(x.mergeBase).slice(0, 9) }), ' with origin/' + x.base + '. ', el('span', { className: 'mono', textContent: tilde(x.path) })),
    el('div', { className: 'files', tabIndex: 0, role: 'region', 'aria-label': 'Changed files' }, el('table', { className: 'list' },
      el('thead', {}, el('tr', {}, th('File'), th('Status'), th('Added', 'text-align: right'), th('Removed', 'text-align: right'))),
      el('tbody', {}, x.files.map((f) => el('tr', {}, el('td', { className: 'mono', textContent: f.path }), el('td', { textContent: word[f.status] || f.status }),
        el('td', { className: 'mono okt', style: 'text-align: right', textContent: f.added === null ? '' : '+' + f.added }),
        el('td', { className: 'mono err', style: 'text-align: right', textContent: f.removed === null ? '' : '-' + f.removed })))))),
    x.patch ? el('pre', { className: 'patch', tabIndex: 0, role: 'region', 'aria-label': 'Patch' }, x.patch.replace(/\\n$/, '').split('\\n').map((l) =>
      el('span', { className: /^(diff |index |\\+\\+\\+ |--- )/.test(l) ? 'pf' : l[0] === '+' ? 'pa' : l[0] === '-' ? 'pd' : l.startsWith('@@') ? 'ph' : '' }, l + '\\n'))) : null,
    x.truncated ? el('p', { className: 'small warnt', textContent: 'The patch is cut at 200,000 characters: git diff in that folder shows the rest.' }) : null,
    x.files.some((f) => f.status === '?') ? el('p', { className: 'small', textContent: 'Untracked files are listed but not in the patch.' }) : null];
}
renderRepos();
READY.then(() => {
  loadRepos();
  setInterval(loadRepos, 30000);
  addEventListener('focus', loadRepos);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - reposAt > 30000) loadRepos(); });
});
`,
};

export const services: Page = {
  title: 'Services',
  nav: 'workspaces',
  css: `${css}
.svcbar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8) var(--space-16); padding: var(--space-10) var(--space-24); background: var(--surface-2); border-bottom: 1px solid var(--line); font-size: 12.5px; }
.svcbar .row { gap: var(--space-8); }
.split { display: flex; flex-wrap: wrap; gap: var(--space-16); align-items: flex-start; }
.svclist { flex: 1 1 300px; max-width: 380px; background: var(--card); border: 1px solid var(--line); border-radius: var(--radius-10); padding: var(--space-8); display: flex; flex-direction: column; gap: var(--space-2); }
.svclist .grp { display: flex; align-items: baseline; gap: var(--space-8); padding: var(--space-8) var(--space-8) var(--space-4); font-size: 11.5px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.svclist .grp .cnt { font-size: 11px; font-weight: 400; text-transform: none; letter-spacing: 0; }
.svclist .sfa-option--row { display: grid; grid-template-columns: 8px minmax(0, 1fr) auto; align-items: center; gap: 2px var(--space-10); width: 100%; min-height: 44px; text-align: left; }
.svclist .name { font-family: var(--font-mono); font-size: 12.5px; overflow-wrap: anywhere; }
.svclist .sub2 { grid-column: 2 / 4; font-size: 11px; color: var(--muted); }
.svcdetail { flex: 999 1 420px; min-width: 0; display: flex; flex-direction: column; gap: var(--space-16); }
.kv { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: var(--space-6) var(--space-16); font-size: 12.5px; }
.kv > :nth-child(odd) { color: var(--muted); }
.dep { display: flex; flex-direction: column; gap: var(--space-6); padding: var(--space-10) 0; border-top: 1px solid var(--line); }
.dep-top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-6) var(--space-10); }
.dep-top > .mono { font-size: 13px; font-weight: 500; }
.depnote { padding-left: var(--space-12); border-left: 2px solid var(--line-2); font-size: 12px; color: var(--muted); }
.warnline { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8); font-size: 12px; color: var(--warn); }
@media (max-width: 640px) { .svcbar { padding-left: var(--space-16); padding-right: var(--space-16); } .svclist { max-width: none; } }
`,
  body: `${head('services')}
<div class="svcbar" id="bar"></div>
<main><div class="split"><nav class="svclist" aria-label="Services" id="svcs"></nav><section class="svcdetail" aria-label="Selected service" id="detail"></section></div></main>`,
  script: `${headScript('services')}
let pick = null, onlyBad = false, pv = null;
const RUN = 'Running';
function tone(r) { return isBad(r) ? 'down' : r.state !== RUN ? 'idle' : 'ok'; }
function healthWord(r) { return r.state !== RUN ? (r.state || 'not started').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase() : r.health ? r.health.toLowerCase() : r.healthPath ? 'checking' : 'no check'; }
function isBad(r) { return r.state === 'FailedToStart' || r.state === 'RuntimeUnhealthy' || (r.state === RUN && r.health === 'Unhealthy'); }
function svcs() { return detail ? detail.resources.filter((r) => r.type !== 'Group') : []; }
function notStarted(r) { return !r.state || r.state === 'NotStarted'; }
function canStart(r) { return r.commands ? r.commands.includes('start') : r.state !== RUN; }
function canStop(r) { return r.commands ? r.commands.includes('stop') : r.state === RUN; }
// Each dependency with its current target: the switch's, else the read-only one from the target.* property.
function deps(r) {
  const out = {};
  for (const [d, t] of Object.entries(r.targets || {})) out[d] = { current: t.replace(/ \\(unavailable\\)$/, '') || null, options: [], from: d, unavailable: / \\(unavailable\\)$/.test(t) };
  for (const [d, s] of Object.entries(r.switches || {})) out[d] = s;
  return out;
}
function bucket(t) { return t === 'local' ? 'local' : /^(az)?dev$|-dev$/.test(t) ? 'dev' : /^stage$|-stage$/.test(t) ? 'stage' : t; }
function pointsAt(r) {
  const c = {};
  for (const d of Object.values(deps(r))) if (d.current) { const b = bucket(d.current); c[b] = (c[b] || 0) + 1; }
  const rank = (x) => { const i = ['local', 'dev', 'stage'].indexOf(x); return i < 0 ? 3 : i; };
  const k = Object.keys(c).sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
  return k.length ? 'points at ' + k.map((x) => x + ' ' + c[x]).join(' · ') : 'no switches';
}
function tagKind(t) { const b = bucket(t); return ['local', 'dev', 'stage'].includes(b) ? b : 'other'; }
// The group is the top of a service's Parent chain (services.jsonc "group"); a lone service goes to Other.
function groupOf(r, all) {
  let g = r;
  for (let i = 0; g.parent && i < 20; i++) { const p = all.find((x) => x.name === g.parent); if (!p) return g.parent; g = p; }
  return g !== r || all.some((x) => x.parent === r.name) ? g.name : 'Other';
}
// A stopped stack's services, from sfk targets: each with its saved choice, else its default.
function savedSvcs() {
  const m = new Map();
  for (const u of chosen && chosen.uses ? chosen.uses : []) {
    if (!m.has(u.service)) m.set(u.service, { name: u.service, state: null, switches: {} });
    const cur = u.chosen || u.default;
    m.get(u.service).switches[u.dep] = { current: cur, options: u.targets, from: u.from, default: u.default, chosen: u.chosen, switched: cur !== u.default, unavailable: false };
  }
  return [...m.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
}
function setBusy(text) { busy = text; say(text); redraw(); }
// Runs work with the page busy; the controls come back after the next read, with the focus where it was.
async function hold(work) {
  const m = focusMark(document.body);
  try { await work(); } finally { await loadWs(); busy = ''; redraw(); focusBack(m, document.body); }
}
async function bulk(verb) {
  const list = svcs().filter(verb === 'start' ? canStart : canStop).map((r) => r.name).sort();
  if (!list.length || busy) return;
  const V = verb === 'start' ? 'Start' : 'Stop';
  const yes = await confirmDialog(V + ' ' + plural(list.length, 'service'), list.join(', '),
    verb === 'start' ? 'Starts them one at a time, each with the targets it points at now.' : 'Stops them one at a time. The AppHost of ' + ID + ' stays up; Down stops it as well.',
    'sfk aspire --ws ' + ID + ' resource <service> ' + verb, V + ' all', verb === 'stop');
  if (!yes) return;
  await hold(async () => {
    const failed = [];
    let i = 0;
    for (; i < list.length && row && row.state === 'running'; i++) {
      setBusy((verb === 'start' ? 'Starting ' : 'Stopping ') + (i + 1) + ' of ' + list.length + ': ' + list[i] + '…');
      try { await answer(['aspire', '--ws', ID, 'resource', list[i], verb]); } catch (e) { failed.push(list[i] + ' (' + e.message + ')'); }
    }
    const did = verb === 'start' ? 'Started ' : 'Stopped ', done = i - failed.length;
    tell($('msg'), done === list.length ? did + plural(list.length, 'service') + '.'
      : did + done + ' of ' + list.length + (failed.length ? '; failed: ' + failed.join(', ') : '') + (i < list.length ? '; ' + ID + ' stopped running, so the rest were not sent' : '') + '.', done < list.length);
  });
}
// A stopped stack or a service that never started gets the choice saved with sfk targets; a started one is switched live.
async function switchTo(r, dep, to) {
  if (busy) return;
  const s = r.switches[dep];
  if (!detail || notStarted(r)) return saveTarget(r, dep, s, to);
  const on = r.state === RUN, d = svcs().find((x) => x.name === s.from);
  let text = on ? 'Restarts ' + r.name + ', and only it; the rest of ' + ID + ' keeps running.' : 'Nothing restarts: ' + r.name + ' is not started, so the new target is used on its next start.';
  if (to === 'local' && d && canStart(d)) text += ' ' + d.name + ' is not running in ' + ID + ': ' + r.name + ' gets no answer from it until it starts.';
  const yes = await confirmDialog('Point ' + dep + ' of ' + r.name + ' at ' + to, dep + ': ' + (s.current || 'none') + ' → ' + to, text,
    'sfk aspire --ws ' + ID + ' resource ' + r.name + ' switch-' + dep + ' --value ' + to, 'Switch');
  if (!yes) return;
  await hold(async () => {
    setBusy('Switching ' + dep + ' of ' + r.name + ' to ' + to + '…');
    try {
      await answer(['aspire', '--ws', ID, 'resource', r.name, 'switch-' + dep, '--value', to]);
      tell($('msg'), on ? 'Restarting ' + r.name + ': ' + dep + ' now points at ' + to + '. Only ' + r.name + ' restarts.' : dep + ' now points at ' + to + '. ' + r.name + ' is not started: the new target is used on its next start.');
    } catch (e) {
      tell($('msg'), 'Could not point ' + dep + ' of ' + r.name + ' at ' + to + ': ' + e.message, true);
    }
  });
}
async function saveTarget(r, dep, s, to) {
  const up = !!detail, set = r.name + '.' + dep + '=' + (to === s.default ? '' : to);
  const yes = await confirmDialog('Point ' + dep + ' of ' + r.name + ' at ' + to, dep + ': ' + (s.current || 'none') + ' → ' + to + (to === s.default ? ', back to the default' : s.default ? ', default ' + s.default : ''),
    'Saves the choice for ' + ID + '. Nothing starts or restarts: ' + (up ? r.name + ' is not started, so it uses the new target on its next start.' : ID + ' is stopped, so ' + r.name + ' uses the new target on the next sfk up.'),
    'sfk targets ' + ID + ' ' + set, 'Save');
  if (!yes) return;
  await hold(async () => {
    setBusy('Saving ' + dep + ' of ' + r.name + ': ' + to + '…');
    try {
      const a = await answer(['targets', ID, set]);
      const w = a.exit ? a.lines.filter((l) => l.type === 'warning' && l.code === 'switch-failed').pop() : null;
      if (a.exit && !w) throw new Error('sfk targets failed (exit ' + a.exit + ').');
      tell($('msg'), w ? 'Saved, but not applied now: ' + w.message : dep + ' of ' + r.name + ' now points at ' + to + '. ' + (up ? 'It is used on its next start.' : 'It is used on the next start of ' + ID + '.'));
    } catch (e) {
      tell($('msg'), 'Could not point ' + dep + ' of ' + r.name + ' at ' + to + ': ' + e.message, true);
    }
  });
}
async function startDep(d) {
  if (busy) return;
  await hold(async () => {
    setBusy('Starting ' + d.name + '…');
    try {
      await answer(['aspire', '--ws', ID, 'resource', d.name, 'start']);
      tell($('msg'), 'Started ' + d.name + '.');
    } catch (e) {
      tell($('msg'), 'Could not start ' + d.name + ': ' + e.message, true);
    }
  });
}
// The head has an Up button too; this one has its own data-life, so focus comes back to it after its preview.
function panelUp() {
  const b = lifeButtons(ID, row.state, redraw, loadWs)[0];
  b.dataset.life = ID + ' up panel';
  return b;
}
function renderBody() {
  if (!row) return;
  if (row.state !== 'running' || !detail) {
    pv = null;
    const on = row.state === 'running';
    const saved = on ? [] : savedSvcs();
    fill($('bar'), el('span', { className: 'muted', textContent: on ? 'The stack runs, but its services could not be read.' : saved.length ? ID + ' is stopped. Targets picked here are saved and used on its next start.' : 'Services show while the stack runs.' }),
      saved.length ? [el('span', { className: 'grow' }), cli('sfk targets ' + ID)] : null);
    $('svcs').hidden = !saved.length;
    if (!saved.some((r) => r.name === pick)) pick = saved.length ? saved[0].name : null;
    fill($('svcs'), saved.length ? el('h3', { className: 'grp' }, el('span', { textContent: 'With dependencies' }), el('span', { className: 'cnt', textContent: 'stopped' })) : null, saved.map((r) => {
      const b = el('button', { type: 'button', className: 'sfa-option sfa-option--row', 'aria-current': String(r.name === pick), 'data-key': 'svc-' + r.name },
        el('span', { className: 'sfa-dot sfa-dot--idle', 'aria-hidden': 'true' }), el('span', { className: 'name', textContent: r.name }),
        el('span', { className: 'small', textContent: 'stopped' }), el('span', { className: 'sub2', textContent: pointsAt(r) }));
      b.addEventListener('click', () => { pick = r.name; renderBody(); });
      return b;
    }));
    const r = saved.find((x) => x.name === pick);
    fill($('detail'), el('section', { className: 'panel' }, el('h2', { textContent: on ? 'Services of ' + ID + ' could not be read' : ID + ' is stopped' }),
      el('p', { style: 'color: var(--ink-2)' }, on ? ['The page runs ', code('sfk ls ' + ID), ' again every 5 s.'] : 'Up the workspace to see its services, their health and URLs.' + (saved.length ? ' Where each service points can be set now.' : '')),
      on ? null : el('div', {}, panelUp())),
      !on && chosen && chosen.error ? el('section', { className: 'panel' }, el('h2', { textContent: 'Points at' }), el('p', { className: 'err', textContent: 'sfk targets ' + ID + ' failed: ' + chosen.error })) : null,
      r ? pointsPanel(r) : null);
    return;
  }
  $('svcs').hidden = false;
  const res = svcs();
  const up = res.filter((r) => r.state === RUN).length, bad = res.filter(isBad);
  if (!bad.length) onlyBad = false;
  const toStart = res.filter(canStart), toStop = res.filter(canStop);
  const pill = bad.length ? el('button', { type: 'button', className: 'sfa-btn sfa-btn--small sfa-btn--danger sfa-btn--pill', 'aria-pressed': String(onlyBad), title: onlyBad ? 'Show every service' : 'Show only the unhealthy ones' },
    el('span', { className: 'sfa-dot sfa-dot--down', 'aria-hidden': 'true' }), ' ' + bad.length + ' unhealthy · ' + bad.map((r) => r.name).join(', ')) : null;
  if (pill) pill.addEventListener('click', () => { onlyBad = !onlyBad; if (onlyBad) pick = null; renderBody(); });
  const all = (verb, list) => {
    const b = el('button', { type: 'button', className: 'sfa-btn', textContent: verb === 'start' ? 'Start all' : 'Stop all', disabled: !!busy || !list.length,
      title: 'sfk aspire --ws ' + ID + ' resource <service> ' + verb + ', for each of the ' + list.length });
    b.addEventListener('click', () => bulk(verb));
    return b;
  };
  fill($('bar'), el('span', {}, el('span', { className: 'sfa-dot sfa-dot--ok', 'aria-hidden': 'true' }), ' ', el('strong', { textContent: up }), ' running of ' + res.length),
    pill,
    el('span', {}, el('span', { className: 'sfa-dot sfa-dot--idle', 'aria-hidden': 'true' }), ' ' + res.filter((r) => !r.state || r.state === 'NotStarted').length + ' not started'),
    el('span', { className: 'muted', textContent: 'Services don’t start on their own: start the ones the task needs.' }),
    el('span', { className: 'grow' }), cli('sfk ls ' + ID),
    el('span', { className: 'row' }, all('start', toStart), all('stop', toStop)));
  const groups = new Map();
  for (const r of res) { const g = groupOf(r, detail.resources); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
  const names = [...groups.keys()].sort((a, b) => (a === 'Other') - (b === 'Other') || (a < b ? -1 : 1));
  const shown = names.map((g) => {
    const m = groups.get(g);
    m.sort((a, b) => (b.name === g) - (a.name === g) || (a.name < b.name ? -1 : 1));
    return [g, m, m.filter((r) => !onlyBad || isBad(r) || r.name === pick)];
  }).filter(([, , v]) => v.length);
  const order = shown.flatMap(([, , v]) => v);
  if (!order.some((r) => r.name === pick)) pick = order.length ? order[0].name : null;
  fill($('svcs'), shown.map(([g, m, v]) => [
    el('h3', { className: 'grp', 'data-key': 'grp-' + g }, el('span', { textContent: g }), el('span', { className: 'cnt', textContent: m.filter((r) => r.state === RUN).length + ' of ' + m.length + ' running' })),
    v.map((r) => {
      const b = el('button', { type: 'button', className: 'sfa-option sfa-option--row', 'aria-current': String(r.name === pick), 'data-key': 'svc-' + r.name },
        el('span', { className: 'sfa-dot sfa-dot--' + tone(r), 'aria-hidden': 'true' }), el('span', { className: 'name', textContent: r.name }),
        el('span', { className: 'small' + (isBad(r) ? ' err' : ''), textContent: healthWord(r) }), el('span', { className: 'sub2', textContent: pointsAt(r) }));
      b.addEventListener('click', () => { pick = r.name; renderBody(); });
      return b;
    })]));
  const r = res.find((x) => x.name === pick);
  if (!r) { fill($('detail'), el('p', { className: 'empty', textContent: 'This workspace has no services.' })); return; }
  if (pv && pv.svc !== r.name) pv = null;
  const on = r.state === RUN;
  const can = (cmd) => (cmd === 'start' ? canStart(r) : cmd === 'stop' ? canStop(r) : !r.commands || r.commands.includes(cmd));
  const act = (label, cmd, cls) => {
    const b = el('button', { type: 'button', className: 'sfa-btn ' + (cls || ''), textContent: label, disabled: !!busy || !can(cmd), 'aria-expanded': String(!!pv && pv.verb === cmd),
      'data-key': 'act-' + cmd, title: 'Shows what ' + cmdOf(r.name, cmd) + ' will do' });
    b.addEventListener('click', () => { pv = pv && pv.verb === cmd ? null : { svc: r.name, verb: cmd, skip: {}, focus: true }; renderBody(); });
    return b;
  };
  const logs = (label, cls) => runBtn(label, ['open', ID, '--logs', r.name], cls);
  const app = on ? row.apps.find((a) => a.service === r.name) : null;
  const since = r.startedAt ? ' Started at ' + clock(new Date(r.startedAt)) + '.' : '';
  fill($('detail'),
    el('section', { className: 'panel' },
      el('div', { className: 'row' }, el('h2', { className: 'mono', textContent: r.name }),
        el('span', { className: 'sfa-state sfa-state--' + (on ? 'running' : 'stopped') }, el('span', { className: 'sfa-dot sfa-dot--' + tone(r), 'aria-hidden': 'true' }), on ? 'running' : healthWord(r)),
        on && r.health ? el('span', { className: 'sfa-tag sfa-tag--' + (r.health === 'Healthy' ? 'done' : 'fail'), textContent: r.health.toLowerCase() }) : null,
        el('span', { className: 'grow' }),
        app ? ext(app.url, 'Open app', 'sfa-btn') : null,
        on ? act('Restart', 'restart') : act('Start', 'start', 'sfa-btn--primary'), on || canStop(r) ? act('Stop', 'stop') : null, logs('Logs')),
      isBad(r) ? el('div', { className: 'sfa-banner sfa-banner--fail sfa-banner--compact', role: 'status' },
        el('p', { textContent: on ? r.name + ' is unhealthy: ' + (r.healthReason || 'its health check fails') + '.' + since : r.name + ': ' + healthWord(r) + '.' }), logs('Read its logs', 'sfa-btn--small')) : null,
      preview(r),
      el('div', { className: 'kv' },
        el('span', { textContent: 'URLs' }), el('span', {}, urlLine(r, on)),
        el('span', { textContent: 'Repo' }), el('span', { className: r.repo ? 'mono' : 'muted', textContent: r.repo || 'not a repo service' }),
        el('span', { textContent: 'Health check' }), el('span', { className: r.healthPath ? 'mono' : 'muted', textContent: r.healthPath || 'none: judge from its logs' }),
        el('span', { textContent: 'State' }), el('span', { className: 'mono', textContent: r.state + (r.health ? ' · ' + r.health : '') })),
      el('p', { className: 'small' }, 'Start, Stop and Restart show what they do first, then run ', code(cmdOf(r.name, '<start|stop|restart>')), '; Logs opens its console logs in the dashboard: ', code('sfk open ' + ID + ' --logs ' + r.name), '.')),
    moduleOn('targets') ? [pointsPanel(r), usedByPanel(r)] : null);
  if (pv && pv.focus) { pv.focus = false; const p = $('detail').querySelector('[data-key="pv"]'); if (p) p.focus(); }
}
function cmdOf(svc, verb) { return 'sfk aspire --ws ' + ID + ' resource ' + svc + ' ' + verb; }
// tcp has no link; an http URL of a service that is not running is where it will listen.
function urlLine(r, on) {
  if (!r.urls.length) return el('span', { className: 'muted', textContent: 'no endpoint' });
  return r.urls.map((u, i) => [i ? ' · ' : '', !safeUrl(u.url) ? el('span', { className: 'mono', textContent: u.url.replace(/^([a-z]+):[/][/]/, '$1 ') })
    : on ? ext(u.url, u.url, 'mono') : el('span', {}, el('span', { className: 'muted', textContent: 'will listen on ' }), el('span', { className: 'mono', textContent: u.url }))]);
}
// The services that point at r with a local target and run now: they lose it while it is down.
function localUsers(r) {
  return [...new Set((r.usedBy || []).filter((u) => { const x = svcs().find((y) => y.name === u.service); const t = x && deps(x)[u.dep]; return x && x.state === RUN && t && t.current === 'local'; }).map((u) => u.service))];
}
// The services r points at with a local target that are not running.
function downDeps(r) {
  return [...new Set(Object.values(deps(r)).filter((s) => s.current === 'local').map((s) => svcs().find((x) => x.name === s.from))
    .filter((d) => d && d.name !== r.name && d.state !== RUN && canStart(d)).map((d) => d.name))];
}
function preview(r) {
  if (!pv) return null;
  const verb = pv.verb, c = cmdOf(r.name, verb);
  const ds = verb === 'stop' ? [] : downDeps(r), users = verb === 'start' ? [] : localUsers(r);
  const also = ds.filter((d) => !pv.skip[d]), left = ds.filter((d) => pv.skip[d]);
  const what = verb === 'restart' ? 'restarts ' + r.name + ' with the targets below; the rest of ' + ID + ' keeps running'
    : verb === 'stop' ? 'stops ' + r.name + '; its targets stay as they are for the next start' : 'starts ' + r.name + ' with the targets below';
  const warn = [ds.length ? ds.join(', ') + (ds.length === 1 ? ' is' : ' are') + ' not running in ' + ID + ', and ' + r.name + ' points at ' + (ds.length === 1 ? 'it' : 'them') + ' (local): no answer until ' + (ds.length === 1 ? 'it starts.' : 'they start.') : '',
    users.length ? users.join(', ') + (users.length === 1 ? ' points' : ' point') + ' at ' + r.name + ' (local): calls to it fail ' + (verb === 'stop' ? 'until it starts again.' : 'while it restarts.') : ''].filter(Boolean).join(' ');
  const close = () => { pv = null; renderBody(); const b = $('detail').querySelector('[data-key="act-' + verb + '"]'); if (b) b.focus(); };
  const cancel = el('button', { type: 'button', className: 'sfa-btn', textContent: 'Cancel' });
  cancel.addEventListener('click', close);
  const ok = el('button', { type: 'button', className: 'sfa-btn sfa-btn--primary', textContent: 'Run', 'aria-label': 'Run ' + c, disabled: !!busy || !(verb === 'start' ? canStart(r) : verb === 'stop' ? canStop(r) : !r.commands || r.commands.includes(verb)) });
  ok.addEventListener('click', () => runPv(r, verb, also, left));
  const box = el('div', { className: 'sfa-effects', role: 'group', 'aria-labelledby': 'pv-h', tabIndex: -1, 'data-key': 'pv',
    style: 'padding: var(--space-10) var(--space-12); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--radius-8)' },
    el('div', { className: 'sfa-effects__head' }, el('h3', { className: 'sfa-effects__title', id: 'pv-h', textContent: (verb === 'restart' ? 'Restart ' : verb === 'stop' ? 'Stop ' : 'Start ') + r.name }),
      el('span', { className: 'sfa-effects__hint', textContent: 'Preview: nothing has run yet.' })),
    el('ol', { className: 'sfa-effects__list' }, also.map((d) => fxRow('sfk', 'sfk', 'starts ' + d + ' first', cmdOf(d, 'start'))), fxRow(verb === 'restart' ? 'restart' : 'sfk', verb === 'restart' ? '' : 'sfk', what, c)),
    warn ? el('div', { className: 'sfa-banner sfa-banner--warn' }, el('p', { textContent: warn }), ds.map((d) => {
      const i = el('input', { type: 'checkbox', id: 'also-' + d, checked: !pv.skip[d], disabled: !!busy });
      i.addEventListener('change', () => { pv.skip[d] = !i.checked; renderBody(); });
      return el('label', { className: 'sfa-check' }, i, el('span', { className: 'sfa-check__label' }, el('span', {}, 'Also start ', code(d))));
    })) : null,
    el('div', { style: 'display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-6) var(--space-8); padding-top: var(--space-8); border-top: 1px solid var(--line-2)' },
      el('p', { className: 'sfa-effects__foot', style: 'flex: 1 1 280px; min-width: 0' }, 'Same as ', code(c)), cancel, ok));
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
  return box;
}
// The checked dependencies start first, one at a time; a failure stops the rest.
async function runPv(r, verb, also, left) {
  if (busy) return;
  pv = null;
  renderBody();
  const o = $('detail').querySelector('[data-key="act-' + verb + '"]');
  if (o) o.focus();
  const DONE = { start: 'Started ' + r.name + '.', stop: 'Stopped ' + r.name + '. Its targets stay as they are for the next start.', restart: 'Restarted ' + r.name + '.' };
  await hold(async () => {
    let now = r.name, v = verb;
    try {
      for (const d of also) { now = d; v = 'start'; setBusy('Starting ' + d + '…'); await answer(['aspire', '--ws', ID, 'resource', d, 'start']); }
      now = r.name; v = verb;
      setBusy((verb === 'start' ? 'Starting ' : verb === 'stop' ? 'Stopping ' : 'Restarting ') + r.name + '…');
      await answer(['aspire', '--ws', ID, 'resource', r.name, verb]);
      say('');
      let extra = null;
      if (left.length) {
        const s = el('button', { type: 'button', className: 'sfa-btn sfa-btn--small', textContent: 'Start ' + left[0] });
        s.addEventListener('click', () => { pick = left[0]; pv = { svc: left[0], verb: 'start', skip: {}, focus: true }; renderBody(); });
        extra = el('div', { className: 'warnline', style: 'flex-basis: 100%' }, el('span', { textContent: left.join(', ') + (left.length === 1 ? ' is' : ' are') + ' not running in ' + ID + ': start ' + (left.length === 1 ? 'it' : 'them') + ' too, nothing starts on its own.' }), s);
      }
      ran((also.length ? 'Started ' + also.join(', ') + ' first. ' : '') + DONE[verb], cmdOf(r.name, verb), extra);
    } catch (e) {
      tell($('msg'), 'Could not ' + v + ' ' + now + ': ' + e.message, true);
    }
  });
}
function usedByPanel(r) {
  const u = r.usedBy || [];
  return el('section', { className: 'panel', 'aria-labelledby': 'ub-h' },
    el('div', { className: 'row' }, el('h2', { id: 'ub-h', textContent: 'Used by' }),
      u.length ? u.map((x) => {
        const s = svcs().find((y) => y.name === x.service), t = s && deps(s)[x.dep] ? deps(s)[x.dep].current : null;
        const b = el('button', { type: 'button', className: 'sfa-btn sfa-btn--small', 'data-key': 'ub-' + x.service + '-' + x.dep, disabled: !s,
          title: x.service + ' points ' + x.dep + ' at ' + (t || 'nothing'), 'aria-label': x.service + ', ' + x.dep + ' points at ' + (t || 'nothing') },
          el('span', { className: 'sfa-dot sfa-dot--' + (s ? tone(s) : 'idle'), 'aria-hidden': 'true' }), el('span', { className: 'mono', textContent: x.service }),
          t ? el('span', { className: 'sfa-tag sfa-tag--' + tagKind(t), textContent: x.dep === r.name ? t : x.dep + ' ' + t }) : null);
        b.addEventListener('click', () => { pick = x.service; renderBody(); });
        return b;
      }) : el('span', { className: 'muted', textContent: 'no other service of the stack' })));
}
function pointsPanel(r) {
  const ds = Object.entries(deps(r)), on = r.state === RUN;
  const why = !detail ? ID + ' is stopped: a pick is saved and used on its next start.'
    : on ? r.name + ' is running, so a switch restarts it, and only it.'
    : notStarted(r) ? r.name + ' is not started: a pick is saved and used on its next start.' : r.name + ' is not running: switch now, then start it.';
  return el('section', { className: 'panel' },
    el('header', {}, el('h2', { textContent: 'Points at' }), el('span', { className: 'meta', textContent: ds.length ? plural(ds.length, 'dependency', 'dependencies') + ', current target pressed' : '' })),
    ds.length ? [
      el('p', { style: 'font-size: 12px; color: var(--ink-2)' }, el('strong', { textContent: 'Switch before start:' }), ' a new target takes effect on the next start or restart. ' + why + ' Picking a target asks first; nothing changes until you confirm.'),
      ds.map(([dep, s]) => depRow(r, dep, s))]
      : el('p', { className: 'muted', style: 'font-size: 12.5px', textContent: 'Nothing to switch: ' + r.name + ' doesn’t point at another service or system.' }));
}
function depRow(r, dep, s) {
  const d = svcs().find((x) => x.name === s.from);
  const save = !detail || notStarted(r);
  const can = s.options.length > 1 && (save || !r.commands || r.commands.includes('switch-' + dep));
  const seg = s.options.length > 1 ? el('div', { className: 'sfa-seg', role: 'group', 'aria-label': 'Target for ' + dep }, s.options.map((o) => {
    const b = el('button', { type: 'button', className: 'sfa-seg__item', 'aria-pressed': String(o === s.current), disabled: !!busy || !can,
      title: o === s.current ? dep + ' points at ' + o : save ? 'sfk targets ' + ID + ' ' + r.name + '.' + dep + '=' + (o === s.default ? '' : o) : 'sfk aspire --ws ' + ID + ' resource ' + r.name + ' switch-' + dep + ' --value ' + o }, el('code', { textContent: o }));
    b.addEventListener('click', () => { if (o !== s.current) switchTo(r, dep, o); });
    return b;
  })) : null;
  const now = !seg || !s.options.includes(s.current) ? el('span', { className: 'sfa-tag sfa-tag--' + tagKind(s.current || ''), title: dep + ' points at ' + (s.current || 'nothing'), textContent: s.current || 'none' }) : null;
  const start = d && canStart(d) ? el('button', { type: 'button', className: 'sfa-btn sfa-btn--small', textContent: 'Start ' + d.name, disabled: !!busy, title: 'sfk aspire --ws ' + ID + ' resource ' + d.name + ' start' }) : null;
  if (start) start.addEventListener('click', () => startDep(d));
  return el('div', { className: 'dep', 'data-key': 'dep-' + dep },
    el('div', { className: 'dep-top' }, el('span', { className: 'mono', textContent: dep }),
      s.from !== dep ? el('span', { className: 'small', textContent: 'service ' + s.from }) : null,
      seg && s.default ? el('span', { className: 'small', textContent: 'default ' + s.default }) : null,
      s.switched ? el('span', { className: 'sfa-tag sfa-tag--you', textContent: 'switched in ' + ID }) : null,
      s.unavailable ? el('span', { className: 'sfa-tag sfa-tag--fail', textContent: 'unavailable' }) : null,
      !seg && s.options.length <= 1 && !(detail && r.switches && r.switches[dep]) ? el('span', { className: 'small', textContent: 'its only target, read-only' }) : null,
      el('span', { className: 'grow' }), now, seg),
    s.unavailable ? el('div', { className: 'warnline' }, el('span', { className: 'sfa-dot sfa-dot--warn', 'aria-hidden': 'true' }),
      el('span', { textContent: (s.current || 'This target') + ' is not available here: a secret or setting it needs is missing, so ' + r.name + ' fails at start on it.' })) : null,
    s.current === 'repo' ? el('p', { className: 'depnote', textContent: 'No env from the stack: the repo’s own appsettings apply.' })
      : s.current === 'off' ? el('p', { className: 'depnote', textContent: 'Not set: ' + r.name + ' runs without ' + dep + '.' }) : null,
    s.current === 'local' && start ? el('div', { className: 'warnline' }, el('span', { className: 'sfa-dot sfa-dot--warn', 'aria-hidden': 'true' }),
      el('span', { textContent: d.name + ' is not running in ' + ID + ': ' + r.name + ' gets no answer from it.' }), start) : null);
}
`,
};
