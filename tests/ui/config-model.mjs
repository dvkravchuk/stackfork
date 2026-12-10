// The Config page's pure model (cli/src/ui/pages/configModel.ts). Usage: node tests/ui/config-model.mjs <built dist dir>
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const dist = process.argv[2];
if (!dist) { console.log('usage: node config-model.mjs <dist dir>'); process.exit(2); }
const M = await import(pathToFileURL(join(dist, 'ui/pages/configModel.js')).href);
const jsonc = createRequire(new URL('../../cli/package.json', import.meta.url))('jsonc-parser');
const repo = new URL('../../', import.meta.url);

let n = 0;
const fails = [];
const check = (name, fn) => { n++; try { fn(); } catch (e) { fails.push(`${name}: ${e.message}`); } };
const eq = (name, got, want) => check(name, () => assert.deepEqual(got, want));

const parse = t => {
  const errors = [];
  const v = jsonc.parse(t, errors, { allowTrailingComma: true });
  if (errors.length) throw new Error('bad JSONC: ' + JSON.stringify(errors[0]));
  return v;
};
const comments = t => { const c = []; jsonc.visit(t, { onComment: (o, l) => c.push(t.slice(o, o + l)) }); return c; };
const apply = (t, ops) => ops.reduce((s, o) => {
  try { return jsonc.applyEdits(s, jsonc.modify(s, o.path, o.remove ? undefined : o.value, { formattingOptions: { insertSpaces: true, tabSize: 2 } })); }
  catch (e) { throw new Error(`${JSON.stringify(o)}: ${e.message}`); }
}, t);

// diffOps
const { diffOps, units } = M;
eq('diffOps no change', diffOps({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 }), []);
eq('diffOps scalar', diffOps({ a: 1 }, { a: 2 }), [{ path: ['a'], value: 2 }]);
eq('diffOps key added', diffOps({ a: 1 }, { a: 1, b: { x: 1 } }), [{ path: ['b'], value: { x: 1 } }]);
eq('diffOps key removed', diffOps({ a: 1, b: 2 }, { a: 1 }), [{ path: ['b'], remove: true }]);
eq('diffOps nested', diffOps({ s: { w: { env: { A: 'x', B: 'y' } } } }, { s: { w: { env: { A: 'z', B: 'y' } } } }),
  [{ path: ['s', 'w', 'env', 'A'], value: 'z' }]);
eq('diffOps array append', diffOps({ r: ['a'] }, { r: ['a', 'b', 'c'] }), [{ path: ['r', 1], value: 'b' }, { path: ['r', 2], value: 'c' }]);
eq('diffOps array shrink is whole', diffOps({ r: ['a', 'b', 'c', 'd'], k: 1 }, { r: ['a', 'x'], k: 1 }), [{ path: ['r'], value: ['a', 'x'] }]);
eq('diffOps array emptied', diffOps({ r: ['a', 'b'] }, { r: [] }), [{ path: ['r'], value: [] }]);
eq('diffOps array of objects', diffOps({ r: [{ f: 'A', b: 'main' }] }, { r: [{ f: 'A', b: 'dev' }] }), [{ path: ['r', 0, 'b'], value: 'dev' }]);
eq('diffOps rename', diffOps({ env: { OLD: '1', K: '2' } }, { env: { K: '2', NEW: '1' } }),
  [{ path: ['env', 'OLD'], remove: true }, { path: ['env', 'NEW'], value: '1' }]);
eq('diffOps type change', diffOps({ p: { http: 1 } }, { p: { http: [1, 2] } }), [{ path: ['p', 'http'], value: [1, 2] }]);

// units
eq('units none', units({ a: { b: 1 } }, { a: { b: 1 } }), []);
eq('units cut to 4', units({ services: { w: { uses: { sql: { default: 'a', env: { X: '1' } } } } } },
  { services: { w: { uses: { sql: { default: 'b', env: { X: '2' } } } } } }), [['services', 'w', 'uses', 'sql']]);
