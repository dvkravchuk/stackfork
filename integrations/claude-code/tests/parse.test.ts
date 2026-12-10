import { expect, test } from 'claude-code/testing'

import { ago, appStatus, appsCount, failingCount, hostPort, isDue, openFailure, ordered, parseOutcome, problemsOf, stateWords, toRows, workspaceOf } from '../hooks/register'

const ls = [
  { id: 'main', stack: 'acme', state: 'running', root: '/w', portStart: null, portEnd: null, dashboardUrl: 'https://d/main', apps: [{ service: 'web', url: 'http://l:4000/' }] },
  { id: 'login-a', stack: 'acme', state: 'stopped', root: '/w/.workspaces/login-a', portStart: 23200, portEnd: 23299, dashboardUrl: null, apps: [{ service: 'web', url: 'http://l:23200/' }] },
  { id: 'login', stack: 'acme', state: 'running', root: '/w/.workspaces/login', portStart: 23300, portEnd: 23399, dashboardUrl: 'https://d/login', apps: [] },
]

test('sfk output: the last line decides, stderr when there is no JSON', async () => {
  const progress = '{"schema":1,"type":"progress","step":"fetch"}\n'
  expect(parseOutcome(`${progress}{"schema":1,"type":"result","command":"ls","data":[]}\n`, '', 0)).toEqual({ ok: true, data: [] })
  expect(parseOutcome('{"schema":1,"type":"error","code":"invalid-id","message":"invalid workspace id"}', '', 1)).toEqual({
    ok: false,
    message: 'invalid workspace id',
  })
  expect(parseOutcome('', 'zsh: command not found: sfk\n', 127)).toEqual({ ok: false, message: 'zsh: command not found: sfk' })
})

test('sfk ls rows: a stopped workspace shows no app links', async () => {
  expect(toRows(ls).map(w => [w.id, w.isMain, w.apps.length])).toEqual([
    ['main', true, 1],
    ['login-a', false, 0],
    ['login', false, 0],
  ])
})

test('a session finds its workspace by the deepest root, not a lookalike name', async () => {
  expect(workspaceOf(ls, '/w/.workspaces/login-a/repos/Shop')?.id).toBe('login-a')
  expect(workspaceOf(ls, '/w/.workspaces/login')?.id).toBe('login')
  expect(workspaceOf(ls, '/w/Shop')?.id).toBe('main')
  expect(workspaceOf(ls, '/elsewhere')).toBeNull()
  expect(workspaceOf(ls, '/w/.workspaces/login-a')?.apps).toEqual([])
  expect(workspaceOf(ls, '/w')?.apps).toEqual([{ service: 'web', url: 'http://l:4000/' }])
})

test('polling is fast while something changes or right after an action, slow otherwise', async () => {
  expect(isDue(10_000, 8_000, 0, false)).toBe(false)
  expect(isDue(19_000, 9_000, 0, false)).toBe(true)
  expect(isDue(18_999, 9_000, 0, false)).toBe(false)
  expect(isDue(10_000, 6_500, 0, true)).toBe(true)
  expect(isDue(10_000, 6_500, 20_000, false)).toBe(true)
  expect(isDue(10_000, 8_000, 20_000, false)).toBe(false)
})

test('session age reads as minutes, hours, then days', async () => {
  expect([ago(30_000), ago(5 * 60_000), ago(90 * 60_000), ago(3 * 1440 * 60_000)]).toEqual(['now', '5m', '1h', '3d'])
})

test('sfk open: a target that did not open fails the action', async () => {
  expect(openFailure({ id: 'login-b', opened: [{ target: 'code', ok: true, detail: null }] })).toBeNull()
  expect(openFailure({ id: 'login-b', opened: [{ target: 'code', ok: false, detail: null }, { target: 'dashboard', ok: false, detail: 'not running' }] })).toBe(
    'code failed; not running',
  )
  expect(openFailure(undefined)).toBeNull()
})

test('rows: this session first, then running, then the rest in ls order', async () => {
  expect(ordered(toRows(ls), 'login-a').map(w => w.id)).toEqual(['login-a', 'main', 'login'])
  expect(ordered(toRows(ls), undefined).map(w => w.id)).toEqual(['main', 'login', 'login-a'])
})

const resource = (name: string, state: string, health: string | null) => ({ name, state, health, urls: [] })

