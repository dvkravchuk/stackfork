import type { Page } from './shell.js';

export const health: Page = {
  title: 'Health',
  nav: 'health',
  css: `
.hhead { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8) var(--space-16); padding: var(--space-16) var(--space-24); background: var(--surface-2); border-bottom: 1px solid var(--line); }
.hhead > div { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
.hhead h1 { font-size: 17px; font-weight: 700; letter-spacing: -0.01em; }
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: var(--space-16); align-items: start; }
.panel > .table-in { margin: 0 calc(-1 * var(--space-16)); }
.panel > .table-in table.list th { background: var(--surface-2); }
.st { text-align: right; white-space: nowrap; }
.cols.tw { display: flex; flex-wrap: wrap; }
.cols.tw > :first-child { flex: 3 1 600px; min-width: 0; }
.cols.tw > :last-child { flex: 1 1 340px; min-width: 0; }
td.path { overflow-wrap: anywhere; color: var(--muted); }
td.mod, .nw { white-space: nowrap; }
@media (max-width: 640px) {
  .hhead { padding-left: var(--space-16); padding-right: var(--space-16); }
  .cols { grid-template-columns: minmax(0, 1fr); }
  .modt, .modt tbody { display: block; }
  .modt thead { display: none; }
  .modt tr { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; }
  .modt td:last-child { grid-column: 1 / -1; border-top: none; padding-top: 0; }
  td.mod { white-space: normal; }
}
`,
  body: `
<div class="hhead">
  <div><h1>Health</h1><span class="meta" id="what">Modules, tools, external systems and the catalog, from <code>sfk doctor</code></span></div>
  <span class="grow"></span>
  <span class="meta" id="last"></span>
  <button type="button" class="sfa-btn" id="again">Run again</button>
</div>
<main id="body"><p class="empty">Running sfk doctor…</p></main>`,
  script: `
const STACK_ROWS = { 'main-ports': 'Main ports', hosting: 'Stackfork.Hosting', hooks: 'Hooks', 'local-settings': 'Secrets file', 'excluded-ports': 'Windows excluded ports', stack: 'Stack', 'port-pool': 'Port pool', 'aspire-doctor': 'aspire doctor', 'aspire-installations': 'Aspire installations' };
const NEED = { stack: 'always', apphost: 'the AppHost', tools: 'stack.jsonc tools' };
function neededBy(list) {
  const svc = [...new Set(list.filter((n) => n.kind === 'service').map((n) => n.name))];
  return [...new Set(list.map((n) => NEED[n.kind]).filter(Boolean))].concat(svc.length ? ['services.jsonc: ' + svc.join(', ')] : []).join(', ');
}
function tag(status) {
  const t = { ok: 'done', fail: 'fail', warn: 'you', off: 'other', skip: 'other' }[status] || 'other';
  return el('span', { className: 'sfa-tag sfa-tag--' + t, textContent: status });
}
function stateWord(m) {
  const fails = m.checks.filter((c) => c.status === 'fail').length;
  if (m.state === 'ready') return el('span', { className: 'sfa-state sfa-state--ready' }, el('span', { className: 'sfa-dot sfa-dot--ok', 'aria-hidden': 'true' }), 'Ready');
  if (m.state === 'needs-setup') return el('span', { className: 'sfa-state sfa-state--setup' }, el('span', { className: 'sfa-dot sfa-dot--warn', 'aria-hidden': 'true' }), 'Needs setup (' + fails + ')');
  return el('span', { className: 'sfa-state sfa-state--off', textContent: m.state === 'off' ? 'Off' : 'Unknown' });
}
function panel(title, extra, kids, foot) {
  return el('section', { className: 'panel' }, el('header', {}, el('h2', { textContent: title }), extra), kids, foot ? el('p', { className: 'foot' }, foot) : null);
}
function table(heads, rows, cls) {
  return el('div', { className: 'table-in wrapx' }, el('table', { className: 'list' + (cls ? ' ' + cls : '') }, el('thead', {}, el('tr', {}, heads.map((h, i) => el('th', { className: i === heads.length - 1 ? 'st' : '', textContent: h })))), el('tbody', {}, rows)));
}
async function run(cached) {
  $('again').disabled = true;
  $('last').textContent = 'Running…';
  const t = Date.now();
  const target = stackName ? ['--stack', stackName] : [];
  const [doc, mods, exts] = await Promise.allSettled([sfk(['doctor'].concat(cached ? ['--cached'] : [], target)), sfk(['modules']), sfk(['ext'])]);
  $('again').disabled = false;
  $('what').replaceChildren('Modules, tools, external systems and the catalog of stack ' + (stackName || '') + ', ', 'from ', code('sfk doctor' + (stackName ? ' --stack ' + stackName : '')));
  if (doc.status === 'rejected') {
    $('last').textContent = 'Failed ' + clock();
    fill($('body'), el('div', { className: 'sfa-banner sfa-banner--fail', role: 'status' }, el('strong', { textContent: 'sfk doctor did not finish.' }), el('p', { textContent: doc.reason.message })));
    return;
  }
  const checks = doc.value.checks;
  const fails = checks.filter((c) => c.status === 'fail');
  $('last').textContent = (doc.value.cached ? 'Checked ' + since(doc.value.at) : 'Last run ' + clock() + ' · took ' + ((Date.now() - t) / 1000).toFixed(1) + ' s') + ' · ' + (fails.length ? plural(fails.length, 'problem') : 'no problems');
  const extNames = new Set(exts.status === 'fulfilled' ? exts.value.map((x) => x.name) : []);
  const isExt = (c) => extNames.has(c.name) || /:[0-9]+$/.test(c.name);
  const groups = { tools: [], stack: [], ext: [], check: [], vpn: [] };
  for (const c of checks) {
    if (c.name.includes(':') && !isExt(c)) continue;
    groups[c.kind === 'tool' ? 'tools' : c.name === 'vpn' ? 'vpn' : c.name === 'check' ? 'check' : isExt(c) && !(c.name in STACK_ROWS) ? 'ext' : 'stack'].push(c);
  }
  const modules = mods.status === 'fulfilled' ? mods.value : [];
  const out = [];
  out.push(fails.length
    ? el('div', { className: 'sfa-banner sfa-banner--fail', role: 'status' }, el('p', {}, el('strong', { textContent: plural(fails.length, 'problem') + '. ' }), short(fails.slice(0, 4).map((c) => (isExt(c) ? c.name + ' ' : '') + c.detail).join('; ')) + (fails.length > 4 ? '; …' : '.')))
    : el('div', { className: 'sfa-banner sfa-banner--ok', role: 'status' }, el('p', {}, el('strong', { textContent: 'No problems. ' }), 'Tools, the stack and every external system checked out.')));
  const ready = modules.filter((m) => m.state === 'ready').length, setup = modules.filter((m) => m.state === 'needs-setup').length;
  out.push(panel('Modules', [el('span', { className: 'sfa-tag sfa-tag--done', textContent: ready + ' ready' }), setup ? el('span', { className: 'sfa-tag sfa-tag--you', textContent: setup + ' needs setup' }) : null,
    el('span', { className: 'grow' }), cli('sfk modules --json'), el('a', { href: go('/settings'), textContent: 'Open Settings' })],
    mods.status === 'rejected' ? el('p', { className: 'err', textContent: mods.reason.message }) : table(['Module', 'State', 'Checks', ''], modules.map((m) => {
      const bad = m.checks.filter((c) => c.status !== 'ok');
      const okN = m.checks.length - bad.length;
      return el('tr', {},
        el('td', { className: 'mod' }, el('div', { className: 'row' }, el('strong', { textContent: m.title })),
          el('div', { className: 'small', textContent: m.required ? 'required' : 'optional' + (m.source === 'default' ? ' · ' + (m.on ? 'on' : 'off') + ' by default' : '') })),
        el('td', {}, stateWord(m)),
        el('td', { className: 'small', textContent: okN + ' of ' + m.checks.length + ' ok' }),
        el('td', { style: 'color: var(--ink-2)' }, bad.length ? bad.map((c) => el('div', {}, el('span', { className: 'sfa-dot sfa-dot--' + (c.status === 'warn' ? 'warn' : 'down'), 'aria-hidden': 'true' }), ' ' + short(c.detail), c.fix ? el('div', { className: 'small' }, 'Run in your terminal: ', code(c.fix.cmd)) : null))
          : m.checks.length ? 'Nothing missing: ' + short(m.checks.map((c) => c.detail).join(', ')) : ''));
    }), 'modt'), ['Turning a module on runs its checks first (', code('sfk modules enable <name>'), '); ', code('sfk modules check <name>'), ' runs them again.']));
  const toolsOk = groups.tools.filter((c) => c.status === 'ok').length;
  out.push(el('div', { className: 'cols tw' },
    panel('Tools', [el('span', { className: 'sfa-tag sfa-tag--' + (toolsOk === groups.tools.length ? 'done' : 'fail'), textContent: toolsOk + ' of ' + groups.tools.length + ' ok' }), el('span', { className: 'grow' }), cli('<tool> --version')],
      table(['Tool', 'Version', 'Path', 'Needed by', 'State'], groups.tools.map((c) => el('tr', {},
        el('td', { className: 'mono nw', textContent: c.name }),
        el('td', { className: 'mono small', textContent: c.version || short(c.detail) }),
        el('td', { className: 'mono small path', textContent: c.path ? tilde(c.path) : 'not on PATH' }),
        el('td', { className: 'small', textContent: neededBy(c.neededBy || []) }),
        el('td', { className: 'st' }, tag(c.status))))),
      ['From the AppHost, the commands in services.jsonc and "tools" in stack.jsonc. ', code('sfk new'), ' checks only these, not the network.']),
    el('div', { style: 'display: flex; flex-direction: column; gap: var(--space-16)' },
      groups.vpn.length ? panel('VPN', [tag(groups.vpn[0].status), el('span', { className: 'grow' }), cli('stack.jsonc › vpn')], el('p', { textContent: groups.vpn[0].detail })) : null,
      panel('Stack', null, table(['Check', 'Found', 'State'], groups.stack.map((c) => el('tr', {}, el('td', { className: 'nw', textContent: STACK_ROWS[c.name] || c.name }), el('td', { className: 'small', style: 'color: var(--ink-2)', textContent: short(c.detail) }), el('td', { className: 'st' }, tag(c.status)))))))));
  const ok = groups.ext.filter((c) => c.status === 'ok'), off = groups.ext.filter((c) => c.status === 'off'), bad = groups.ext.filter((c) => c.status !== 'ok' && c.status !== 'off');
  const tile = (n, cls, label) => el('li', { className: 'sfa-tile' + (n ? ' sfa-tile--' + cls : '') }, el('span', { className: 'sfa-tile__count', textContent: n }), el('span', { className: 'sfa-tile__label', textContent: label }));
  const listed = bad.concat(off), targetsOff = listed.length && listed.every((c) => c.detail === 'targets are off');
  const catalog = groups.check, errs = catalog.filter((c) => c.status === 'fail').length, warns = catalog.filter((c) => c.status === 'warn').length;
  out.push(el('div', { className: 'cols' },
    panel('External systems', [bad.length ? el('span', { className: 'sfa-tag sfa-tag--fail', textContent: bad.length + ' fail' }) : null, el('span', { className: 'grow' }), moduleOn('targets') ? el('a', { href: go('/systems'), textContent: 'Open Systems' }) : null],
      [el('ul', { className: 'sfa-tiles', 'aria-label': 'External systems by result' }, tile(ok.length, 'ok', 'ok'), tile(off.length, 'off', 'off'), tile(bad.length, 'fail', 'fail')),
        targetsOff ? el('p', { className: 'small', textContent: 'Targets are off: no login or host check ran.' })
          : listed.length ? table(['System', 'Why', ''], listed.map((c) => el('tr', {}, el('td', { className: 'mono', textContent: c.name }), el('td', { className: 'small', style: 'color: var(--ink-2)', textContent: c.detail }), el('td', { className: 'st' }, tag(c.status))))) : null],
      'Doctor opens a connection and logs in where it has the secret.'),
    panel('Catalog check', [errs ? el('span', { className: 'sfa-tag sfa-tag--fail', textContent: plural(errs, 'error') }) : null, warns ? el('span', { className: 'sfa-tag sfa-tag--you', textContent: plural(warns, 'warning') }) : null,
      el('span', { className: 'grow' }), cli('sfk check' + (stackName ? ' --stack ' + stackName : ''))],
      catalog.map((c) => el('div', { className: 'sfa-banner sfa-banner--' + (c.status === 'ok' ? 'note' : c.status === 'warn' ? 'warn' : 'fail') }, el('p', {}, tag(c.status), ' ', c.detail))),
      'Checks stack.jsonc, services.jsonc, externals.jsonc, secrets.jsonc and personal.jsonc against each other. An error stops sfk up; a warning does not.')));
  out.push(el('p', { className: 'small' }, 'Health shows ', code('sfk doctor --json'), '. Secrets stay in secrets.jsonc and personal.jsonc; no value reaches this page.'));
  fill($('body'), out);
}
$('again').addEventListener('click', () => run(false));
READY.then(() => run(true));
`,
};