eq('units rename is 2', units({ services: { w: { env: { A: '1' } } } }, { services: { w: { env: { B: '1' } } } }).length, 2);
eq('units empty object', units({ s: { w: { env: {} } } }, { s: { w: { env: { A: '1' } } } }), [['s', 'w', 'env'], ['s', 'w', 'env', 'A']]);

// Round trip: the ops, applied with jsonc modify, give the edited value and keep every comment.
const ACME_SERVICES = `{
  // Dashboard folders.
  "groups": {
    "backend": { "icon": "Server" }
  },
  "services": {
    // Local redis for every service.
    "redis-local": {
      "command": "redis-server",
      "args": ["--port", "{self.tcp.targetPort}"],
      "ports": { "tcp": 6379 },
      "autoStart": true
    },
    "shop-web": {
      "project": "Shop/src/Web/Web.csproj",
      "ports": { "http": 5001, "https": [5000, 5100, 5200] }, // pool: https on every workspace
      "workspacePorts": { "http": 3 },
      "health": "/health",
      "env": {
        "LOG_PATH": "logs",
        /* the old cache */
        "Redis:ConnectionString": "localhost:{redis-local.tcp.port}",
        "TZ": "America/New_York"
      },
      "uses": {
        "sql": { "default": "sql-dev" },
        "catalog": { "from": "catalog-api", "default": "repo", "env": { "Services:catalog-api:https:0": "{url}", "Services:catalog-api:ApiKey": "{apiKey}" }, "envByTarget": { "repo": {} } },
        // Auth0 tenant switch.
        "auth0": {
          "default": "repo",
          "envByTarget": {
            "repo": {},
            "sandbox": { "Auth0:EnvSlug": "sandbox", "Auth0:ClientSecret": "{secret:auth0-portal-sandbox}" }
          }
        }
      }
    },
    "shop-api": {
      "project": "Shop/src/Api/Api.csproj",
      "group": "shop-web",
      "url": "{self.http.url}/",
      "uses": {
        "sql": { "default": "sql-dev" }
      }
    },
    "catalog-api": {
      "yarn": "Acme.Services/catalog",
      "apiKey": "{secret:catalog-api-local}",
      "group": "backend",
      "env": { "DB": "{cs:catalog-postgres-local}" }
    }
  }
}
`;
const ACME_EXTERNALS = `{
  // Deployed APIs.
  "catalog-api": {
    "dev": { "url": "https://catalog.dev.example.com/", "apiKey": "{secret:catalog-api-dev}", "health": "/health" },
    "stage": { "url": "https://catalog.stage.example.com/", "apiKey": "{secret:catalog-api-stage}" }
  },
  /* Databases */
  "sql": {
    "env": { "ConnectionStrings:DefaultConnection": "{cs}" },
    "sql-dev": { "cs": "{cs:sql-dev}" }, // the shared dev box
    "sql-stage": { "cs": "{cs:sql-stage}" }
  },
  "rabbitmq": {
    "env": { "RabbitMq:Url": "{url}", "RabbitMq:Username": "{user}" },
    "local": { "url": "rabbitmq://localhost/{workspace}", "user": "{cs:rabbitmq-local:user}" },
    "dev": { "url": "{cs:rabbitmq-dev}", "user": "{cs:rabbitmq-dev:user}" }
  }
}
`;
const ACME_STACK = `{
  "name": "Acme.Stack",
  "repos": [
    // Main portal.
    { "folder": "Shop", "base": "development", "copy": ["Shop/appsettings.Local.json"], "setup": ["dotnet restore"] },
    { "folder": "Shop.Platform", "base": "development" },
    { "folder": "Ledger", "base": "main" } // read only
  ],
  "workspace": { "idPattern": "^[a-z0-9-]+$", "idMax": 24 },
  "hooks": [
    { "when": "service-bus-env-prefix=personal", "up": "echo {cfg:Personal:sbPrefixOwner}", "rm": "echo {workspace}" }
  ],
  // Cleanup on sfk rm.
  "rm": { "disposable": ["*.log"], "archive": ["logs"] }
}
`;
const ACME_PERSONAL = `{
  "Personal": { "sbPrefixOwner": "me" /* trailing */ },
  "Services": {
    // my overrides
    "shop-web": { "env": { "LOG_PATH": "logs/me" }, "uses": { "sql": { "default": "sql-dev" } } }
  }
}
`;