test('an app is up, unhealthy, changing or stopped by its Aspire resource', async () => {
  expect(appStatus(resource('shop-web', 'Running', 'Healthy'))).toBe('up')
  expect(appStatus(resource('redis-local', 'Running', null))).toBe('up')
  expect(appStatus(resource('portal', 'Running', 'Unhealthy'))).toBe('unhealthy')
  expect(appStatus(resource('portal', 'Running', 'Degraded'))).toBe('unhealthy')
  expect(appStatus(resource('ledger', 'Starting', null))).toBe('changing')
  expect(appStatus(resource('ledger', 'Stopping', null))).toBe('changing')
  expect(appStatus(resource('shop-api', 'NotStarted', null))).toBe('stopped')
  expect(appStatus(resource('shop-api', 'FailedToStart', null))).toBe('stopped')
  expect(appStatus(undefined)).toBe('unknown')
})

test("an app that is down reads its Aspire state in words, so 'not started' means just that", async () => {
  expect(['NotStarted', 'FailedToStart', 'Exited', 'Stopping', 'RuntimeUnhealthy'].map(stateWords)).toEqual([
    'not started',
    'failed to start',
    'exited',
    'stopping',
    'runtime unhealthy',
  ])
})

test('apps count reads up/total only when some are down', async () => {
  const apps = [
    { service: 'shop-web', url: 'http://localhost:23103/' },
    { service: 'portal', url: 'http://localhost:23100/new' },
  ]
  expect(appsCount(apps, undefined)).toBe(' · 2 apps')
  expect(appsCount(apps, [resource('shop-web', 'Running', 'Healthy'), resource('portal', 'Running', 'Unhealthy')])).toBe(' · 2 apps')
  expect(appsCount(apps, [resource('shop-web', 'Running', 'Healthy'), resource('portal', 'NotStarted', null)])).toBe(' · 1/2 apps')
  expect(appsCount([], undefined)).toBe('')
})

test('host:port comes from the app URL', async () => {
  expect(hostPort('http://localhost:23100/new')).toBe('localhost:23100')
  expect(hostPort('https://portal-dev.example.com/')).toBe('portal-dev.example.com')
  expect(hostPort('not a url')).toBe('')
})

test('doctor counts what breaks this workspace and folds unreachable systems into the VPN line', async () => {
  const c = (name: string, status: string, detail: string, stack: string | null = 'acme') => ({ name, status, detail, stack })
  const checks = [
    c('git', 'ok', 'git version 2.54.0', null),
    c('yarn', 'fail', "yarn (missing, or 'yarn --version' fails)", null),
    c('vpn', 'fail', 'VPN ACME-DEV-VPN not connected'),
    c('hosting', 'warn', 'Stackfork.Hosting 1.0.0, stackfork 0.0.0'),
    c('check', 'fail', 'services.jsonc: broken'),
    c('hooks', 'fail', 'login-b: /old/node is gone; login-a: /old/cli.js is not this stackfork (stackfork heal)'),
    c('ports:pool', 'fail', 'no windows left'),
    c('dev-ledger', 'fail', 'http://192.0.2.50:9012  unreachable'),
    c('sql-dev', 'fail', '192.0.2.97:1433  unreachable'),
    c('login.microsoftonline.com:443', 'fail', 'unreachable'),
  ]
  expect(problemsOf(checks, ['services.jsonc: shop-web has no project'], 'login-b')).toEqual([
    { what: "yarn (missing, or 'yarn --version' fails)" },
    { what: 'VPN ACME-DEV-VPN not connected · +3 systems unreachable', fix: 'Turn the VPN on.' },
    { what: 'hooks: /old/node is gone', fix: 'Its guards are off until you run', cmd: 'sfk heal', after: 'in a terminal.' },
    { what: 'check: services.jsonc: shop-web has no project' },
  ])
  expect(problemsOf(checks.filter(x => x.name !== 'vpn' && x.name !== 'yarn'), [], 'login')).toEqual([])
})

test('the machine-wide count folds the systems behind a VPN that is down into the VPN, like the band', async () => {
  const c = (name: string, status: string, stack: string | null = 'acme') => ({ name, status, detail: '', stack })
  const checks = [c('vpn', 'fail'), c('dev-ledger', 'fail'), c('sql-dev', 'fail'), c('yarn', 'fail', null), c('hosting', 'warn'), c('playwright:browser', 'fail')]
  expect(failingCount(checks)).toBe(3)
  expect(failingCount(checks.filter(x => x.name !== 'vpn'))).toBe(4)
})
