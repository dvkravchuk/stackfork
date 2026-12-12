import type { Page } from './shell.js';

// Each repo of the stack at origin/<base>, with an override field: a filled one becomes --base <Folder>=<branch>.
// The stack's repos come from sfk stacks --json; Copy files and Setup show only when it gives them.
const basesCss = `
.bases { border: 1px solid var(--line); border-radius: var(--radius-8); overflow-x: auto; }
.bases__row { display: grid; grid-template-columns: minmax(120px, 1fr) minmax(200px, 1.6fr); gap: var(--space-8) var(--space-12); align-items: center; padding: var(--space-4) var(--space-10); border-top: 1px solid var(--line-2); min-width: 360px; min-height: 44px; }
.bases--full .bases__row { grid-template-columns: minmax(120px, 1.2fr) minmax(200px, 1.6fr) minmax(140px, 1.2fr) minmax(120px, 1fr); min-width: 720px; }
.bases__head { border-top: none; background: var(--surface-2); padding: 5px var(--space-10); min-height: 0; font-size: 11.5px; font-weight: 600; color: var(--muted); }
.bases__row > .mono { font-size: 11.5px; overflow-wrap: anywhere; }
.bases__base { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
.bases__shown { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-6); }
.bases__shown code { font-size: 12px; overflow-wrap: anywhere; }
.bases .sfa-field input { min-height: 30px; }
@media (max-width: 640px) { .bases__row, .bases--full .bases__row { grid-template-columns: minmax(0, 1fr); min-width: 0; } .bases__head { display: none; } }
`;
const bases = `
// git check-ref-format's rules, within what the UI passes: letters, digits and . _ / -, starting with a letter or digit.
function refProblem(b) {
  if (b === 'HEAD') return 'HEAD is not a branch name.';
  if (/\\s/.test(b)) return 'No spaces in a branch name.';
  if (!/^[A-Za-z0-9]/.test(b)) return 'Start with a letter or digit.';
  if (!/^[A-Za-z0-9._/-]*$/.test(b)) return 'Only letters, digits and . _ / - here.';
  if (b.length > 200) return 'Up to 200 characters.';
  if (b.includes('..')) return 'No .. in a branch name.';
  if (b.includes('//')) return 'No // in a branch name.';
  if (b.includes('/.')) return 'No part of it can start with a dot.';
  if (/[.]lock([/]|$)/.test(b)) return 'No part of it can end with .lock.';
  if (/[/.]$/.test(b)) return 'It can’t end with / or a dot.';
  return '';
}
// The override as sfk new takes it: origin/ is already implied.
function branchOf(v) { return String(v || '').trim().replace(/^origin[/]/, ''); }
function stackRepos(list) { const s = (list || []).find((x) => x.name === stackName); return (s && s.repos) || []; }
function listCell(v) {
  if (!Array.isArray(v)) return el('span', { className: 'small', textContent: 'not given' });
  return v.length ? el('span', { className: 'mono', textContent: v.join(' · ') }) : el('span', { className: 'small', textContent: 'none' });
}
function basesTable(repos, over, bad) {
  const full = repos.some((r) => Array.isArray(r.copy) || Array.isArray(r.setup));
  return el('div', { className: 'bases' + (full ? ' bases--full' : '') },
    el('div', { className: 'bases__row bases__head', 'aria-hidden': 'true' }, ['Repo', 'Base branch'].concat(full ? ['Copy files', 'Setup'] : []).map((t) => el('span', { textContent: t }))),
    el('div', { role: 'list', 'aria-label': 'Base branch per repo' }, repos.map((r) => {
      const errId = 'base-err-' + r.folder.replace(/[^A-Za-z0-9_-]/g, '-');
      const shown = el('code', {}), chip = el('span', { className: 'sfa-effects__change sfa-effects__change--changed', textContent: 'changed' }), note = el('span', { className: 'small' });
      const err = el('span', { className: 'sfa-field__error', id: errId });
      const input = el('input', { type: 'text', value: over[r.folder] || '', placeholder: r.base, 'aria-label': 'Base branch for ' + r.folder + ', empty for origin/' + r.base, 'aria-describedby': errId, spellcheck: false, autocomplete: 'off' });
      const show = () => {
        const b = branchOf(input.value), msg = b ? refProblem(b) : '';
        over[r.folder] = b;
        if (msg) bad[r.folder] = msg; else delete bad[r.folder];
        const changed = !msg && !!b && b !== r.base;
        shown.textContent = 'origin/' + (msg ? '…' : b || r.base);
        chip.hidden = !changed;
        note.textContent = changed ? 'default ' + r.base : 'default';
        input.setAttribute('aria-invalid', String(!!msg));
        err.hidden = !msg;
        fill(err, msg ? [el('span', { className: 'sfa-dot sfa-dot--down', 'aria-hidden': 'true' }), el('span', { textContent: msg })] : null);
      };
      input.addEventListener('input', show);
      show();
      return el('div', { role: 'listitem', className: 'bases__row' }, el('span', { className: 'mono', textContent: r.folder }),
        el('div', { className: 'bases__base' }, el('span', { className: 'bases__shown' }, shown, chip, note), el('div', { className: 'sfa-field sfa-field--mono' }, input, err)),
        full ? [listCell(r.copy), listCell(r.setup)] : null);
    })));
}
function moved(repos, over, bad) { return repos.filter((r) => over[r.folder] && !bad[r.folder] && over[r.folder] !== r.base); }
function baseArgs(repos, over, bad) { return moved(repos, over, bad).flatMap((r) => ['--base', r.folder + '=' + over[r.folder]]); }
`;

