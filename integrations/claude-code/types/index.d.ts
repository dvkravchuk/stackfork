export type Job = { id: string; step: string; error?: string; isDone?: boolean }

export type Busy = { id: string; label: string }

export type Removal = { id: string; error?: string }

export type SessionRow = { id: string; title: string; at: string | null }

export type Check = { name: string; status: string; detail: string; stack: string | null }

export type Doctor = { at: number | null; isRunning: boolean; checks: Check[]; catalog: string[]; error?: string }

export type Problem = { what: string; fix?: string; cmd?: string; after?: string }

export type Resource = { name: string; state: string; health: string | null; urls: { name: string; url: string }[] }

export type Failure = { what: string; message: string }

export type Apps = Resource[] | { error: string }

export type BandOpen = 'apps' | 'doctor' | 'more' | 'stop'

export type RowOpen = { id: string; what: 'apps' | 'more' | 'stop' }

export type Here = {
  id: string
  stack: string | null
  isMain: boolean
  root: string
  state: string
  dashboardUrl: string | null
  apps: { service: string; url: string }[]
}

export type Row = Here

declare module 'claude-code' {
  interface PluginState {
    stackfork: {
      rows: Row[]
      job: Job | null
      here: Here | null
      busy: Busy | null
      removal: Removal | null
      sessions: Record<string, SessionRow[]>
      doctor: Shaped<Doctor>
      resources: Record<string, Apps>
      failures: Record<string, Failure>
      lsError: string | null
      bandOpen: BandOpen | null
      rowOpen: RowOpen | null
      isAdding: boolean
      hasChrome: boolean
      hasSessions: boolean
    }
  }
}
