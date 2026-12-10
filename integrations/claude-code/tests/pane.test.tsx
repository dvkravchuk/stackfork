import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'stackfork',
  component: 'Pane',
  requestId: 'stackfork-workspaces',
  surface: 'desktop',
  props: { title: 'Workspaces', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

const ls = [
  { id: 'main', stack: 'acme', state: 'running', root: '/w', dashboardUrl: null },
  { id: 'old', stack: 'acme', state: 'stopped', root: '/w/.workspaces/old', dashboardUrl: null },
]

// sfk's answer by its arguments (without --json, the raw ones second); unanswered commands succeed with no data.
function fakeSfk(on: On, answer: (args: string[], raw: string[]) => { type: string; data?: unknown; message?: string } | undefined, isClockStill = true): void {
  on('command.register', () => ({ value: { command: 'workspace' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  if (isClockStill) {
    on('clock.now', () => ({ value: 0 }))
    on('clock.every', () => ({ value: undefined }))
  }
  on('process.run', (_, e) => {
    const line = answer(e.argv.slice(4).filter(a => a !== '--json'), e.argv.slice(4)) ?? { type: 'result', data: null }
    const exitCode = line.type === 'error' ? 1 : 0
    return { value: { stdout: JSON.stringify(line), stderr: '', exitCode, isStdoutTruncated: false, isStderrTruncated: false } }
  })
}

test('Remove asks first, shows why sfk rm refused, then removes anyway', async ($, on) => {
  const removes: string[][] = []
  fakeSfk(on, args => {
    if (args[0] === 'rm') removes.push(args)
    if (args[0] === 'ls') return { type: 'result', data: removes.length === 2 ? ls.slice(0, 1) : ls }
    if (args[0] === 'rm' && !args.includes('--force')) return { type: 'error', message: 'not removing old: Shop has uncommitted changes' }
    return undefined
  })
  await $.session.start({ cwd: '/w', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount(PANE)

  expect(await ui.find({ key: 'rm-main' })).toBeUndefined()
  await ui.press({ key: 'more-old' })
  await ui.press({ key: 'rm-old' })
  expect(await ui.find({ type: 'Text', text: /Remove old\?/ })).toBeDefined()

  await ui.press({ key: 'rm-yes-old' })
  expect(await ui.find({ type: 'Text', text: /uncommitted changes/ })).toBeDefined()
  expect((await ui.find({ key: 'rm-yes-old' }))?.text).toBe('Remove anyway')

  await ui.press({ key: 'rm-yes-old' })
  expect(removes).toEqual([['rm', 'old'], ['rm', 'old', '--force']])
  expect(await ui.find({ key: 'ws-old' })).toBeUndefined()
  await ui.unmount()
})

test('a workspace lists its Claude sessions, main does not, and a pick opens that session', async ($, on) => {
  const opens: string[][] = []
  fakeSfk(on, args => {
    if (args[0] === 'open') opens.push(args)
    if (args[0] === 'ls') return { type: 'result', data: ls }
    if (args[0] === 'sessions') return { type: 'result', data: { sessions: [{ id: 's1', title: 'Fix login', lastActivityAt: null }] } }
    return undefined
  })
  await $.session.start({ cwd: '/w', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount(PANE)

  expect(await ui.find({ key: 'sessions-main' })).toBeUndefined()
  await ui.select({ key: 'sessions-old', value: 's1' })
  expect(opens).toEqual([['open', 'old', '--claude', '--session', 's1']])
  await ui.unmount()
})

test('sessions for several workspaces load in one pass', async ($, on) => {
  let running = 0
  let most = 0
  const rows = [...ls, { ...ls[1]!, id: 'b', root: '/w/.workspaces/b' }, { ...ls[1]!, id: 'c', root: '/w/.workspaces/c' }]
  on('command.register', () => ({ value: { command: 'workspace' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: 0 }))
  on('clock.every', () => ({ value: undefined }))
  // Async, unlike fakeSfk, so the sessions calls can overlap.
  on('process.run', async (_, e) => {
    const args = e.argv.slice(4).filter(a => a !== '--json')
    let line: unknown = { type: 'result', data: null }
    if (args[0] === 'ls') line = { type: 'result', data: rows }
    if (args[0] === 'sessions') {
      most = Math.max(most, ++running)
      for (let i = 0; i < 20; i++) await Promise.resolve()
      running--
      line = { type: 'result', data: { sessions: [{ id: `s-${args[1]}`, title: `on ${args[1]}`, lastActivityAt: null }] } }
    }
    return { value: { stdout: JSON.stringify(line), stderr: '', exitCode: 0, isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/w', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount(PANE)

  expect(most).toBe(3)
  for (const id of ['old', 'b', 'c']) expect(await ui.find({ key: `sessions-${id}` })).toBeDefined()
  await ui.unmount()
})

test('doctor lists failures first, and what breaks this workspace puts ⚠ N above the prompt and opens there', async ($, on) => {
  const check = (name: string, status: string) => ({ name, status, detail: `${name} detail`, stack: 'acme' })
  fakeSfk(on, args => {
    if (args[0] === 'ls') return { type: 'result', data: ls }
    if (args[0] === 'doctor') return { type: 'result', data: { checks: [check('git', 'ok'), check('hosting', 'warn'), check('vpn', 'fail'), { ...check('hooks', 'fail'), detail: 'main: /x is gone (stackfork heal)' }] } }
    return undefined
  })
  await $.session.start({ cwd: '/w', surface: 'desktop', isInteractive: true })
  const pane = await $.ui.mount({ ...PANE, requestId: 'stackfork-doctor', props: { ...PANE.props, title: 'Doctor' } })

  expect((await pane.findAll({ type: 'Text', text: /^(fail|warn)$/ })).map(t => t.text)).toEqual(['fail', 'fail', 'warn'])
  expect(await pane.find({ type: 'Text', text: /1 ok/ })).toBeDefined()
  await pane.unmount()

  const band = await $.ui.mount({
    plugin: 'stackfork',
    component: 'AbovePrompt',
    surface: 'desktop',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: 80, scroll: PANE.props.scroll, view: {} },
  })
  expect(await band.find({ type: 'Text', text: '⚠ 2' })).toBeDefined()
  await band.press({ key: 'doctor' })
  expect(await band.find({ type: 'Text', text: 'hooks: /x is gone' })).toBeDefined()
  expect(await band.find({ type: 'Text', text: /sfk heal/ })).toBeDefined()
  expect(await band.find({ key: 'doctor-open' })).toBeDefined()
  await band.unmount()
})

const BAND = {
  plugin: 'stackfork',
  component: 'AbovePrompt',
  surface: 'desktop',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: 80, scroll: PANE.props.scroll, view: {} },
} as const

test('the band lists apps by their resources, starts one through sfk aspire, and keeps a failed action until Dismiss', async ($, on) => {
  const runs: string[][] = []
  const raws: string[][] = []
  const w = { id: 'a2', stack: 'acme', state: 'running', root: '/w/.workspaces/a2', dashboardUrl: 'https://localhost:1/login' }
  const apps = [
    { service: 'shop-web', url: 'http://localhost:23103/' },
    { service: 'portal', url: 'http://localhost:23100/new' },
  ]
  const resources = [
    { name: 'shop-web', state: 'Running', health: 'Healthy', urls: [] },
    { name: 'portal', state: 'NotStarted', health: null, urls: [] },
  ]
  fakeSfk(on, (args, raw) => {
    runs.push(args)
    raws.push(raw)
    if (args[0] === 'ls' && args[1] === 'a2') return { type: 'result', data: { ...w, apps, resources } }
    if (args[0] === 'ls') return { type: 'result', data: [{ ...ls[0], state: 'stopped' }, { ...w, apps }] }
    if (args[0] === 'open') return { type: 'result', data: { id: 'a2', opened: [{ target: 'code', ok: false, detail: null }] } }
    return undefined
  })
  await $.session.start({ cwd: '/w/.workspaces/a2', surface: 'desktop', isInteractive: true })
  const band = await $.ui.mount(BAND)

  await band.press({ key: 'apps' })
  expect(await band.find({ type: 'Text', text: 'running · 1/2 apps' })).toBeDefined()
  expect(await band.find({ key: 'restart-a2-shop-web' })).toBeUndefined()
  await band.press({ key: 'start-a2-portal' })
  expect(raws).toContainEqual(['aspire', '--ws', 'a2', 'resource', 'portal', 'start'])

  await band.press({ key: 'code' })
  expect(await band.find({ type: 'Text', text: /VS Code did not open: code failed/ })).toBeDefined()
  await band.press({ key: 'dismiss-a2' })
  expect(await band.find({ type: 'Text', text: /VS Code did not open/ })).toBeUndefined()

  await band.press({ key: 'more' })
  await band.press({ key: 'stop' })
  expect(await band.find({ type: 'Text', text: /Stop a2\?/ })).toBeDefined()
  expect(runs.some(a => a[0] === 'down')).toBe(false)
  await band.press({ key: 'stop-yes' })
  expect(runs).toContainEqual(['down', 'a2'])
  await band.unmount()
})

test('a failed refresh shows beside an action failure and clears alone; a new workspace whose Claude did not open is not ready', async ($, on) => {
  let isLsBroken = false
  const w = { id: 'a2', stack: 'acme', state: 'running', root: '/w/.workspaces/a2', dashboardUrl: null }
  fakeSfk(on, args => {
    if (args[0] === 'ls') return isLsBroken ? { type: 'error', message: 'aspire did not answer' } : { type: 'result', data: [ls[0], w] }
    if (args[0] === 'open' && args.includes('--code')) return { type: 'error', message: 'code is not installed' }
    if (args[0] === 'open') return { type: 'result', data: { id: 'x', opened: [{ target: 'claude', ok: false, detail: 'claude is not installed' }] } }
    return undefined
  })
  await $.session.start({ cwd: '/w/.workspaces/a2', surface: 'desktop', isInteractive: true })
  const band = await $.ui.mount(BAND)

  await band.press({ key: 'code' })
  const pane = await $.ui.mount(PANE)
  isLsBroken = true
  await pane.press({ key: 'refresh' })
  expect(await band.find({ type: 'Text', text: /Refresh failed: aspire did not answer/ })).toBeDefined()
  expect(await band.find({ type: 'Text', text: /VS Code did not open: code is not installed/ })).toBeDefined()
  isLsBroken = false
  await pane.press({ key: 'refresh' })
  expect(await band.find({ type: 'Text', text: /Refresh failed/ })).toBeUndefined()
  expect(await band.find({ type: 'Text', text: /VS Code did not open/ })).toBeDefined()
  await band.unmount()

  await pane.press({ key: 'new' })
  await pane.input({ key: 'new-id', text: 'x' })
  expect(await pane.find({ type: 'Text', text: /x: claude is not installed/ })).toBeDefined()
  await pane.unmount()
})

const a2 = { id: 'a2', stack: 'acme', state: 'running', root: '/w/.workspaces/a2', dashboardUrl: null, apps: [{ service: 'web', url: 'http://l:1/' }] }
const FOLLOW = ['/bin/zsh', '-lc', 'exec sfk "$@"', 'sfk', 'ls', '--follow', '--json']

// The world of a session beside sfk ls --follow: live.json files by path, each with its age, and the spawns it gets.
// live.lock sits beside each live.json unless noLock; a file with rows null cannot be read.
function fakeLive(on: On, files: Record<string, { ageMs: number; rows: unknown[] | null; resources: unknown; noLock?: boolean }>, follow: string) {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.env(on, { HOME: '/h' })
  const ls: string[][] = []
  const spawns: string[][] = []
  fakeSfk(on, args => (args[0] === 'ls' ? (ls.push(args), { type: 'result', data: [{ ...a2, state: 'stopped' }] }) : undefined), false)
  on('fs.stat', (_, e) => {
    const json = files[e.path.replace(/live\.lock$/, 'live.json')]
    const f = e.path.endsWith('live.lock') && json?.noLock ? undefined : json
    if (f === undefined) throw new Error(`stat ${e.path} failed: ENOENT`)
    return { value: { kind: 'file' as const, size: 1, mtimeMs: clock.now() - f.ageMs, isLink: false } }
  })
  on('fs.read', (_, e) => {
    if (files[e.path]?.rows === null) throw new Error(`read ${e.path} failed: EACCES`)
    return { value: JSON.stringify({ schema: 1, ...files[e.path] }) }
  })
  on('process.spawn', async function* (_, e) {
    if (e.argv.includes('doctor')) return { value: { code: 0, signal: null } }
    spawns.push([...e.argv])
    yield { stream: 'stdout' as const, text: `${follow}\n` }
    return { value: { code: 0, signal: null } }
  })
  return { clock, ls, spawns }
}

test('a fresh live.json fills the band and stops sfk ls polling and spawning', async ($, on) => {
  const { clock, ls, spawns } = fakeLive(on, { '/h/.stackfork/live.json': { ageMs: 1_000, rows: [a2], resources: { a2: [{ name: 'web', state: 'Running', health: null, urls: [] }] } } }, '')
  await $.session.start({ cwd: '/w/.workspaces/a2', surface: 'desktop', isInteractive: true })
  await clock.advance(1_000)
  const polled = ls.length
  await clock.advance(25_000)

  const band = await $.ui.mount(BAND)
  expect(await band.find({ type: 'Text', text: 'running · 1 apps' })).toBeDefined()
  expect(ls.length).toBe(polled)
  expect(spawns).toEqual([])
  await band.unmount()
})

test('a stale live.json falls back to sfk ls and starts the watcher once', async ($, on) => {
  const { clock, ls, spawns } = fakeLive(on, { '/h/.stackfork/live.json': { ageMs: 40_000, rows: [a2], resources: {} } }, '{"schema":1,"type":"live","path":"/h/.stackfork/live.json","pid":7}')
  await $.session.start({ cwd: '/w/.workspaces/a2', surface: 'desktop', isInteractive: true })
  await clock.advance(1_000)
  const polled = ls.length
  await clock.advance(30_000)

  expect(spawns).toEqual([FOLLOW])
  expect(ls.length).toBeGreaterThan(polled)
  const band = await $.ui.mount(BAND)
  expect(await band.find({ type: 'Text', text: 'stopped' })).toBeDefined()
  await band.unmount()
})

for (const [why, file] of [
  ['cannot be read', { ageMs: 1_000, rows: null, resources: {} }],
  ['has no live.lock beside it', { ageMs: 1_000, rows: [a2], resources: {}, noLock: true }],
] satisfies [string, Parameters<typeof fakeLive>[1][string]][]) {
  test(`a fresh live.json that ${why} leaves sfk ls polling on`, async ($, on) => {
    const { clock, ls } = fakeLive(on, { '/h/.stackfork/live.json': file }, '')
    await $.session.start({ cwd: '/w/.workspaces/a2', surface: 'desktop', isInteractive: true })
    await clock.advance(1_000)
    const polled = ls.length
    await clock.advance(25_000)

    expect(ls.length).toBeGreaterThan(polled)
  })
}

test('an answer that another watcher runs is not spawned again, and its file is read', async ($, on) => {
  const other = '{"schema":1,"type":"result","command":"ls","data":{"follow":"running","pid":42,"live":"/hub/live.json"}}'
  const { clock, spawns } = fakeLive(on, { '/hub/live.json': { ageMs: 500, rows: [a2], resources: {} } }, other)
  await $.session.start({ cwd: '/w/.workspaces/a2', surface: 'desktop', isInteractive: true })
  await clock.advance(70_000)

  expect(spawns).toEqual([FOLLOW])
  const band = await $.ui.mount(BAND)
  expect(await band.find({ type: 'Text', text: /^running/ })).toBeDefined()
  await band.unmount()
})

const DOCTOR_FOLLOW = ['/bin/zsh', '-lc', 'exec sfk "$@"', 'sfk', 'doctor', '--follow', '--json']
const DOCTOR_PANE = { ...PANE, requestId: 'stackfork-doctor', props: { ...PANE.props, title: 'Doctor' } } as const

// A session beside sfk doctor --follow: doctor.json (and doctor.lock) of that age, the sfk runs and the spawns.
function fakeDoctor(on: On, ageMs: number) {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.env(on, { HOME: '/h' })
  const runs: string[][] = []
  const spawns: string[][] = []
  const check = (name: string, status: string, stack: string | null) => ({ name, status, detail: `${name} detail`, stack })
  fakeSfk(on, args => {
    runs.push(args)
    if (args[0] === 'ls') return { type: 'result', data: [a2] }
    if (args[0] === 'doctor') return { type: 'result', data: { checks: [check('git', 'ok', null), check('sql-own', 'fail', 'acme')] } }
    return undefined
  }, false)
  on('fs.stat', (_, e) => {
    if (!/^\/h\/\.stackfork\/doctor\.(json|lock)$/.test(e.path)) throw new Error(`stat ${e.path} failed: ENOENT`)
    return { value: { kind: 'file' as const, size: 1, mtimeMs: clock.now() - ageMs, isLink: false } }
  })
  on('fs.read', () => ({
    value: JSON.stringify({ schema: 1, at: clock.now() - ageMs, checks: [check('git', 'ok', null), check('vpn', 'fail', 'acme'), check('sql-other', 'fail', 'other')] }),
  }))
  on('process.spawn', async function* (_, e) {
    spawns.push([...e.argv])
    return { value: { code: 0, signal: null } }
  })
  return { clock, runs, spawns, doctorSpawns: () => spawns.filter(a => a.includes('doctor')) }
}

test("a fresh doctor.json fills Doctor with this stack's rows, and neither sfk doctor nor a watcher runs", async ($, on) => {
  const { clock, runs, doctorSpawns } = fakeDoctor(on, 1_000)
  await $.session.start({ cwd: '/w/.workspaces/a2', surface: 'desktop', isInteractive: true })
  await clock.advance(30_000)

  const pane = await $.ui.mount(DOCTOR_PANE)
  expect((await pane.findAll({ type: 'Text', text: /^fail$/ })).length).toBe(1)
  expect(await pane.find({ type: 'Text', text: /sql-other/ })).toBeUndefined()
  await pane.unmount()
  expect(runs.filter(a => a[0] === 'doctor')).toEqual([])
  expect(runs.filter(a => a[0] === 'check')).toEqual([['check', 'a2']])
  expect(doctorSpawns()).toEqual([])
})

test('a stale doctor.json falls back to sfk doctor and starts the watcher at most once a minute', async ($, on) => {
  const { clock, runs, doctorSpawns } = fakeDoctor(on, 40_000)
  await $.session.start({ cwd: '/w/.workspaces/a2', surface: 'desktop', isInteractive: true })
  await clock.advance(30_000)
  expect(runs.filter(a => a[0] === 'doctor')).toEqual([['doctor', '--stack', 'acme']])
  expect(doctorSpawns()).toEqual([DOCTOR_FOLLOW])

  await clock.advance(31_000)
  expect(doctorSpawns()).toEqual([DOCTOR_FOLLOW, DOCTOR_FOLLOW])
  const pane = await $.ui.mount(DOCTOR_PANE)
  expect(await pane.find({ type: 'Text', text: /sql-own/ })).toBeDefined()
  await pane.unmount()
})

test('with Claude sessions off, the pane lists no sessions and a new workspace opens no Claude', async ($, on) => {
  const calls: string[][] = []
  fakeSfk(on, args => {
    calls.push(args)
    if (args[0] === 'ls') return { type: 'result', data: ls }
    if (args[0] === 'modules') return { type: 'result', data: [{ name: 'sessions', on: false, state: 'off' }] }
    if (args[0] === 'sessions') return { type: 'result', data: { sessions: [{ id: 's1', title: 'Fix login', lastActivityAt: null }] } }
    return undefined
  })
  await $.session.start({ cwd: '/w', surface: 'desktop', isInteractive: true })
  const band = await $.ui.mount(BAND)
  const pane = await $.ui.mount(PANE)

  expect(await pane.find({ key: 'sessions-old' })).toBeUndefined()
  expect(calls.filter(a => a[0] === 'sessions')).toEqual([])
  await pane.press({ key: 'new' })
  await pane.input({ key: 'new-id', text: 'x' })
  expect(calls.filter(a => a[0] === 'new' || a[0] === 'up' || a[0] === 'open')).toEqual([['new', 'x'], ['up', 'x']])
  await pane.unmount()
  await band.unmount()
})
