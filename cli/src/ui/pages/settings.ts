import type { Page } from './shell.js';

// Every control runs the sfk command shown under it and says where the value is saved.
export const settings: Page = {
  title: 'Settings',
  nav: 'settings',
  css: `
.layout { display: flex; flex-direction: column; gap: var(--space-16); max-width: 1120px; margin: 0 auto; width: 100%; }
.side { display: flex; flex-wrap: wrap; gap: var(--space-2) var(--space-6); padding-bottom: var(--space-8); border-bottom: 1px solid var(--line); }
.side a { padding: var(--space-6) var(--space-10); border-radius: var(--radius-6); color: var(--ink); text-decoration: none; font-size: 13px; font-weight: 500; }
.side a:hover { background: var(--chip-bg); }
.sections { display: flex; flex-direction: column; gap: var(--space-24); min-width: 0; }
.sections > section { display: flex; flex-direction: column; gap: var(--space-12); scroll-margin-top: var(--space-16); }
.sections h2 { font-size: 17px; font-weight: 700; }
.lead { color: var(--ink-2); }
.mod { gap: var(--space-12); }
.modtop { display: flex; flex-wrap: wrap; gap: var(--space-8) var(--space-16); align-items: flex-start; }
.modtop > .row h3 { font-size: 15px; font-weight: 700; }
.ctl { margin-left: auto; display: flex; flex-direction: column; align-items: flex-end; gap: var(--space-2); text-align: right; min-width: 0; }
.ctl .meta { font-size: 11.5px; }
.say { font-size: 12px; }
.moverow { display: flex; flex-wrap: wrap; gap: var(--space-8) var(--space-16); padding: var(--space-12) 0; border-top: 1px solid var(--line-2); }
.moverow:first-child { border-top: none; padding-top: 0; }
.moverow > div:first-child { flex: 1 1 360px; display: flex; flex-direction: column; gap: var(--space-2); }
.moverow strong { font-size: 13px; }
.sfa-req__grid { grid-template-columns: minmax(200px, 1.7fr) minmax(160px, 1.1fr) 92px; }
.sfa-req__table > * { min-width: 480px; }
@media (max-width: 760px) { .ctl { margin-left: 0; align-items: flex-start; text-align: left; } .sfa-req__table > * { min-width: 0; } .sfa-req__grid { grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.4fr) 64px; } .sfa-req__grid > * { min-width: 0; overflow-wrap: anywhere; } }
`,
  body: `
<main>
  <div class="layout">
    <div style="display: flex; flex-direction: column; gap: var(--space-4)">
      <h1 class="page-title">Settings</h1>
      <p class="lead">Stack core is always on; port isolation, targets, Playwright and Claude sessions are optional. Every setting here runs the <code>sfk</code> command shown under it and is saved in a file.</p>
    </div>
    <nav class="side" aria-label="Settings sections"><a href="#modules">Modules</a><a href="#appearance">Appearance</a><a href="#profile">Stack profile</a></nav>
    <div class="sections">
      <section id="modules" aria-labelledby="modules-h">
        <h2 id="modules-h">Modules</h2>
        <p class="lead">Turning a module on runs its checks first; then it is Ready or Needs setup, and the switch is saved either way. Turning one off runs nothing, and its data stays. <code>sfk modules --json</code> lists every module with its state; <code>sfk doctor</code> includes these checks, see <a data-go="/health" href="/health">Health</a>.</p>
        <div id="mods" style="display: flex; flex-direction: column; gap: var(--space-12)"><p class="empty">Reading sfk modules…</p></div>
      </section>
      <section id="appearance" aria-labelledby="appearance-h">
        <h2 id="appearance-h">Appearance</h2>
        <div class="panel"><div class="moverow">
          <div><strong id="theme-l">Theme</strong><span class="meta" id="theme-note"></span></div>
          <div class="ctl"><div class="sfa-seg" role="group" aria-labelledby="theme-l" id="theme"></div><code class="sfa-cli" id="theme-cmd"></code><span class="meta" id="theme-saved"></span><span class="say" id="theme-say" role="status"></span></div>
        </div></div>
      </section>
      <section id="profile" aria-labelledby="profile-h">
        <h2 id="profile-h">Stack profile</h2>
        <p class="lead">Read only here: change these in your terminal.</p>
        <div class="panel" id="profile-list"></div>
      </section>
    </div>
  </div>
</main>`,
  script: `
const ABOUT = {
  stack: 'Isolated copies of the stack’s repos and services, run by the sfk CLI. Everything else plugs into it, so it cannot be turned off.',
  ports: 'Every workspace gets its own window of ports, so main and any number of workspaces run side by side without a port clash.',
  targets: 'Point each dependency at dev, local or stage, per workspace: one service can call another on dev while a third runs locally.',
  playwright: 'One Chrome per workspace that Claude drives through playwright-cli, and a button that brings it to the front.',
  sessions: 'The Claude sessions of each workspace: the Sessions page, their count on each workspace, and Claude buttons that open or resume one (sfk sessions, sfk open --claude).',
};
const PROFILE = [
  ['default', 'Default stack', 'The stack sfk and this page use when none is picked.'],
  ['ui.port', 'UI port', 'The port sfk ui listens on.'],
  ['ports.start', 'First port', 'Where the workspaces’ port windows start.'],
  ['ports.windowSize', 'Ports per workspace', 'The size of each workspace’s window.'],
  ['ports.maxWindows', 'Most windows', 'How many workspaces can hold a window at once.'],
];
const open = {};
function config() { return tilde(HUB) + '/config.json'; }
function stateWord(m) {
  const n = m.checks.filter((c) => c.status === 'fail').length;
  if (m.state === 'ready') return el('span', { className: 'sfa-state sfa-state--ready' }, el('span', { className: 'sfa-dot sfa-dot--ok', 'aria-hidden': 'true' }), 'Ready');
  if (m.state === 'needs-setup') return el('span', { className: 'sfa-state sfa-state--setup' }, el('span', { className: 'sfa-dot sfa-dot--warn', 'aria-hidden': 'true' }), 'Needs setup (' + n + ')');
  return el('span', { className: 'sfa-state sfa-state--off', textContent: m.state === 'off' ? 'Off' : 'Unknown until a stack loads' });
}
function result(c) {
  const k = c.status === 'ok' ? 'ok' : c.status === 'warn' ? 'warn' : 'missing';
  return el('span', { className: 'sfa-req__result sfa-req__result--' + k, textContent: c.status === 'fail' ? 'missing' : c.status === 'warn' ? 'warning' : 'ok' });
}
// locked: why the switch can't change yet; it shows disabled with that line instead of the command.
function switchRow(label, on, argv, saved, after, locked) {
  const say = el('span', { className: 'say', role: 'status' });
  const sw = el('button', { type: 'button', role: 'switch', className: 'sfa-switch', 'aria-checked': String(on), 'aria-label': label, disabled: !!locked });
  sw.addEventListener('click', async () => {
    if (!(await action(argv(!on), { button: sw, out: say, ok: '' }))) return;
    try { await after(); } catch (e) { tell(say, e.message, true); }
  });
  return el('div', { className: 'ctl' }, el('span', { className: 'row' }, el('span', { className: 'small', style: 'font-size: 12px; color: var(--ink-2)', textContent: on ? 'On' : 'Off' }), sw),
    locked ? el('span', { className: 'meta', textContent: locked }) : cli('sfk ' + argv(on).join(' ')), el('span', { className: 'meta', textContent: 'Saved in ' + saved }),
    !locked ? el('span', { className: 'meta', textContent: 'Only you can change this: refused inside a Claude session' }) : null, say);
}
function moduleCard(m) {
  const checks = m.checks, bad = checks.filter((c) => c.status !== 'ok');
  const summary = bad.length ? (checks.length - bad.length) + ' ok · ' + bad.length + (bad.some((c) => c.status === 'fail') ? ' missing' : ' warning') : checks.length + ' of ' + checks.length + ' ok';
  const id = 'req-' + m.name;
  const shown = open[m.name] !== undefined ? open[m.name] : m.state === 'needs-setup';
  const disc = el('button', { type: 'button', className: 'sfa-disclosure', 'aria-expanded': String(shown), 'aria-controls': id },
    el('span', { innerHTML: '<svg class="sfa-disclosure__caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>', style: 'display: contents' }),
    el('span', { className: 'sfa-disclosure__title', textContent: 'Requirements' }), el('span', { className: 'sfa-disclosure__summary', textContent: checks.length ? summary : 'none' }));
  disc.addEventListener('click', () => { open[m.name] = disc.getAttribute('aria-expanded') !== 'true'; disc.setAttribute('aria-expanded', String(open[m.name])); $(id).hidden = !open[m.name]; });
  const again = el('button', { type: 'button', id: 'again-' + m.name, className: 'sfa-btn sfa-btn--small', textContent: 'Check again' });
  const said = el('span', { className: 'say', role: 'status' });
  again.addEventListener('click', async () => {
    const st = await action(['modules', 'check', m.name], { button: again, out: said, ok: '' });
    if (!st) return;
    MODULES = MODULES.map((x) => (x.name === m.name ? st : x));
    open[m.name] = true;
    render();
    header();
  });
  return el('section', { className: 'panel mod', 'data-key': m.name, 'aria-labelledby': 'm-' + m.name },
    el('div', { className: 'modtop' },
      el('div', { className: 'row' }, el('h3', { id: 'm-' + m.name, textContent: m.title }),
        el('span', { className: 'sfa-tag' + (m.required ? '' : ' sfa-tag--claude'), textContent: m.required ? 'required' : 'optional' }),
        !m.required && m.source === 'default' ? el('span', { className: 'sfa-tag', textContent: (m.on ? 'on' : 'off') + ' by default' }) : null,
        stateWord(m)),
      m.required ? el('div', { className: 'ctl' }, el('span', { className: 'small', style: 'font-size: 12px', textContent: 'Always on' }))
        : switchRow(m.title, !!m.on, (v) => ['modules', v ? 'enable' : 'disable', m.name], config() + ' › modules.' + m.name, reload,
          m.name === 'ports' && m.on ? 'Can’t be turned off yet: workspaces on the usual ports are not built' : null)),
    el('p', { textContent: ABOUT[m.name] || '' }),
    el('div', { className: 'sfa-req' },
      el('div', { className: 'sfa-req__head' }, disc, el('span', { className: 'grow' }), cli('sfk modules check ' + m.name), again),
      said,
      el('div', { className: 'sfa-req__table', id, hidden: !shown },
        checks.length ? el('div', {},
          el('div', { className: 'sfa-req__grid sfa-req__cols', 'aria-hidden': 'true' }, el('span', { textContent: 'Requirement' }), el('span', { textContent: 'Found' }), el('span', { textContent: 'Result' })),
          el('ul', { className: 'sfa-req__list', 'aria-label': m.title + ' requirements' }, checks.map((c) => el('li', { className: 'sfa-req__row' },
            el('div', { className: 'sfa-req__grid' },
              el('span', { className: 'sfa-req__name' }, el('span', { className: 'sfa-dot sfa-dot--' + (c.status === 'ok' ? 'ok' : c.status === 'warn' ? 'warn' : 'down'), 'aria-hidden': 'true' }),
                el('span', { className: 'sfa-req__stack' }, el('span', { className: 'sfa-req__label', textContent: c.name }))),
              el('span', { className: 'sfa-req__stack' }, el('span', { className: 'sfa-req__found', textContent: short(c.detail) })),
              el('span', {}, result(c))),
            c.status !== 'ok' && c.fix ? el('div', { className: 'sfa-req__fix' }, el('div', { className: 'sfa-cmd' }, el('code', { className: 'sfa-cmd__text', textContent: c.fix.cmd }),
              el('span', { className: 'sfa-cmd__note', textContent: 'Run it in your terminal, then Check again.' }))) : null)))) : el('p', { className: 'small', textContent: 'Nothing to check.' }))));
}
function renderTheme() {
  const t = (SETTINGS && SETTINGS.ui && SETTINGS.ui.theme) || 'system';
  fill($('theme'), [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']].map(([v, label]) => {
    const b = el('button', { type: 'button', id: 'theme-' + v, className: 'sfa-seg__item', 'aria-pressed': String(v === t), textContent: label });
    b.addEventListener('click', async () => {
      try { await sfk(['settings', 'set', 'ui.theme', v]); applyTheme(v); await reloadSettings(); $('theme-say').textContent = ''; }
      catch (e) { $('theme-say').className = 'say err'; $('theme-say').textContent = e.message; }
    });
    return b;
  }));
  $('theme-note').textContent = t === 'system' ? 'Follows the system, now ' + (dark.matches ? 'dark' : 'light') + '.' : 'Always ' + t + '.';
  $('theme-cmd').textContent = 'sfk settings set ui.theme ' + t;
  $('theme-saved').textContent = 'Saved in ' + config() + ' › ui.theme';
}
function renderProfile() {
  if (!SETTINGS) return;
  fill($('profile-list'), PROFILE.map(([key, title, text]) => {
    const v = key.split('.').reduce((a, k) => (a ? a[k] : null), SETTINGS);
    const set = v !== null && v !== undefined;
    return el('div', { className: 'moverow' }, el('div', {}, el('strong', { textContent: title }), el('span', { style: 'color: var(--ink-2)', textContent: text })),
      el('div', { className: 'ctl' }, el('span', { className: 'mono', textContent: set ? String(v) : 'not set' }), cli('sfk settings set ' + key + ' ' + (set ? v : '<stack>')),
        el('span', { className: 'meta', textContent: 'Saved in ' + config() + ' › ' + key + (key === 'ui.port' ? ', used from the next sfk ui' : '') })));
  }));
}
function render() {
  fill($('mods'), MODULES.length ? MODULES.map(moduleCard)
    : MODULES_ERR ? el('p', { className: 'err', textContent: 'sfk modules failed: ' + MODULES_ERR.message }) : el('p', { className: 'empty', textContent: 'sfk modules gave nothing.' }));
  renderTheme();
  renderProfile();
}
async function reload() { MODULES = await sfk(['modules']); render(); header(); }
async function reloadSettings() { SETTINGS = await sfk(['settings']); render(); }
READY.then(() => {
  render();
  dark.addEventListener('change', renderTheme);
  const t = location.hash && document.getElementById(location.hash.slice(1));
  if (t) t.scrollIntoView();
});
`,
};