const edit = (text, fn) => { const d = parse(text); fn(d); return d; };
const roundTrip = (name, text, fn) => check(`round trip ${name}`, () => {
  const saved = parse(text), want = edit(text, fn);
  const ops = diffOps(saved, want);
  assert.ok(ops.length > 0, 'no ops');
  const out = apply(text, ops);
  assert.deepEqual(parse(out), want);
  assert.deepEqual(comments(out), comments(text));
});

roundTrip('acme services', ACME_SERVICES, d => {
  const w = d.services['shop-web'];
  w.env.LOG_PATH = 'logs/x';
  w.env.NEW_VAR = '{shop-api.http.url}';
  delete w.env.TZ;
  w.ports.https.push(5300);
  w.uses.sql.default = 'sql-stage';
  w.uses.rabbitmq = { default: 'dev' };
  w.uses.auth0.envByTarget.sandbox['Auth0:EnvSlug'] = 'sandbox2';
  d.services['shop-api'].autoStart = true;
  d.services['redis-local'].args.pop();
  delete d.services['catalog-api'].group;
});
roundTrip('acme services rename', ACME_SERVICES, d => {
  const e = d.services['catalog-api'].env;
  e.DATABASE = e.DB;
  delete e.DB;
});
roundTrip('acme externals', ACME_EXTERNALS, d => {
  d['catalog-api'].dev.health = '/alive';
  d.sql['sql-stage'].cs = '{cs:sql-stage-2}';
  d.rabbitmq.env['RabbitMq:Password'] = '{password}';
});
roundTrip('acme stack', ACME_STACK, d => {
  d.repos[0].setup.push('yarn install');
  d.repos[1].copy = ['a.json', 'b.json'];
  d.repos[2].base = 'develop';
  d.workspace.idMax = 30;
  d.hooks[0].up = 'echo hi';
  delete d.hooks[0].rm;
  d.rm.disposable = [];
});
roundTrip('acme personal', ACME_PERSONAL, d => {
  d.Personal.editor = 'code';
  d.Services['shop-web'].env.LOG_PATH = 'logs/me2';
  d.Services['shop-api'] = { env: { TZ: 'UTC' } };
});
for (const f of ['stack', 'services', 'externals', 'secrets.example'])
  roundTrip(`sample ${f}`, readFileSync(new URL(`samples/Sample.Stack/${f}.jsonc`, repo), 'utf8'), d => {
    d.zz = { list: [1, { a: 'b' }] };
    const k = Object.keys(d)[0];
    if (Array.isArray(d[k])) d[k].push('x'); else if (typeof d[k] === 'string') d[k] += '2'; else d[k].added = 'y';
  });
roundTrip('fixture externals', readFileSync(new URL('tests/fixtures/sample/externals.jsonc', repo), 'utf8'), d => {
  d.quotes.local.url = 'http://127.0.0.1:1/';
  delete d.broker.dev.admin;
  d.mailer.dev = { url: 'http://x/' };
});

// targetsOf
const docs = { 'services.jsonc': parse(ACME_SERVICES), 'externals.jsonc': parse(ACME_EXTERNALS), 'stack.jsonc': parse(ACME_STACK), 'personal.jsonc': parse(ACME_PERSONAL) };
const uses = docs['services.jsonc'].services['shop-web'].uses;
const names = ts => ts.map(t => t.name);
eq('targetsOf catalog', names(M.targetsOf(docs, 'shop-web', 'catalog', uses.catalog)), ['local', 'dev', 'stage', 'repo']);
eq('targetsOf auth0', names(M.targetsOf(docs, 'shop-web', 'auth0', uses.auth0)), ['repo', 'sandbox']);
eq('targetsOf sql', names(M.targetsOf(docs, 'shop-web', 'sql', uses.sql)), ['sql-dev', 'sql-stage']);
eq('targetsOf descs', M.targetsOf(docs, 'shop-web', 'catalog', uses.catalog).map(t => t.desc),
  ['runs in the workspace', 'externals.jsonc · catalog.dev.example.com', 'externals.jsonc · catalog.stage.example.com', 'envByTarget']);
