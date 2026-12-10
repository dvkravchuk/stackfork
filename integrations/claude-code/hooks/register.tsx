import { atom, read, update } from 'claude-code'
import type { Color, ElementTable, EngineInterface, Register } from 'claude-code'

import type { Apps, BandOpen, Busy, Check, Doctor, Failure, Here, Job, Problem, Removal, Resource, Row, RowOpen, SessionRow } from '../types'

const PANE = 'stackfork-workspaces'
const DOCTOR_PANE = 'stackfork-doctor'
const rows = atom({ plugin: 'stackfork', key: 'rows' } as const, [] as Row[])
const job = atom({ plugin: 'stackfork', key: 'job' } as const, null as Job | null)
const here = atom({ plugin: 'stackfork', key: 'here' } as const, null as Here | null)
const busy = atom({ plugin: 'stackfork', key: 'busy' } as const, null as Busy | null)
const removal = atom({ plugin: 'stackfork', key: 'removal' } as const, null as Removal | null)
const sessions = atom({ plugin: 'stackfork', key: 'sessions' } as const, {} as Record<string, SessionRow[]>)
const doctor = atom({ plugin: 'stackfork', key: 'doctor' } as const, { at: null, isRunning: false, checks: [], catalog: [] } as Doctor, { shape: 'catalog' })
const resources = atom({ plugin: 'stackfork', key: 'resources' } as const, {} as Record<string, Apps>)
const failures = atom({ plugin: 'stackfork', key: 'failures' } as const, {} as Record<string, Failure>)
const lsError = atom({ plugin: 'stackfork', key: 'lsError' } as const, null as string | null)
const bandOpen = atom({ plugin: 'stackfork', key: 'bandOpen' } as const, null as BandOpen | null)
const rowOpen = atom({ plugin: 'stackfork', key: 'rowOpen' } as const, null as RowOpen | null)
const isAdding = atom({ plugin: 'stackfork', key: 'isAdding' } as const, false)
const hasChrome = atom({ plugin: 'stackfork', key: 'hasChrome' } as const, false)
const hasSessions = atom({ plugin: 'stackfork', key: 'hasSessions' } as const, true)

type Outcome = { ok: true; data: unknown } | { ok: false; message: string }

type LsRow = {
  id: string
  stack: string | null
  state: string
  root: string
  dashboardUrl: string | null
  apps?: { service: string; url: string }[]
}

const failed = (e: unknown) => ({ ok: false as const, message: String(e) })

// A login shell, so sfk and what it starts (node, aspire, dotnet) get the user's PATH, which the app may not have.
// sfk aspire passes its arguments to aspire, which takes no --json: that run is judged by its exit code.
async function sfk($: EngineInterface, args: string[], timeoutMs = 60_000, isJson = true): Promise<Outcome> {
  const run = await $.process.run(['/bin/zsh', '-lc', 'exec sfk "$@"', 'sfk', ...args, ...(isJson ? ['--json'] : [])], { timeoutMs })
  return parseOutcome(run.stdout, run.stderr, run.exitCode)
}

export function parseOutcome(stdout: string, stderr: string, exitCode: number): Outcome {
  const last = stdout.trim().split('\n').at(-1) ?? ''
  try {
    const line = JSON.parse(last) as { type?: string; data?: unknown; message?: string }
    if (line.type === 'result') return { ok: true, data: line.data }
    if (line.type === 'error') return { ok: false, message: line.message ?? 'sfk failed' }
  } catch {}
  const why = stderr.trim().split('\n').at(-1) || last
  return exitCode === 0 ? { ok: true, data: undefined } : { ok: false, message: why || `sfk exited with ${exitCode}` }
}

// sfk open answers a result even when a target did not open.
export function openFailure(data: unknown): string | null {
  const bad = ((data as { opened?: { target: string; ok: boolean; detail: string | null }[] } | null)?.opened ?? []).filter(o => !o.ok)
  return bad.length === 0 ? null : bad.map(o => o.detail ?? `${o.target} failed`).join('; ')
}

const toHere = (w: LsRow): Here => ({
  id: w.id,
  stack: w.stack,
  isMain: w.id === 'main',
  root: w.root,
  state: w.state,
  dashboardUrl: w.dashboardUrl,
  apps: w.state === 'running' ? (w.apps ?? []) : [],
})

export function toRows(data: LsRow[]): Row[] {
  return data.map(toHere)
}

// The deepest root holding the session's folder: main's root holds every workspace too.
export function workspaceOf(data: LsRow[], cwd: string): Here | null {
  const inside = (root: string) => cwd === root || cwd.startsWith(root.endsWith('/') ? root : `${root}/`)
  const w = data.filter(x => x.root && inside(x.root)).sort((a, b) => b.root.length - a.root.length)[0]
  return w === undefined ? null : toHere(w)
}

export function ordered(list: Row[], hereId: string | undefined): Row[] {
  const rank = (w: Row) => (w.id === hereId ? 0 : w.state === 'running' ? 1 : 2)
  return [...list].sort((a, b) => rank(a) - rank(b))
}

export type AppStatus = 'up' | 'unhealthy' | 'changing' | 'stopped' | 'unknown'

export function appStatus(r: Resource | undefined): AppStatus {
  if (r === undefined) return 'unknown'
  if (r.state === 'Running') return r.health === null || r.health === 'Healthy' ? 'up' : 'unhealthy'
  return /^(Starting|Waiting|Building|Stopping)$/.test(r.state) ? 'changing' : 'stopped'
}

export const stateWords = (state: string) => state.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()

const isDown = (s: AppStatus) => s === 'changing' || s === 'stopped'