// sfk new <id> [--base <Folder>=<branch>]..., then sfk up and sfk open if asked; each runs as a job.
export const newWorkspace: Page = {
  title: 'New workspace',
  nav: 'workspaces',
  css: `
.nhead { display: flex; flex-direction: column; gap: var(--space-4); padding: var(--space-16) var(--space-24) 0; }
.split { display: flex; flex-wrap: wrap; gap: var(--space-16); align-items: flex-start; }
.split > form { flex: 999 1 520px; min-width: 0; padding: 0; gap: 0; }
.split > aside { flex: 1 1 320px; position: sticky; top: var(--space-16); }
#form .sfa-field input:disabled { opacity: 1; color: var(--ink); }
#form .sfa-field input:disabled::placeholder { opacity: 0.5; }
#ws-id-hint code { white-space: nowrap; }
#ws-id-msg { display: flex; align-items: center; gap: var(--space-6); min-height: 16px; }
form > section { padding: var(--space-16); border-top: 1px solid var(--line-2); display: flex; flex-direction: column; gap: var(--space-10); }
form > section:first-child { border-top: none; }
form h2 { font-size: 15px; font-weight: 700; }
fieldset { margin: 0; padding: 0; border: none; min-width: 0; }
legend { padding: 0; margin-bottom: var(--space-6); }
.idfield { max-width: 480px; }
.facts { margin: var(--space-4) 0 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--space-8); }
.facts > div { background: var(--surface-2); border: 1px solid var(--line-2); border-radius: var(--radius-8); padding: var(--space-8) var(--space-10); display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
.facts dt { font-size: 11px; color: var(--muted); }
.facts dd { margin: 0; font-family: var(--font-mono); font-size: 12px; overflow-wrap: anywhere; }
.facts dd + dd { font-family: inherit; font-size: 11px; color: var(--muted); }
.steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.steps li { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; gap: var(--space-2) var(--space-10); align-items: start; padding: var(--space-8) 0; border-top: 1px solid var(--line-2); font-size: 12.5px; }
.steps li:first-child { border-top: none; }
.steps .mono { font-size: 12px; font-weight: 500; }
.steps .what { display: block; color: var(--ink-2); overflow-wrap: anywhere; }
.steps .took { font-family: var(--font-mono); font-size: 11.5px; color: var(--muted); white-space: nowrap; }
.steps .is-pending .mono { color: var(--muted); }
.steps .is-running .took { color: var(--claude); font-weight: 600; }
.steps .is-fail .took { color: var(--fail); font-weight: 600; }
.pbar { height: 6px; background: var(--chip-bg); border-radius: var(--radius-pill); overflow: hidden; }
.pbar > div { height: 100%; width: 0; background: var(--ink); }
.tbody { display: flex; flex-direction: column; gap: var(--space-10); }
.tsvc { border: 1px solid var(--line); border-radius: var(--radius-8); overflow: hidden; }
.tsvc > div { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-6) var(--space-10); padding: var(--space-4) var(--space-12); border-top: 1px solid var(--line-2); min-height: 40px; font-size: 12.5px; }
.tsvc > div:first-child { border-top: none; background: var(--surface-2); min-height: 0; padding: var(--space-8) var(--space-12); font-weight: 600; }
.logbox { margin: 0; max-height: 220px; overflow: auto; padding: var(--space-10) var(--space-12); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--radius-8); font-family: var(--font-mono); font-size: 11.5px; white-space: pre-wrap; overflow-wrap: anywhere; }
.foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8); padding: var(--space-12) var(--space-16); background: var(--surface-2); border-top: 1px solid var(--line); border-radius: 0 0 var(--radius-10) var(--radius-10); }
${basesCss}
@media (max-width: 640px) { .nhead { padding-left: var(--space-16); padding-right: var(--space-16); } .split > aside { position: static; } }
`,
  body: `
<div class="nhead">
  <div class="row small"><a data-go="/" href="/">Workspaces</a><span aria-hidden="true">/</span><span>New</span></div>
  <h1 class="page-title">New workspace</h1>
  <p class="meta" id="what">Worktrees of the stack's repos, a port window and a stack of its own.</p>
</div>
<main>
  <div class="split">
    <form class="panel" id="form" novalidate>
      <section>
        <div class="sfa-field sfa-field--mono idfield">
          <label class="sfa-field__label" for="ws-id">Workspace id</label>
          <input id="ws-id" type="text" spellcheck="false" autocomplete="off" required aria-describedby="ws-id-hint ws-id-msg" placeholder="42-search-filter">
          <span class="sfa-field__hint" id="ws-id-hint">Lowercase letters, digits and dashes.</span>
          <span id="ws-id-msg" aria-live="polite"></span>
        </div>
        <dl class="facts">
          <div><dt>Branch</dt><dd>none, detached</dd><dd>each repo starts detached; make a branch before the first edit</dd></div>
          <div><dt>Ports</dt><dd id="f-ports">…</dd><dd id="f-ports-note">the first free window</dd></div>
          <div><dt>Folder</dt><dd id="f-folder">…</dd><dd>removed with the workspace; branches stay</dd></div>
        </dl>
        <p class="small">The stack's hooks can give it namespaces of its own when it starts, such as a redis, a RabbitMQ vhost or a Service Bus prefix.</p>
      </section>
      <section>
        <div class="row"><h2>Repos</h2><span class="meta" id="repos-count"></span></div>
        <div id="bases"><p class="small">Reading the stack's repos…</p></div>
        <p class="small">Each worktree starts detached at <code>origin/&lt;base&gt;</code>, fetched first; the base comes from <code>stack.jsonc</code>. Type any remote branch to start a repo there instead.</p>
        <p class="small" id="bases-note" hidden>The repos' copy files and setup commands don't show here; they are in <code>stack.jsonc</code>.</p>
      </section>
      <section id="targets" role="group" aria-labelledby="targets-h" hidden>
        <h2 id="targets-h"><button type="button" class="sfa-disclosure" id="targets-btn" aria-expanded="false" aria-controls="targets-body"><svg class="sfa-disclosure__caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg><span class="sfa-disclosure__title">Targets</span><span class="sfa-disclosure__summary" id="targets-sum"></span></button></h2>
        <div id="targets-body" class="tbody" hidden>
          <p class="small">Where each service points when the stack starts. Defaults come from <code>services.jsonc</code>; a change here is set before the first start. Switch any of them later in the workspace's Services tab.</p>
          <div id="targets-list" class="tbody"></div>
        </div>
      </section>
      <section>
        <fieldset>
          <legend><h2>Options</h2></legend>
          <label class="sfa-check"><input type="checkbox" id="opt-up" checked><span class="sfa-check__label"><span>Start the stack after creating</span></span></label>
          <label class="sfa-check" id="opt-open-row" hidden><input type="checkbox" id="opt-open"><span class="sfa-check__label"><span id="opt-open-text"></span></span></label>
        </fieldset>
      </section>
      <section class="sfa-effects" aria-labelledby="runs-h">
        <div class="sfa-effects__head"><h3 class="sfa-effects__title" id="runs-h">What will run</h3><span class="sfa-effects__hint">one after another; if creating fails, it rolls itself back</span></div>
        <ol class="sfa-effects__list" id="runs"></ol>
      </section>
      <div class="foot">
        <span class="err" id="msg" role="status"></span>
        <span class="grow"></span>
        <span class="meta" id="reason"></span>
        <a class="sfa-btn" data-go="/" href="/">Cancel</a>
        <button type="submit" class="sfa-btn sfa-btn--primary" id="create" aria-describedby="reason">Run</button>
      </div>
    </form>
    <aside class="panel" id="progress" aria-labelledby="p-title" hidden>
      <div><h2 id="p-title"></h2><span class="meta"><span id="p-count" role="status"></span> · <span id="p-time"></span></span></div>
      <div class="pbar" id="p-bar" role="progressbar" aria-label="Steps done" aria-valuemin="0"><div></div></div>
      <div id="p-end" aria-live="polite"></div>
      <ol class="steps" id="p-steps"></ol>
      <div id="p-log" hidden><span class="meta">Log, last lines</span><pre class="logbox" role="log" aria-label="Log"></pre></div>
      <p class="small" id="p-foot"></p>
    </aside>
  </div>
</main>`,
  script: `
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
${bases}
const over = {}, bad = {};
let REPOS = [], LS = null, TAKEN = null, ROOT = null;
// The dependencies with more than one target, from sfk targets main; pick holds only the ones moved off their default.
let USES = [], BUSY = false, made = null, madeData = null, upFx = null, OPEN = [];
const pick = {};
function rule() { return STACKS.find((x) => x.name === stackName) || {}; }
// The allow list takes ids of up to 64 characters, whatever the stack allows.
function idMax() { return Math.min(rule().idMax || 64, 64); }
function idProblem(id) {
  const s = rule(), max = idMax();
  if (id === 'main') return '“main” is the stack itself; pick another id.';
  if (/\\s/.test(id)) return 'No spaces; join words with dashes.';
  if (id.length > max) return id.length + ' characters; keep it to ' + max + '.';
  if (!ID_RE.test(id)) return 'Start with a letter or digit; then only letters, digits, dots, dashes or underscores.';
  const re = s.idPattern ? new RegExp(s.idPattern) : null;
  if (re && !re.test(id)) {
    if (re.test(id.toLowerCase())) return 'Use lowercase letters.';
    const tidy = id.replace(/-+/g, '-').replace(/^-|-$/g, '');
    if (tidy !== id && re.test(tidy)) return 'One dash between words, none at either end.';
    if (re.test(id.replace(/[._]/g, '-'))) return 'Join words with dashes, not dots or underscores.';
    return 'It doesn’t fit the stack’s rule ' + s.idPattern + '.';
  }
  if (TAKEN && TAKEN.has(id) && id !== made) return id + ' already exists.';
  return '';
}
// The first port window no workspace holds; sfk new takes the first free one when it runs.
function freeWindow() {
  const p = SETTINGS && SETTINGS.ports;
  if (!p || !LS) return null;
  const taken = new Set(LS.map((r) => r.portStart).filter((x) => typeof x === 'number'));
  for (let k = 0; k < p.maxWindows; k++) { const s = p.start + k * p.windowSize; if (!taken.has(s)) return [s, s + p.windowSize - 1]; }
  return 'full';
}
function targetArgs() { return Object.entries(pick).map(([k, t]) => k + '=' + t); }
function renderTargets() {
  const by = {}, defs = {};
  for (const u of USES) {
    (by[u.service] = by[u.service] || []).push(u);
    if (u.default) defs[u.default] = (defs[u.default] || 0) + 1;
  }
  const n = Object.keys(pick).length;
  $('targets-sum').textContent = 'defaults: ' + Object.entries(defs).map(([t, c]) => t + ' ' + c).join(' · ') + (n ? ' · ' + n + ' changed' : '');
  fill($('targets-list'), Object.entries(by).map(([svc, us]) => el('div', { className: 'tsvc' },
    el('div', {}, el('span', { className: 'mono', textContent: svc }), el('span', { className: 'small', textContent: plural(us.length, 'dependency', 'dependencies') })),
    us.map((u) => {
      const k = u.service + '.' + u.dep, cur = pick[k] || u.default;
      return el('div', { 'data-key': k }, el('span', { className: 'mono', textContent: u.dep }),
        el('span', { className: 'small', textContent: u.default ? 'default ' + u.default : 'no default' }),
        pick[k] ? el('span', { className: 'sfa-effects__change sfa-effects__change--changed', textContent: 'changed' }) : null,
        el('span', { className: 'grow' }),
        el('div', { className: 'sfa-seg', role: 'group', 'aria-label': 'Target of ' + u.dep + ' for ' + svc }, u.targets.map((t) =>
          el('button', { type: 'button', className: 'sfa-seg__item mono', textContent: t, 'aria-pressed': String(t === cur), onclick: () => { if (t === u.default) delete pick[k]; else pick[k] = t; renderTargets(); check(); } }))));
    }))));
}
$('targets-btn').addEventListener('click', () => {
  const open = $('targets-btn').getAttribute('aria-expanded') !== 'true';
  $('targets-btn').setAttribute('aria-expanded', String(open));
  $('targets-body').hidden = !open;
});
function folderOf(id) { return ROOT ? tilde(ROOT) + '/.workspaces/' + id : null; }
function plan() {
  const id = $('ws-id').value.trim(), at = id || '<id>', mv = moved(REPOS, over, bad);
  const where = (folderOf(at) ? ' in ' + folderOf(at) : '') + (mv.length ? '; ' + mv.map((r) => r.folder + ' at origin/' + over[r.folder]).join(', ') + ', the others at their base on origin' : ', each at its base on origin');
  const runs = made === id && !BUSY ? [] : [['create', ['new', at].concat(baseArgs(REPOS, over, bad)), 'Worktrees of every repo' + where + ', and the first free port window']];
  const ta = targetArgs();
  if (ta.length) runs.push(['targets', ['targets', at].concat(ta), 'Sets ' + plural(ta.length, 'target') + ' before the first start']);
  if ($('opt-up').checked) runs.push(['start', ['up', at], 'Starts the stack on the workspace’s ports']);
  if (OPEN.length && $('opt-open').checked) runs.push(['open', ['open', at].concat(OPEN.map((o) => o.flag)), 'Opens ' + OPEN.map((o) => o.name).join(' and ') + ' in the workspace']);
  return { id, runs };
}
function check() {
  const { id, runs } = plan();
  const badId = id ? idProblem(id) : '';
  const max = idMax();
  const m = $('ws-id-msg');
  m.className = !id ? 'sfa-field__hint' : badId ? 'sfa-field__error' : 'sfa-field__ok';
  fill(m, id ? [el('span', { className: 'sfa-dot sfa-dot--' + (badId ? 'down' : 'ok'), 'aria-hidden': 'true' }),
    el('span', { textContent: badId || (TAKEN ? 'Free, and it fits the stack’s rule.' : 'Fits the stack’s rule.') })] : null,
    el('span', { className: 'sfa-field__count' + (id.length > max ? ' sfa-field__count--over' : ''), 'aria-hidden': 'true', textContent: id.length + ' / ' + max }));
  $('ws-id').setAttribute('aria-invalid', String(!!badId));
  $('f-folder').textContent = folderOf(id && !badId ? id : '<id>') || '…';
  const mine = madeData && made === id, w = freeWindow(), size = (SETTINGS && SETTINGS.ports && SETTINGS.ports.windowSize) || 100;
  $('f-ports').textContent = mine ? madeData.portStart + '-' + madeData.portEnd : Array.isArray(w) ? w[0] + '-' + w[1] : w === 'full' ? 'none free' : '…';
  const guess = LS && LS.some((r) => r.state === 'unknown') ? '; an estimate: a workspace of a removed stack holds a window not shown here' : '';
  $('f-ports-note').textContent = mine ? 'this workspace’s window' : w === 'full' ? 'all ' + SETTINGS.ports.maxWindows + ' windows are taken' : 'the first free window of ' + size + guess;
  const mv = moved(REPOS, over, bad).length;
  $('repos-count').textContent = REPOS.length ? 'All ' + REPOS.length + ' get a worktree' + (mv ? ' · ' + plural(mv, 'base changed', 'bases changed') : '') : '';
  // Once the workspace exists, sfk up --dry-run tells what up does; before that, the up row says it in general.
  const fx = upFx && upFx.id === id ? upFx : null;
  const row = (kind, text, main) => el('li', { className: 'sfa-effects__row' },
    el('span', { className: 'sfa-effects__kind' + (main ? ' sfa-effects__kind--sfk' : ''), textContent: kind }),
    el('span', { className: 'sfa-effects__body' }, el('span', { className: 'sfa-effects__text', textContent: text })));
  fill($('runs'), runs.map(([kind, argv, text]) => [row(kind, text, true),
    argv[0] === 'up' && fx ? fx.effects.map((e) => row(e.step, short(e.text))) : null]));
  const badRepo = Object.keys(bad)[0];
  const reason = BUSY ? '' : !id ? 'Type a workspace id first.' : badId ? 'Fix the workspace id first.' : badRepo ? 'Fix the base branch of ' + badRepo + ' first.' : !runs.length ? 'Nothing left to run.' : '';
  $('reason').textContent = reason;
  $('create').disabled = BUSY || !!reason;
}

// The steps of a run, planned before it starts; the progress events of --json fill them in.
let RUN = null, tick = null;
const FAILED = { new: "Couldn't create the workspace", targets: "Couldn't set the targets", up: "Couldn't start it", open: "Couldn't open it" };
function planSteps(runs) {
  const steps = [], mv = moved(REPOS, over, bad);
  const add = (c, key, name, detail) => steps.push({ cmd: c, key, name, detail, state: 'pending' });
  runs.forEach(([, argv], c) => {
    if (argv[0] === 'new') {
      add(c, 'ports', 'ports', 'the first free port window');
      add(c, 'fetch', 'fetch', plural(REPOS.length, 'repo') + ' from origin');
      for (const r of REPOS) {
        add(c, 'worktree:' + r.folder, 'worktree', r.folder + ', detached at origin/' + (mv.includes(r) ? over[r.folder] : r.base));
        if (Array.isArray(r.setup) && r.setup.length) add(c, 'setup:' + r.folder, 'setup', r.folder + ': ' + r.setup.join(' && '));
      }
    } else if (argv[0] === 'targets') add(c, 'targets', 'targets', targetArgs().join(', '));
    else if (argv[0] === 'up') {
      add(c, 'mirror', 'mirror', 'snapshot of the stack for this workspace');
      add(c, 'aspire-start', 'aspire-start', 'the AppHost on the workspace’s ports; the stack’s hooks run');
      add(c, 'wait-dashboard', 'wait-dashboard', 'until the Aspire dashboard answers');
    } else add(c, 'open', 'open', OPEN.map((o) => o.name).join(' and '));
  });
  return steps;
}
function describe(l) {
  return [l.repo, l.base ? 'at origin/' + l.base : null, l.portStart ? 'ports ' + l.portStart + '-' + l.portEnd : null].filter(Boolean).join(', ');
}
// An event of a step the plan has not got (a setup, a rollback) goes after the last step that moved.
function stepEvent(c, l) {
  const key = l.step + (l.repo ? ':' + l.repo : ''), now = Date.now(), steps = RUN.steps;
  let s = steps.find((x) => x.cmd === c && x.key === key && x.state !== 'done');
  if (!s) {
    s = { cmd: c, key, name: l.step, detail: describe(l), state: 'pending' };
    let at = -1;
    steps.forEach((x, n) => { if (x.cmd < c || (x.cmd === c && x.state !== 'pending')) at = n; });
    steps.splice(at + 1, 0, s);
  }
  if (l.portStart) s.detail = 'ports ' + l.portStart + '-' + l.portEnd;
  if (l.status === 'start') { s.state = 'running'; s.t0 = now; }
  else { s.state = 'done'; s.t0 = s.t0 || RUN.mark; s.t1 = now; }
  RUN.mark = now;
}
function took(ms) {
  const t = Math.max(0, ms) / 1000;
  return t < 10 ? t.toFixed(1) + ' s' : t < 60 ? Math.round(t) + ' s' : Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
}
function renderProgress() {
  if (!RUN) return;
  $('progress').hidden = false;
  const { id, steps, log } = RUN;
  const done = steps.filter((s) => s.state === 'done' || s.state === 'skipped').length;
  fill($('p-title'), RUN.end ? (RUN.failed ? 'Could not create ' : 'Ready: ') : 'Creating ', el('span', { className: 'mono', textContent: id }));
  const count = done + ' of ' + steps.length + ' steps';
  if ($('p-count').textContent !== count) $('p-count').textContent = count;
  $('p-time').textContent = took((RUN.end || Date.now()) - RUN.started);
  $('p-bar').setAttribute('aria-valuemax', String(steps.length));
  $('p-bar').setAttribute('aria-valuenow', String(done));
  $('p-bar').firstElementChild.style.width = (steps.length ? Math.round(done / steps.length * 100) : 0) + '%';
  const icon = { done: ['okt', 'done', '✓'], fail: ['err', 'failed', '✕'], running: ['', 'running', '●'], pending: ['muted', 'pending', '○'], skipped: ['muted', 'skipped', '–'] };
  fill($('p-steps'), steps.map((s) => {
    const [cls, label, mark] = icon[s.state];
    return el('li', { className: 'is-' + s.state },
      el('span', { className: cls, style: s.state === 'running' ? 'color: var(--claude)' : null, 'aria-hidden': 'true', textContent: mark }),
      el('span', {}, el('span', { className: 'mono', textContent: s.name }), s.detail ? el('span', { className: 'what', textContent: s.detail }) : null),
      el('span', { className: 'took', textContent: s.state === 'done' && s.t1 ? took(s.t1 - s.t0) : label }));
  }));
  $('p-log').hidden = !log.length;
  $('p-log').querySelector('pre').textContent = log.slice(-12).join(String.fromCharCode(10));
  $('p-foot').textContent = RUN.end ? '' : 'The running step goes on if you leave this page; the ones after it start only while this page stays open.';
}
function endBanner(id, failed, upData) {
  if (failed) return el('div', { className: 'sfa-banner sfa-banner--fail' }, el('p', { textContent: failed + (made === id ? ' The workspace stays.' : '') }));
  const ports = madeData && madeData.portStart ? 'ports ' + madeData.portStart + '-' + madeData.portEnd : 'its ports';
  return el('div', { className: 'sfa-banner sfa-banner--ok' },
    el('p', { textContent: id + (upData ? ' is up on ' : ' is created on ') + ports + '.' }),
    el('div', { className: 'sfa-banner__actions' },
      upData ? null : upBtn(id),
      el('a', { className: 'sfa-btn sfa-btn--small', href: go('/ws/' + encodeURIComponent(id)), textContent: 'Open workspace' }),
      upData && safeUrl(upData.dashboardUrl) ? ext(upData.dashboardUrl, 'Dashboard', 'sfa-btn sfa-btn--small') : null,
      upData ? (upData.apps || []).filter((a) => safeUrl(a.url)).map((a) => ext(a.url, a.service, 'sfa-btn sfa-btn--small')) : null));
}
// Up for a workspace created without it: the same dry run and --expect as the form's own up.
function upBtn(id) {
  const b = el('button', { type: 'button', className: 'sfa-btn sfa-btn--small sfa-btn--primary', textContent: 'Up' });
  b.addEventListener('click', async () => {
    b.disabled = true;
    b.textContent = 'Starting…';
    try {
      const d = await sfk(['up', id, '--dry-run']);
      if (d.blocked) throw new Error((d.problems || []).map((x) => x.text).join('; ') || 'it is blocked');
      fill($('p-end'), endBanner(id, null, await job(['up', id, '--expect', d.plan])));
    } catch (e) {
      fill($('p-end'), endBanner(id, "Couldn't start " + id + ': ' + e.message));
    }
  });
  return b;
}
$('form').addEventListener('input', check);
$('form').addEventListener('change', check);
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { id, runs } = plan();
  if ($('create').disabled) return;
  BUSY = true;
  for (const f of $('form').elements) f.disabled = true;
  $('create').textContent = 'Running…';
  check();
  onbeforeunload = (ev) => ev.preventDefault();
  RUN = { id, steps: planSteps(runs), log: [], started: Date.now(), mark: Date.now(), end: 0, failed: null };
  fill($('p-end'));
  renderProgress();
  tick = setInterval(renderProgress, 1000);
  let failed = null, upData = null;
  for (let c = 0; c < runs.length; c++) {
    let argv = runs[c][1];
    const mine = () => RUN.steps.filter((s) => s.cmd === c);
    RUN.mark = Date.now();
    try {
      const onLines = (ls) => {
        for (const l of ls) {
          if (l.type === 'progress') stepEvent(c, l);
          else if (l.type === 'log') RUN.log.push(short(l.line));
          else if (l.type === 'warning') RUN.log.push('warning: ' + short(l.message));
          else if (l.type === 'text') RUN.log.push(short(l.line));
        }
        renderProgress();
      };
      if (argv[0] === 'open' || argv[0] === 'targets') { for (const s of mine()) { s.state = 'running'; s.t0 = Date.now(); } renderProgress(); }
      if (argv[0] === 'open') {
        const a = await answer(argv), no = ((a.data && a.data.opened) || []).filter((x) => !x.ok);
        if (no.length || a.exit) throw new Error('could not open ' + (no.map((x) => x.target + (x.detail ? ' (' + x.detail + ')' : '')).join(', ') || argv.slice(2).join(' ')));
      } else if (argv[0] === 'targets') {
        // The UI passes at most 40 arguments.
        for (let i = 2; i < argv.length; i += 30) {
          const a = await answer(['targets', id].concat(argv.slice(i, i + 30))), w = a.lines.filter((l) => l.type === 'warning').pop();
          if (a.exit) throw new Error((w && w.message) || 'exit ' + a.exit);
        }
      } else {
        if (argv[0] === 'up') {
          const d = await sfk(['up', id, '--dry-run']);
          upFx = Object.assign({}, d, { id });
          check();
          if (d.blocked) throw new Error('the dry run says up is blocked');
          argv = argv.concat('--expect', d.plan);
        }
        const data = await job(argv, onLines);
        if (argv[0] === 'new') { made = id; madeData = data; }
        if (argv[0] === 'up') upData = data;
      }
      for (const s of mine()) {
        if (s.state === 'running') { s.state = 'done'; s.t1 = Date.now(); s.t0 = s.t0 || RUN.mark; }
        else if (s.state === 'pending') s.state = 'skipped';
      }
    } catch (x) {
      failed = FAILED[argv[0]] + ': ' + x.message;
      // sfk new rolls back before its error line, so an open rollback has finished.
      const open = mine().filter((s) => s.state === 'running');
      for (const s of open) if (s.name === 'rollback') { s.state = 'done'; s.t1 = Date.now(); } else s.state = 'fail';
      if (!open.some((s) => s.state === 'fail')) { const p = mine().find((s) => s.state === 'pending'); if (p) p.state = 'fail'; }
      break;
    }
  }
  onbeforeunload = null;
  clearInterval(tick);
  RUN.end = Date.now();
  RUN.failed = failed;
  renderProgress();
  fill($('p-end'), endBanner(id, failed, upData));
  $('create').textContent = failed ? (made === id ? 'Try again' : 'Run') : 'Done';
  if (failed) { BUSY = false; for (const f of $('form').elements) f.disabled = false; }
  check();
});
READY.then(() => {
  const hasCode = !!(SETTINGS && SETTINGS.open && SETTINGS.open.code);
  OPEN = [hasCode ? { flag: '--code', name: 'VS Code' } : null, moduleOn('sessions') ? { flag: '--claude', name: 'Claude' } : null].filter(Boolean);
  $('opt-open-row').hidden = !OPEN.length;
  $('opt-open').checked = !!OPEN.length;
  $('opt-open-text').textContent = 'Open ' + OPEN.map((o) => o.name).join(' and ');
  const s = rule();
  if (s.idPattern) fill($('ws-id-hint'), 'Up to ' + s.idMax + ' characters. The pattern comes from the stack’s ', code('stack.jsonc'), ': ', el('code', { textContent: s.idPattern }), '.');
  if (stackName) $('what').textContent = 'Worktrees of the stack’s repos, a port window and a stack of its own. Stack ' + stackName + '.';
  REPOS = stackRepos(STACKS);
  $('bases-note').hidden = !REPOS.length || REPOS.some((r) => Array.isArray(r.copy) || Array.isArray(r.setup));
  fill($('bases'), REPOS.length ? basesTable(REPOS, over, bad) : el('p', { className: 'small', textContent: 'The stack names no repos.' }));
  check();
  sfk(['ls']).then((rows) => {
    LS = rows;
    TAKEN = new Set(rows.map((r) => r.id));
    const main = rows.find((r) => r.id === 'main' && r.stack === stackName);
    ROOT = (main && main.root) || null;
    if (ROOT) fill($('what'), 'Worktrees of the repos in ', code(tilde(ROOT)), ', a port window and a stack of its own, under ', code(tilde(ROOT) + '/.workspaces/<id>'), '.' + (stackName ? ' Stack ' + stackName + '.' : ''));
    check();
  }, (e) => tell($('msg'), 'Couldn’t load the workspaces, so the page can’t tell which ids are taken: ' + e.message, true));
  if (moduleOn('targets')) sfk(['targets', 'main']).then((d) => {
    USES = (d.uses || []).filter((u) => u.targets.length > 1);
    $('targets').hidden = !USES.length;
    renderTargets();
  }, (e) => {
    $('targets').hidden = false;
    $('targets-sum').textContent = 'could not read them; the defaults apply';
    fill($('targets-list'), el('p', { className: 'err', textContent: 'Couldn’t read the targets: ' + e.message }));
  });
});
check();
`,
};