const withLocal = { 'services.jsonc': { services: { rabbitmq: { command: 'x' } } }, 'externals.jsonc': docs['externals.jsonc'] };
eq('targetsOf external local replaces own', M.targetsOf(withLocal, 'a', 'rabbitmq', { default: 'dev' }),
  [{ name: 'local', desc: 'externals.jsonc · localhost' }, { name: 'dev', desc: 'externals.jsonc' }]);

// refs, segments, secret status
const refs = M.scanRefs(docs);
check('scanRefs path', () => assert.ok(refs.some(r => r.file === 'services.jsonc' && r.token === 'cs:catalog-postgres-local'
  && r.path.join('.') === 'services.catalog-api.env.DB')));
check('scanRefs arrays', () => assert.ok(refs.some(r => r.token === 'self.tcp.targetPort' && r.path.join('.') === 'services.redis-local.args.1')));
check('scanRefs stack', () => assert.ok(refs.some(r => r.file === 'stack.jsonc' && r.token === 'cfg:Personal:sbPrefixOwner')));
const sec = { Secrets: ['catalog-api-dev', 'old-key'], ConnectionStrings: ['sql-dev', 'rabbitmq-local', 'spare'] };
eq('secStatus set', M.secStatus('catalog-api-dev', 'Secrets', sec, refs), 'set');
eq('secStatus unused', M.secStatus('old-key', 'Secrets', sec, refs), 'unused');
eq('secStatus missing', M.secStatus('catalog-api-stage', 'Secrets', sec, refs), 'missing');
eq('secStatus cs set', M.secStatus('sql-dev', 'ConnectionStrings', sec, refs), 'set');
eq('secStatus cs part', M.secStatus('rabbitmq-local', 'ConnectionStrings', sec, refs), 'set');
eq('secStatus cs unused', M.secStatus('spare', 'ConnectionStrings', sec, refs), 'unused');
eq('segs', M.segs('localhost:{redis-local.tcp.port}/{secret:k}{url}'), [
  { text: 'localhost:' },
  { tok: 'redis-local.tcp.port', kind: 'svc', name: 'redis-local', prop: 'tcp.port' },
  { text: '/' },
  { tok: 'secret:k', kind: 'secret', name: 'k' },
  { tok: 'url', kind: 'var', name: 'url' }]);
eq('segs empty', M.segs(''), []);
eq('segs kinds', M.segs('{cs:a:user}{cfg:Personal:x}{self.apiKey}{stack.dir}{-ws}{workspace}').map(s => s.kind),
  ['cs', 'cfg', 'sfk', 'sfk', 'sfk', 'sfk']);

// entryOfMessage
const em = M.entryOfMessage;
eq('entry externals', em('externals.jsonc: quotes.dev.apiKey: {secret:quotes-dev}: missing Secrets:quotes-dev in secrets.jsonc or personal.jsonc.'), 'ext:quotes');
eq('entry secret', em('/Users/x/Acme.Stack/secrets.jsonc: Secrets:x: nothing references it'), 'sec:Secrets:x');
eq('entry unused secret, as sfk check words it', em('secrets.jsonc or personal.jsonc: Secrets:x: nothing references it ({secret:x}).'), 'sec:Secrets:x');
eq('entry services', em('services.jsonc: services.shop-web.uses.sql.default: no target x'), 'svc:shop-web');
eq('entry services bare', em('services.jsonc: shop-web has no project'), 'svc:shop-web');
eq('entry hooks', em('stack.jsonc: hooks[0]: "when" is required'), 'stack:hooks');
eq('entry personal', em('personal.jsonc: Services:nope: no such service'), 'per:Services');
eq('entry none', em('dotnet failed'), null);