export const listOf = (a: Apps | undefined) => (Array.isArray(a) ? a : undefined)

export function appsCount(apps: Here['apps'], list: Resource[] | undefined): string {
  if (apps.length === 0) return ''
  const up = list === undefined ? apps.length : apps.filter(a => !isDown(appStatus(list.find(r => r.name === a.service)))).length
  return ` · ${up === apps.length ? up : `${up}/${apps.length}`} apps`
}

export function hostPort(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

const STACK_ROWS = new Set(['main-ports', 'hosting', 'hooks', 'local-settings', 'excluded-ports', 'stack'])

// The web UI's Health grouping: tools run before any stack is loaded (stack null), a name:check is a module's
// unless it ends in a port, and what is not tools, VPN, catalog or a stack row is an external system.
const isModule = (c: Check) => c.name.includes(':') && !/:[0-9]+$/.test(c.name)
const isExternal = (c: Check) => c.stack !== null && c.name !== 'vpn' && c.name !== 'check' && !STACK_ROWS.has(c.name) && !isModule(c)

// With the VPN down, the systems behind it are one problem, not one each.
export function failingCount(checks: Check[]): number {
  const failing = checks.filter(c => c.status === 'fail')
  return failing.some(c => c.name === 'vpn') ? failing.filter(c => !isExternal(c)).length : failing.length
}

export function problemsOf(checks: Check[], catalog: string[], id: string): Problem[] {
  const failing = checks.filter(c => c.status === 'fail' && !isModule(c))
  const external = failing.filter(isExternal).length
  const found: Problem[] = []
  for (const c of failing) {
    if (c.name === 'vpn') {
      const more = external === 0 ? '' : ` · +${external} system${external === 1 ? '' : 's'} unreachable`
      found.push({ what: `${c.detail}${more}`, fix: 'Turn the VPN on.' })
    } else if (c.name === 'hooks') {
      const mine = c.detail.replace(/ \(stackfork heal\)$/, '').split('; ').filter(p => p.startsWith(`${id}: `))
      const what = `hooks: ${mine.map(p => p.slice(id.length + 2)).join('; ')}`
      if (mine.length > 0) found.push({ what, fix: 'Its guards are off until you run', cmd: 'sfk heal', after: 'in a terminal.' })
    } else if (c.stack === null || STACK_ROWS.has(c.name)) found.push({ what: c.detail })
  }
  return [...found, ...catalog.map(e => ({ what: `check: ${e}` }))]
}

const isRunning = (j: Job | null) => j !== null && !j.isDone && j.error === undefined

let sessionCwd = ''
let isRefreshing = false
let hasRefreshed = false
let isDoctoring = false
let lastRefreshAt = 0
let fastUntil = 0

const FAST_MS = 3_000
const IDLE_MS = 10_000
const TICK_MS = 1_000
const FAST_AFTER_ACTION_MS = 30_000

// sfk ls asks Aspire about every stack (about 2 s), so polling is fast only while something changes.
export function isDue(now: number, lastAt: number, fastUntilAt: number, isChanging: boolean): boolean {
  return isChanging || now < fastUntilAt ? now - lastAt >= FAST_MS : now - lastAt >= IDLE_MS
}

const setFailure = ($: EngineInterface, id: string, f: Failure | null) =>
  update($, failures, all => {
    const { [id]: _, ...rest } = all
    return f === null ? rest : { ...rest, [id]: f }
  })

async function refresh($: EngineInterface, isForced = false): Promise<void> {
  if (isRefreshing || (isLive && !isForced)) return
  isRefreshing = true
  try {
    const ls = await sfk($, ['ls']).catch(failed)
    if (!ls.ok || !Array.isArray(ls.data)) {
      await update($, lsError, () => (ls.ok ? 'sfk ls gave no list' : ls.message))
      return
    }
    await apply($, ls.data as LsRow[])
  } finally {
    lastRefreshAt = await $.clock.now()
    isRefreshing = false
  }
}

async function apply($: EngineInterface, data: LsRow[]): Promise<void> {
  const mine = workspaceOf(data, sessionCwd)
  let old: Row[] = []
  await update($, rows, o => ((old = o), toRows(data)))
  await update($, here, () => mine)
  const row = await read($, rowOpen)
  const moved = (id: string | undefined) => id !== undefined && old.find(w => w.id === id)?.state !== data.find(w => w.id === id)?.state
  const kept = new Set([mine?.id, row?.what === 'apps' ? row.id : undefined].filter(id => data.some(w => w.id === id && w.state === 'running')))
  await update($, resources, r => Object.fromEntries(Object.entries(r).filter(([id]) => kept.has(id))))
  await update($, lsError, () => null)
  if (moved(mine?.id)) await update($, bandOpen, () => null)
  if (moved(row?.id)) await update($, rowOpen, () => null)
  hasRefreshed = true
}

type Live = { rows: LsRow[]; resources: Record<string, Resource[]> }

const LIVE_STALE_MS = 30_000
const WATCH_RETRY_MS = 60_000
let livePath: string | null = null
let liveMtime = 0
let isLive = false
// Ids whose resources live.json has: main only for the default stack, so two stacks' mains are polled.
let liveIds = new Set<string>()
let isWatching = false
let watchedAt: number | null = null

// sfk ls --follow keeps <hub>/live.json current for every session on the machine; its first line or its
// answer that another one runs names the file.
function livePathIn(out: string): string | null {
  for (const line of out.split('\n')) {
    try {
      const x = JSON.parse(line) as { type?: string; path?: string; data?: { live?: string } }
      const path = x.type === 'live' ? x.path : x.type === 'result' ? x.data?.live : undefined
      if (path) return path
    } catch {}
  }
  return null
}

// A watcher that exits removes live.lock at once; live.json only ages out.
async function readLive($: EngineInterface): Promise<boolean> {
  const path = livePath
  const stat = path === null ? null : await $.fs.stat(path).catch(() => null)
  const lock = path === null ? null : await $.fs.stat(path.replace(/live\.json$/, 'live.lock')).catch(() => null)
  isLive = stat !== null && lock !== null && (await $.clock.now()) - stat.mtimeMs < LIVE_STALE_MS
  if (!isLive || path === null || stat === null || stat.mtimeMs === liveMtime) return isLive
  liveMtime = stat.mtimeMs
  try {
    const live = JSON.parse(await $.fs.read(path)) as Live
    await apply($, live.rows)
    await update($, resources, r => ({ ...r, ...live.resources }))
    liveIds = new Set(Object.keys(live.resources).filter(id => live.rows.filter(w => w.id === id).length === 1))
  } catch {
    liveMtime = 0
    isLive = false
  }
  return isLive
}

async function watch($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  if (isWatching || (watchedAt !== null && now - watchedAt < WATCH_RETRY_MS)) return
  isWatching = true
  watchedAt = now
  let out: string | null = ''
  try {
    for await (const c of $.process.spawn({ argv: ['/bin/zsh', '-lc', 'exec sfk "$@"', 'sfk', 'ls', '--follow', '--json'] })) {
      if (out === null || c.stream !== 'stdout') continue
      out += c.text
      const path = livePathIn(out)
      if (path !== null) (livePath = path), (out = null)
    }
  } catch {
  } finally {
    isWatching = false
  }
}

// After an action the watcher rewrites live.json within a moment; sfk ls runs only when it did not.
async function settle($: EngineInterface): Promise<void> {
  if (isLive) {
    const at = liveMtime
    await $.clock.sleep(2_000)
    if ((await readLive($)) && liveMtime !== at) return
  }
  await refresh($, true)
}

const resourcesAt: Record<string, number> = {}

// sfk ls <id> asks Aspire for every resource: at the slow cadence, or at once after Apps opens or an app starts.
async function loadResources($: EngineInterface, id: string, isNow = false): Promise<void> {
  if (isLive && liveIds.has(id)) return
  const now = await $.clock.now()
  const at = resourcesAt[id]
  if (!isNow && at !== undefined && now - at < IDLE_MS) return
  resourcesAt[id] = now
  const out = await sfk($, ['ls', id]).catch(failed)
  const list = out.ok ? (out.data as { resources?: Resource[] } | null)?.resources : undefined
  await update($, resources, r => ({ ...r, [id]: list ?? { error: out.ok ? 'sfk ls gave no resources' : out.message } }))
}

let modulesAt: number | null = null

// The Chrome button and the Claude sessions need it; a module is turned on or off rarely.
async function loadModules($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  if (modulesAt !== null && now - modulesAt < 60_000) return
  modulesAt = now
  const mods = await sfk($, ['modules']).catch(failed)
  if (!mods.ok || !Array.isArray(mods.data)) return
  const list = mods.data as { name: string; on: boolean; state: string }[]
  await update($, hasChrome, () => list.some(m => m.name === 'playwright' && m.on && m.state === 'ready'))
  await update($, hasSessions, () => list.some(m => m.name === 'sessions' && m.on))
}

async function speedUp($: EngineInterface): Promise<void> {
  fastUntil = (await $.clock.now()) + FAST_AFTER_ACTION_MS
}

async function tick($: EngineInterface): Promise<void> {
  if (!(await readLive($))) void watch($)
  if (!(await readDoctor($))) void watchDoctor($)
  const w = await read($, here)
  const isChanging =
    (await read($, busy)) !== null || isRunning(await read($, job)) || (w !== null && w.state !== 'running' && w.state !== 'stopped')
  if (isDue(await $.clock.now(), lastRefreshAt, fastUntil, isChanging)) await refresh($)
  if (hasRefreshed) void runDoctor($, DOCTOR_MS)
  void loadModules($)
  if (w?.state === 'running') void loadResources($, w.id)
}

type DoctorFile = { at: number | null; checks: Check[]; error?: string }

const DOCTOR_FOLLOW = ['/bin/zsh', '-lc', 'exec sfk "$@"', 'sfk', 'doctor', '--follow', '--json']
let doctorPath: string | null = null
let doctorMtime = 0
let isDoctorLive = false
let doctorWatchedAt: number | null = null
let catalogAt: number | null = null

// sfk doctor --follow keeps <hub>/doctor.json current for every session, as ls --follow does live.json. A run of this
// session's own (Run again) stays until the watcher's next probe of the systems.
async function readDoctor($: EngineInterface): Promise<boolean> {
  const path = doctorPath
  const stat = path === null ? null : await $.fs.stat(path).catch(() => null)
  const lock = path === null ? null : await $.fs.stat(path.replace(/doctor\.json$/, 'doctor.lock')).catch(() => null)
  isDoctorLive = stat !== null && lock !== null && (await $.clock.now()) - stat.mtimeMs < LIVE_STALE_MS
  if (!isDoctorLive || path === null || stat === null || stat.mtimeMs === doctorMtime) return isDoctorLive
  doctorMtime = stat.mtimeMs
  try {
    const f = JSON.parse(await $.fs.read(path)) as DoctorFile
    const stack = (await read($, here))?.stack
    const checks = f.checks.filter(c => c.stack === null || !stack || c.stack === stack)
    const at = f.at
    if (at !== null) await update($, doctor, d => (d.at !== null && d.at > at ? d : { at, isRunning: false, checks, catalog: d.catalog, ...(f.error ? { error: f.error } : {}) }))
  } catch {
    doctorMtime = 0
    isDoctorLive = false
  }
  return isDoctorLive
}

async function watchDoctor($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  if (doctorWatchedAt !== null && now - doctorWatchedAt < WATCH_RETRY_MS) return
  doctorWatchedAt = now
  try {
    for await (const _ of $.process.spawn({ argv: DOCTOR_FOLLOW })) {
    }
  } catch {}
}

const DOCTOR_MS = 15 * 60_000

// Without a fresh doctor.json, sfk doctor probes every external system (about 12 s): at start, every 15 minutes, on an
// open pane, and when asked. With one, only this workspace's sfk check runs here, at the same times.
async function runDoctor($: EngineInterface, maxAgeMs: number): Promise<void> {
  const last = await read($, doctor)
  const now = await $.clock.now()
  const fromFile = isDoctorLive && maxAgeMs > 0
  const lastAt = fromFile ? catalogAt : last.at
  if (isDoctoring || (lastAt !== null && now - lastAt < maxAgeMs)) return
  isDoctoring = true
  catalogAt = now
  if (!fromFile) await update($, doctor, d => ({ ...d, isRunning: true }))
  const w = await read($, here)
  const [out, check] = await Promise.all([
    fromFile ? null : sfk($, ['doctor', ...(w?.stack ? ['--stack', w.stack] : [])], 180_000).catch(failed),
    w === null ? null : sfk($, ['check', w.id]).catch(failed),
  ])
  isDoctoring = false
  const catalog = check === null ? [] : check.ok ? ((check.data as { errors?: string[] } | null)?.errors ?? []) : last.catalog
  if (out === null) {
    await update($, doctor, d => ({ ...d, catalog }))
    return
  }
  const checks = out.ok ? ((out.data as { checks?: Check[] } | null)?.checks ?? []) : last.checks
  await update($, doctor, () => ({ at: now, isRunning: false, checks, catalog, ...(out.ok ? {} : { error: out.message }) }))
}

const RANK: Record<string, number> = { fail: 0, warn: 1, off: 2, skip: 3 }

export function problems(checks: Check[]): Check[] {
  return checks.filter(c => c.status !== 'ok').sort((a, b) => (RANK[a.status] ?? 4) - (RANK[b.status] ?? 4))
}

function openDoctor($: EngineInterface): void {
  void $.ui.open({ id: DOCTOR_PANE, title: 'Doctor', focus: true })
}

// A run cut off by a code reload left isRunning stored; only this load's own run counts.
const checked = (d: Doctor, now: number) => {
  const age = d.at === null ? null : ago(now - d.at).replace(/m$/, ' min')
  return d.isRunning && isDoctoring ? 'Checking…' : age === null ? 'Not checked yet' : `Checked ${age === 'now' ? 'just now' : `${age} ago`}`
}

type ActOptions = { timeoutMs?: number; isJson?: boolean; onFail?: (message: string) => Promise<unknown> }

// One action at a time: a press while another runs says so on its workspace instead of doing nothing.
async function claim($: EngineInterface, id: string, label: string): Promise<boolean> {
  let held = null as Busy | null
  await update($, busy, b => ((held = b), b ?? { id, label }))
  if (held === null) return true
  await setFailure($, id, { what: 'Not now', message: `${held.id} is still ${held.label}` })
  return false
}

// True when it ran and succeeded. A failure stays on its workspace until the next action there.
async function act(
  $: EngineInterface,
  id: string,
  label: string,
  what: string,
  args: string[],
  { timeoutMs = 60_000, isJson = true, onFail }: ActOptions = {},
): Promise<boolean> {
  if (!(await claim($, id, label))) return false
  await speedUp($)
  await setFailure($, id, null)
  const out = await sfk($, args, timeoutMs, isJson).catch(failed)
  const message = out.ok ? openFailure(out.data) : out.message
  if (message !== null) await (onFail ?? (m => setFailure($, id, { what, message: m })))(message)
  await update($, busy, () => null)
  await speedUp($)
  await settle($)
  return message === null
}

const up = ($: EngineInterface, id: string) => act($, id, 'starting', 'Up failed', ['up', id], { timeoutMs: 600_000 })
const down = ($: EngineInterface, id: string) => act($, id, 'stopping', 'Stop failed', ['down', id], { timeoutMs: 120_000 })
const openCode = ($: EngineInterface, id: string) => act($, id, 'opening VS Code', 'VS Code did not open', ['open', id, '--code'])

async function runResource($: EngineInterface, id: string, name: string, verb: 'start' | 'restart'): Promise<void> {
  const word = verb === 'start' ? 'Start' : 'Restart'
  const args = ['aspire', '--ws', id, 'resource', name, verb]
  await act($, id, `${verb === 'start' ? 'starting' : 'restarting'} ${name}`, `${word} ${name} failed`, args, { timeoutMs: 300_000, isJson: false })
  await loadResources($, id, true)
}

// rm refuses a workspace with unsaved work; its reason stays on the row until Remove anyway or Cancel.
async function remove($: EngineInterface, id: string, isForced: boolean): Promise<void> {
  const args = ['rm', id, ...(isForced ? ['--force'] : [])]
  const isDone = await act($, id, 'removing', 'Remove failed', args, { timeoutMs: 600_000, onFail: error => update($, removal, () => ({ id, error })) })
  if (isDone) await update($, removal, () => null)
}

async function create($: EngineInterface, raw: string): Promise<void> {
  const id = raw.trim()
  if (id === '' || isRunning(await read($, job))) return
  await speedUp($)
  const steps: [string, string[], number][] = [
    ['creating worktrees', ['new', id], 600_000],
    ['starting the stack', ['up', id], 600_000],
    ['opening Claude', ['open', id, '--claude'], 60_000],
  ]
  if (!(await read($, hasSessions))) steps.pop()
  for (const [step, args, timeoutMs] of steps) {
    await update($, job, () => ({ id, step }))
    const out = await sfk($, args, timeoutMs).catch(failed)
    const error = out.ok ? openFailure(out.data) : out.message
    if (error !== null) {
      await update($, job, () => ({ id, step, error }))
      await settle($)
      return
    }
  }
  await update($, job, () => ({ id, step: 'done', isDone: true }))
  $.ui.toast(`Workspace ${id} is ready`)
  await speedUp($)
  await settle($)
}

const SESSIONS_MS = 30_000
let sessionsAt: number | null = null
let isLoadingSessions = false

// Called while the pane draws, so only then: sfk sessions starts node once per workspace, all at once.
async function loadSessions($: EngineInterface, ids: string[]): Promise<void> {
  const now = await $.clock.now()
  if (isLoadingSessions || (sessionsAt !== null && now - sessionsAt < SESSIONS_MS)) return
  if (!(await read($, hasSessions))) {
    await update($, sessions, () => ({}))
    return
  }
  isLoadingSessions = true
  sessionsAt = now
  try {
    const found: Record<string, SessionRow[]> = {}
    await Promise.all(ids.map(async id => {
      const out = await sfk($, ['sessions', id]).catch(() => null)
      if (out?.ok !== true) return
      const list = (out.data as { sessions?: { id: string; title?: string; lastActivityAt: string | null }[] } | null)?.sessions ?? []
      found[id] = list.map(s => ({ id: s.id, title: s.title || s.id, at: s.lastActivityAt }))
    }))
    await update($, sessions, () => found)
  } finally {
    isLoadingSessions = false
  }
}

export function ago(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  return minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`
}

// From the workspace root, playwright-cli sees the same browsers as the session's own calls and reads .playwright/cli.config.json on open.
function playwright($: EngineInterface, cwd: string, args: string[], timeoutMs = 30_000) {
  return $.process.run(['/bin/zsh', '-lc', 'exec playwright-cli "$@"', 'playwright-cli', ...args, '--json'], { cwd, timeoutMs })
}

const BROWSER_PID =
  "async page => (await (await page.context().browser().newBrowserCDPSession()).send('SystemInfo.getProcessInfo')).processInfo.find(p => p.type === 'browser').id"

// Activating "Google Chrome" by name picks any of its instances; System Events raises this browser's own process.
const RAISE = ['-e', 'on run a', '-e', 'tell application "System Events" to set frontmost of (first process whose unix id is (item 1 of a as integer)) to true', '-e', 'end run']

// This session's browser named <workspace>-<first 4 of the session id> (main: playwright-cli's
// default); else one another session has open in that workspace; else this session's, opened.
async function showBrowser($: EngineInterface, w: Here): Promise<void> {
  if (!(await claim($, w.id, 'opening Chrome'))) return
  await setFailure($, w.id, null)
  try {
    const own = w.isMain ? 'default' : `${w.id}-${(await $.session.id()).slice(0, 4)}`
    const list = await playwright($, w.root, ['list'])
    const open = (JSON.parse(list.stdout) as { browsers: { name: string }[] }).browsers.map(b => b.name)
    const name = open.includes(own) ? own : (open[0] ?? own)
    if (!open.includes(name)) {
      const opened = await playwright($, w.root, [`-s=${name}`, 'open'], 60_000)
      if (opened.exitCode !== 0) throw new Error(opened.stderr.trim() || opened.stdout.trim())
    }
    const code = await playwright($, w.root, [`-s=${name}`, 'run-code', BROWSER_PID])
    const pid = (JSON.parse(code.stdout) as { result: string }).result
    await $.process.run(['/usr/bin/osascript', ...RAISE, pid])
  } catch (e) {
    await setFailure($, w.id, { what: 'Chrome did not open', message: String(e) })
  } finally {
    await update($, busy, () => null)
  }
}

function openPane($: EngineInterface): void {
  void $.ui.open({ id: PANE, title: 'Workspaces', focus: true })
  void refresh($)
}

async function openNew($: EngineInterface): Promise<void> {
  await update($, isAdding, () => true)
  openPane($)
}

type UI = Pick<ElementTable, 'Box' | 'Text' | 'Button' | 'Link'>

const dotOf = (w: Row, isBusy: boolean): [string, Color] =>
  isBusy || (w.state !== 'running' && w.state !== 'stopped') ? ['●', 'warning'] : w.state === 'running' ? ['●', 'success'] : ['○', 'subtle']

const stateOf = (w: Row, doing: Busy | null, apps: Apps | undefined) =>
  doing?.id === w.id ? `${doing.label}…` : `${w.state}${w.state === 'running' ? appsCount(w.apps, listOf(apps)) : ''}`

const APP_DOT: Record<AppStatus, [string, Color]> = {
  up: ['●', 'success'],
  unhealthy: ['●', 'error'],
  changing: ['●', 'warning'],
  stopped: ['○', 'subtle'],
  unknown: ['●', 'subtle'],
}

function appList($: EngineInterface, { Box, Text, Button, Link }: UI, w: Row, apps: Apps | undefined) {
  const list = listOf(apps)
  return (
    <Box key={`apps-${w.id}`} flexDirection="column" paddingLeft={2}>
      {w.dashboardUrl !== null && (
        <Box gap={1} alignItems="center">
          <Text color="success">●</Text>
          <Box minWidth={14}>
            <Link href={w.dashboardUrl} label="Aspire UI" />
          </Box>
          <Text dimColor>every resource, logs, traces</Text>
        </Box>
      )}
      {w.apps.map(a => {
        const r = list?.find(x => x.name === a.service)
        const s = appStatus(r)
        const [dot, color] = APP_DOT[s]
        return (
          <Box key={`app-${w.id}-${a.service}`} gap={1} alignItems="center">
            <Text color={color}>{dot}</Text>
            <Box minWidth={14}>{isDown(s) ? <Text dimColor>{a.service}</Text> : <Link href={a.url} label={a.service} />}</Box>
            {!isDown(s) && (
              <Text dimColor mono>
                {hostPort(a.url)}
              </Text>
            )}
            {s === 'unhealthy' && <Text color="error">unhealthy</Text>}
            {s === 'unhealthy' && (
              <Button key={`restart-${w.id}-${a.service}`} label="Restart" onPress={() => runResource($, w.id, a.service, 'restart')} />
            )}
            {r !== undefined && isDown(s) && <Text dimColor>{`${stateWords(r.state)}${s === 'changing' ? '…' : ''}`}</Text>}
            {s === 'stopped' && <Button key={`start-${w.id}-${a.service}`} label="Start" onPress={() => runResource($, w.id, a.service, 'start')} />}
          </Box>
        )
      })}
      {apps !== undefined && !Array.isArray(apps) && (
        <Text color="error" wrap="wrap">
          ✕ App states not read: {apps.error}
        </Text>
      )}
    </Box>
  )
}

function failureLine({ Box, Text, Button }: UI, key: string, f: Failure | undefined, onDismiss: () => unknown) {
  if (f === undefined) return null
  return (
    <Box key={`failure-${key}`} gap={1} alignItems="center">
      <Text color="error" wrap="wrap">
        ✕ {f.what}: {f.message}
      </Text>
      <Box flexGrow={1} />
      <Button key={`dismiss-${key}`} label="Dismiss" dimColor onPress={onDismiss} />
    </Box>
  )
}

const refreshFailure = (message: string | null): Failure | undefined => (message === null ? undefined : { what: 'Refresh failed', message })

const toggleBand = ($: EngineInterface, what: BandOpen) =>
  update($, bandOpen, b => (b === what || (what === 'more' && b === 'stop') ? null : what))

const toggleRow = async ($: EngineInterface, id: string, what: RowOpen['what']) => {
  await update($, removal, () => null)
  await update($, rowOpen, r => (r?.id === id && (r.what === what || (what === 'more' && r.what === 'stop')) ? null : { id, what }))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    sessionCwd = e.cwd
    const home = await $.env.get('HOME').catch(() => undefined)
    const hub = (await $.env.get('STACKFORK_HOME').catch(() => undefined)) ?? (home && `${home}/.stackfork`)
    livePath ??= hub ? `${hub}/live.json` : null
    doctorPath ??= hub ? `${hub}/doctor.json` : null
    // A reload ends the action that set these, so nothing would ever clear them.
    await update($, busy, () => null)
    await update($, job, j => (j === null || j.isDone || j.error !== undefined ? j : { ...j, error: 'stopped by a reload of the mod' }))
    await $.command.register({ name: 'workspace', description: 'Create or open a stackfork workspace' })
    void refresh($)
    $.clock.every(TICK_MS, () => void tick($))
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    void refresh($)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    void refresh($)
    return next(e)
  })

  on('command.run', { command: 'workspace' }, async ($, e) => {
    await $.ui.open({ id: PANE, title: 'Workspaces' })
    void refresh($)
    if (e.args.trim() !== '') void create($, e.args)
    return { text: e.args.trim() === '' ? 'Workspaces pane opened.' : `Creating workspace ${e.args.trim()}.` }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const all = await read($, rows)
    const w = (await read($, here)) ?? workspaceOf(all, sessionCwd)
    const stale = refreshFailure(await read($, lsError))
    const staleLine = failureLine(ui, 'ls', stale, () => update($, lsError, () => null))

    if (all.length === 0) return staleLine ?? next(e)
    if (w === null) return next(e)

    const doing = await read($, busy)
    const d = await read($, doctor)
    const list = (await read($, resources))[w.id]
    const open = await read($, bandOpen)
    const isChrome = await read($, hasChrome)
    const found = problemsOf(d.checks, d.catalog, w.id)
    const isUp = w.state === 'running'
    const isBusy = doing?.id === w.id
    const [dot, color] = dotOf(w, isBusy)
    const closeBand = () => update($, bandOpen, () => null)

    return (
      <Box flexDirection="column" gap={1}>
        <Box gap={1} alignItems="center">
          <Text color={color}>{dot}</Text>
          <Text weight="semibold">{w.id}</Text>
          <Text dimColor>{stateOf(w, doing, list)}</Text>
          <Box flexGrow={1} />
          {!w.isMain && <Button key="code" label="VS Code" onPress={() => openCode($, w.id)} />}
          {isUp && isChrome && <Button key="chrome" label="Chrome" onPress={() => showBrowser($, w)} />}
          {isUp && (
            <Button
              key="apps"
              label={open === 'apps' ? 'Apps ▴' : 'Apps ▾'}
              onPress={async () => {
                await toggleBand($, 'apps')
                await loadResources($, w.id, true)
              }}
            />
          )}
          {w.state === 'stopped' && !isBusy && <Button key="up" variant="primary" label="Up" onPress={() => up($, w.id)} />}
          {found.length > 0 && (
            <Button key="doctor" onPress={() => toggleBand($, 'doctor')}>
              <Text color="error">⚠ {found.length}</Text>
            </Button>
          )}
          <Button key="more" label="⋯" onPress={() => toggleBand($, 'more')} />
        </Box>
        {open === 'apps' && isUp && appList($, ui, w, list)}
        {open === 'doctor' && found.length > 0 && (
          <Box flexDirection="column" gap={1} paddingLeft={2}>
            {found.slice(0, 4).map((p, i) => (
              <Box key={`problem-${i}`} gap={1}>
                <Text color="error">✕</Text>
                <Box flexDirection="column">
                  <Text wrap="wrap">{p.what}</Text>
                  {p.fix !== undefined && (
                    <Text dimColor size="footnote" wrap="wrap">
                      {p.fix}
                      {p.cmd !== undefined && <Text mono> {p.cmd}</Text>}
                      {p.after !== undefined && ` ${p.after}`}
                    </Text>
                  )}
                </Box>
              </Box>
            ))}
            {found.length > 4 && <Text dimColor>+{found.length - 4} more</Text>}
            {d.error !== undefined && (
              <Text color="error" wrap="wrap">
                ✕ Doctor failed: {d.error}
              </Text>
            )}
            <Box gap={1} alignItems="center" flexWrap="wrap">
              <Text dimColor size="footnote">
                {checked(d, await $.clock.now())} · warnings and other workspaces are in Doctor
              </Text>
              <Box flexGrow={1} />
              <Button key="doctor-run" label="Run again" onPress={() => runDoctor($, 0)} />
              <Button key="doctor-open" label="Open Doctor" onPress={() => openDoctor($)} />
            </Box>
          </Box>
        )}
        {open === 'more' && (
          <Box gap={1} justifyContent="flex-end" flexWrap="wrap">
            <Button key="all" label="All workspaces" onPress={() => void closeBand().then(() => openPane($))} />
            <Button key="new" label="New workspace" onPress={() => void closeBand().then(() => openNew($))} />
            {isUp && !isBusy && (
              <Button key="stop" onPress={() => update($, bandOpen, () => 'stop')}>
                <Text color="error">Stop stack</Text>
              </Button>
            )}
          </Box>
        )}
        {open === 'stop' && isUp && (
          <Box gap={1} justifyContent="flex-end" alignItems="center" flexWrap="wrap">
            <Text color="error">Stop {w.id}? Its apps and dashboard go down.</Text>
            <Button
              key="stop-yes"
              onPress={async () => {
                await closeBand()
                await down($, w.id)
              }}
            >
              <Text color="error">Stop</Text>
            </Button>
            <Button key="stop-no" label="Cancel" onPress={closeBand} />
          </Box>
        )}
        {failureLine(ui, w.id, (await read($, failures))[w.id], () => setFailure($, w.id, null))}
        {staleLine}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const hereId = (await read($, here))?.id
    const list = ordered(await read($, rows), hereId)
    const current = await read($, job)
    const doing = await read($, busy)
    const pending = await read($, removal)
    const found = await read($, sessions)
    const known = await read($, resources)
    const fails = await read($, failures)
    const open = await read($, rowOpen)
    const isChrome = await read($, hasChrome)
    const failing = failingCount((await read($, doctor)).checks)
    const stale = await read($, lsError)
    const now = await $.clock.now()
    void loadSessions($, list.filter(w => w.id !== 'main').map(w => w.id))
    if (open?.what === 'apps' && list.some(w => w.id === open.id && w.state === 'running')) void loadResources($, open.id)

    return (
      <Box flexDirection="column" gap={1}>
        <Box gap={1} alignItems="center" flexWrap="wrap">
          <Text weight="semibold">Workspaces</Text>
          <Text dimColor>
            {list.length} · {list.filter(w => w.state === 'running').length} running
          </Text>
          <Box flexGrow={1} />
          {failing > 0 && (
            <Button key="doctor" onPress={() => openDoctor($)}>
              <Text color="error">⚠ {failing}</Text>
            </Button>
          )}
          <Button key="refresh" label="Refresh" dimColor onPress={() => refresh($, true)} />
          <Button key="new" label="+ New workspace" onPress={() => update($, isAdding, x => !x)} />
        </Box>
        {(await read($, isAdding)) && 'Input' in ui && (
          <Box gap={1} alignItems="center">
            <ui.Input
              key="new-id"
              label="Id"
              placeholder="38001-fix-login"
              submitLabel="Create"
              autoFocus
              onSubmit={(value: string) => update($, isAdding, () => false).then(() => create($, value))}
            />
            <Text dimColor size="footnote">
              lowercase words and dashes
            </Text>
            <Button key="new-cancel" label="Cancel" dimColor onPress={() => update($, isAdding, () => false)} />
          </Box>
        )}
        {current !== null && (
          <Text color={current.error === undefined ? 'subtle' : 'error'} wrap="wrap">
            {current.id}: {current.error ?? (current.isDone ? 'ready' : `${current.step}…`)}
          </Text>
        )}
        {failureLine(ui, 'ls', refreshFailure(stale), () => update($, lsError, () => null))}
        {list.map(w => {
          const isHere = w.id === hereId
          const isUp = w.state === 'running'
          const canRemove = !w.isMain && !isHere
          const confirm = pending?.id === w.id ? pending : null
          const own = w.isMain ? [] : (found[w.id] ?? [])
          const what = open?.id === w.id ? open.what : null
          const isBusy = doing?.id === w.id
          const [dot, color] = dotOf(w, isBusy)
          return (
            <Box
              key={`ws-${w.id}`}
              flexDirection="column"
              gap={1}
              paddingX={1}
              borderStyle="round"
              {...(isHere ? { borderColor: 'suggestion' } : { borderDimColor: true })}
            >
              <Box gap={1} alignItems="center" flexWrap="wrap">
                <Text color={color}>{dot}</Text>
                <Text weight="semibold">{w.id}</Text>
                <Text dimColor>{stateOf(w, doing, known[w.id])}</Text>
                {isHere && (
                  <Text size="caption" color="suggestion">
                    this session
                  </Text>
                )}
                <Box flexGrow={1} />
                {own.length > 0 && (
                  <ui.Select
                    key={`sessions-${w.id}`}
                    value="pick"
                    options={[
                      { value: 'pick', label: `${own.length} sessions` },
                      ...own.map(s => ({ value: s.id, label: `${s.title} · ${s.at === null ? '?' : ago(now - Date.parse(s.at))}` })),
                    ]}
                    onSelect={id => void (id !== 'pick' && act($, w.id, 'opening session', 'Session did not open', ['open', w.id, '--claude', '--session', id]))}
                  />
                )}
                {!w.isMain && <Button key={`code-${w.id}`} label="VS Code" onPress={() => openCode($, w.id)} />}
                {isUp && isChrome && <Button key={`chrome-${w.id}`} label="Chrome" onPress={() => showBrowser($, w)} />}
                {isUp && (
                  <Button
                    key={`apps-${w.id}`}
                    label={what === 'apps' ? 'Apps ▴' : 'Apps ▾'}
                    onPress={async () => {
                      await toggleRow($, w.id, 'apps')
                      await loadResources($, w.id, true)
                    }}
                  />
                )}
                {w.state === 'stopped' && !isBusy && <Button key={`up-${w.id}`} label="Up" onPress={() => up($, w.id)} />}
                {((isUp && !isBusy) || canRemove) && <Button key={`more-${w.id}`} label="⋯" onPress={() => toggleRow($, w.id, 'more')} />}
              </Box>
              {what === 'apps' && isUp && appList($, ui, w, known[w.id])}
              {(what === 'more' || what === 'stop') && (
                <Box gap={1} justifyContent="flex-end" alignItems="center" flexWrap="wrap">
                  {confirm !== null ? (
                    <>
                      <Text color="error" wrap="wrap">
                        {confirm.error ?? `Remove ${w.id}? Its worktrees and folder are deleted; branches stay.`}
                      </Text>
                      <Button key={`rm-yes-${w.id}`} onPress={() => remove($, w.id, confirm.error !== undefined)}>
                        <Text color="error">{confirm.error === undefined ? 'Remove' : 'Remove anyway'}</Text>
                      </Button>
                      <Button key={`rm-no-${w.id}`} label="Cancel" onPress={() => toggleRow($, w.id, 'more')} />
                    </>
                  ) : what === 'stop' && isUp && !isBusy ? (
                    <>
                      <Text color="error">Stop {w.id}? Its apps and dashboard go down.</Text>
                      <Button
                        key={`stop-yes-${w.id}`}
                        onPress={async () => {
                          await update($, rowOpen, () => null)
                          await down($, w.id)
                        }}
                      >
                        <Text color="error">Stop</Text>
                      </Button>
                      <Button key={`stop-no-${w.id}`} label="Cancel" onPress={() => update($, rowOpen, () => null)} />
                    </>
                  ) : (
                    <Box gap={1}>
                      {isUp && !isBusy && (
                        <Button key={`stop-${w.id}`} onPress={() => update($, rowOpen, () => ({ id: w.id, what: 'stop' }))}>
                          <Text color="error">Stop stack</Text>
                        </Button>
                      )}
                      {canRemove && (
                        <Button key={`rm-${w.id}`} onPress={() => update($, removal, () => ({ id: w.id }))}>
                          <Text color="error">Remove</Text>
                        </Button>
                      )}
                    </Box>
                  )}
                </Box>
              )}
              {failureLine(ui, w.id, fails[w.id], () => setFailure($, w.id, null))}
            </Box>
          )
        })}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: DOCTOR_PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const d = await read($, doctor)
    void runDoctor($, 5 * 60_000)
    const bad = problems(d.checks)
    const summary = d.at === null || (d.isRunning && isDoctoring) ? checked(d, 0) : `${checked(d, await $.clock.now())} · ${d.checks.length - bad.length} ok`

    return (
      <Box flexDirection="column" gap={1}>
        <Box justifyContent="space-between" alignItems="center" gap={1}>
          <Text dimColor>{summary}</Text>
          <Button key="doctor-run" label="Run again" onPress={() => runDoctor($, 0)} />
        </Box>
        {d.error !== undefined && (
          <Text color="error" wrap="wrap">
            {d.error}
          </Text>
        )}
        {bad.map(c => (
          <Box key={`check-${c.stack ?? ''}-${c.name}`} flexDirection="column">
            <Box gap={1}>
              <Text color={c.status === 'fail' ? 'error' : c.status === 'warn' ? 'warning' : 'subtle'} weight="semibold">
                {c.status}
              </Text>
              <Text>{c.name}</Text>
            </Box>
            <Text dimColor size="footnote" wrap="truncate-end">
              {c.detail}
            </Text>
          </Box>
        ))}
      </Box>
    )
  })
}