// nameProblem
eq('name ok', M.nameProblem('shop-web.2_a', ['x']), null);
eq('name empty', M.nameProblem('', []), 'Type a name.');
check('name bad chars', () => assert.match(M.nameProblem('a b', []), /letters/));
check('name leading dash', () => assert.match(M.nameProblem('-a', []), /letters/));
eq('name taken any case', M.nameProblem('Web', ['web']), 'Web is already there.');
check('name env reserved', () => assert.match(M.nameProblem('ENV', [], true), /shared env/));
eq('name env only for environments', M.nameProblem('env', []), null);

// refsTo and renameIn
const R0 = () => ({
  'services.jsonc': { services: {
    api: { project: 'Api/src/Api.csproj', env: { SELF: '{api.http.url}' } },
    web: { yarn: 'Web', group: 'api', env: { API: '{api.https.url}/x', OTHER: '{apix.http.url}' },
      uses: { api: { default: 'local', env: { U: '{url}' } }, sql: { default: 'dev' }, db2: { from: 'sql', default: 'Dev', envByTarget: { dev: {}, x: {} } } } },
  } },
  'externals.jsonc': { sql: { env: { CS: '{cs}' }, dev: { cs: '{cs:sql-dev}' }, stage: { url: 'https://s.example.com' } } },
  'stack.jsonc': { repos: [{ folder: 'Api', base: 'main' }, { folder: 'Web', base: 'main' }], hooks: [{ when: 'db2=dev', up: 'x' }, { when: 'other=dev' }] },
  'personal.jsonc': { Services: { api: { env: {} }, web: { uses: { sql: { default: 'dev' } } } } },
});
const where = rs => rs.map(r => `${r.how}${r.self ? '*' : ''} ${r.where}`);
eq('refsTo svc', where(M.refsTo(R0(), 'svc', 'api')), [
  'from services.jsonc › services.web.uses.api',
  'token* services.jsonc › services.api.env.SELF',
  'token services.jsonc › services.web.env.API',
  'value services.jsonc › services.web.group',
  'key personal.jsonc › Services.api']);
eq('refsTo ext', where(M.refsTo(R0(), 'ext', 'sql')), ['from services.jsonc › services.web.uses.sql', 'from services.jsonc › services.web.uses.db2']);
eq('refsTo env', where(M.refsTo(R0(), 'env', 'dev', 'sql')), [
  'value services.jsonc › services.web.uses.sql.default',
  'value personal.jsonc › Services.web.uses.sql.default',
  'value services.jsonc › services.web.uses.db2.default',
  'key services.jsonc › services.web.uses.db2.envByTarget.dev',
  'when stack.jsonc › hooks.0.when']);
eq('refsTo repo', where(M.refsTo(R0(), 'repo', 'Api')), ['path services.jsonc › services.api.project']);
eq('refsTo nothing', M.refsTo(R0(), 'svc', 'nope'), []);

check('renameIn svc', () => {
  const before = R0(), { docs: d } = M.renameIn(before, 'svc', 'api', 'core');
  assert.deepEqual(before, R0());
  const s = d['services.jsonc'].services;
  assert.deepEqual(Object.keys(s), ['core', 'web']);
  assert.equal(s.core.env.SELF, '{core.http.url}');
  assert.deepEqual(s.web.uses.api, { default: 'local', env: { U: '{url}' }, from: 'core' });
  assert.equal(s.web.group, 'core');
  assert.deepEqual(s.web.env, { API: '{core.https.url}/x', OTHER: '{apix.http.url}' });
  assert.deepEqual(Object.keys(d['personal.jsonc'].Services), ['core', 'web']);
  assert.deepEqual(d['externals.jsonc'], R0()['externals.jsonc']);
});
check('renameIn ext', () => {
  const { docs: d } = M.renameIn(R0(), 'ext', 'sql', 'mssql');
  assert.deepEqual(Object.keys(d['externals.jsonc']), ['mssql']);
  assert.equal(d['services.jsonc'].services.web.uses.sql.from, 'mssql');
  assert.equal(d['services.jsonc'].services.web.uses.db2.from, 'mssql');
  assert.deepEqual(d['stack.jsonc'], R0()['stack.jsonc']);
});
check('renameIn env', () => {
  const { docs: d } = M.renameIn(R0(), 'env', 'dev', 'develop', 'sql');
  assert.deepEqual(Object.keys(d['externals.jsonc'].sql), ['env', 'develop', 'stage']);
  const u = d['services.jsonc'].services.web.uses;
  assert.equal(u.sql.default, 'develop');
  assert.equal(u.db2.default, 'develop');
  assert.deepEqual(Object.keys(u.db2.envByTarget), ['develop', 'x']);
  assert.equal(d['personal.jsonc'].Services.web.uses.sql.default, 'develop');
  assert.deepEqual(d['stack.jsonc'].hooks.map(h => h.when), ['db2=develop', 'other=dev']);
});
check('renameIn repo', () => {
  const { docs: d } = M.renameIn(R0(), 'repo', 'Api', 'Core');
  assert.deepEqual(d['stack.jsonc'].repos.map(r => r.folder), ['Core', 'Web']);
  assert.equal(d['services.jsonc'].services.api.project, 'Core/src/Api.csproj');
  assert.equal(d['services.jsonc'].services.web.yarn, 'Web');
});
check('round trip AA rename service', () => {
  const { docs: d } = M.renameIn(docs, 'svc', 'catalog-api', 'catalog');
  for (const [f, text] of [['services.jsonc', ACME_SERVICES], ['personal.jsonc', ACME_PERSONAL], ['externals.jsonc', ACME_EXTERNALS]]) {
    const out = apply(text, diffOps(parse(text), d[f]));
    assert.deepEqual(parse(out), d[f], f);
    assert.deepEqual(comments(out), comments(text), f);
  }
  assert.equal(d['services.jsonc'].services['shop-web'].uses.catalog.from, 'catalog');
  assert.equal(d['externals.jsonc']['catalog-api'].dev.url, 'https://catalog.dev.example.com/');
});

// extCheckName
const X = docs['externals.jsonc'];
eq('check name http', M.extCheckName('catalog-api', 'dev', X['catalog-api'].dev), 'dev-catalog-api');
eq('check name cs', M.extCheckName('sql', 'sql-dev', X.sql['sql-dev']), 'sql-dev');
eq('check name cs url', M.extCheckName('rabbitmq', 'dev', X.rabbitmq.dev), 'rabbitmq-dev');
eq('check name none', M.extCheckName('q', 'dev', { url: '/x' }), null);
eq('check name not an object', M.extCheckName('q', 'dev', 'x'), null);

// The page inlines modelFns with fn.toString(): together they must run alone, with no imports.
check('modelFns inline', () => {
  const exported = Object.entries(M).filter(([, v]) => typeof v === 'function').map(([k]) => k).sort();
  assert.deepEqual(M.modelFns.map(f => f.name).sort(), exported);
  const src = M.modelFns.map(f => f.toString()).join('\n');
  assert.doesNotMatch(src, /\b(import|export|require)\b/);
  const out = vm.runInNewContext(`${src}
JSON.stringify([diffOps({a:[1,2]}, {a:[1]}), units({a:1}, {a:2}), entryOfMessage('externals.jsonc: q.dev'), segs('{secret:a}'),
  targetsOf({'services.jsonc': {services: {q: {}}}, 'externals.jsonc': {}}, 's', 'q', {}), secStatus('a', 'Secrets', {Secrets: ['a']}, scanRefs({f: ['{secret:A}']})), clone({b: 1}),
  renameIn({'services.jsonc': {services: {a: {}, b: {env: {X: '{a.url}'}}}}}, 'svc', 'a', 'c').docs, extCheckName('x', 'd', {u: '{cs:k}'}), nameProblem('a', [])])`);
  assert.deepEqual(JSON.parse(out), [[{ path: ['a'], value: [1] }], [['a']], 'ext:q', [{ tok: 'secret:a', kind: 'secret', name: 'a' }],
    [{ name: 'local', desc: 'runs in the workspace' }], 'set', { b: 1 }, { 'services.jsonc': { services: { c: {}, b: { env: { X: '{c.url}' } } } } }, 'k', null]);
});

if (fails.length) { console.log(fails.join('\n')); console.log(`config-model: ${fails.length} of ${n} checks failed`); process.exit(1); }
console.log(`config-model ok (${n} checks)`);
