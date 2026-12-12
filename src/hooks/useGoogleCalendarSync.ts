/**
 * useGoogleCalendarSync
 * ----------------------
 * Google Calendar & Tasks integration for Scriptor.
 *
 * Authentication uses OAuth2 PKCE, tokens live in the OS keychain, and this
 * hook exposes both provider state and the vault-task bridge used by the Tasks
 * workspace. Vault task pushes carry a stable source marker so repeated syncs
 * are idempotent from the user's perspective.
 */

import { useState, useCallback, useEffect, useRef } from 'react'
import { formatLocalDate } from '@scriptor/core/date'

import {
  googleCalendarApplyTaskSync,
  googleCalendarCompleteTask,
  googleCalendarCreateTask,
  googleCalendarDeleteTask,
  googleCalendarDisconnect,
  googleCalendarGetAuthedEmail,
  googleCalendarListEvents,
  googleCalendarListCalendars,
  googleCalendarListTaskLists,
  googleCalendarListTasks,
  googleCalendarStartAuth,
  type CalendarEvent,
  type GoogleTask,
  type GoogleTaskSyncMutation,
  type GoogleCalendarResource,
  type GoogleTaskListResource,
} from '../bridge/commands/google_calendar.ts'
import { safeExternalMarkdownDestination, safeExternalMarkdownText } from '../lib/safeExternalUrl.ts'
import { googleAuthErrorMessage, isGoogleAuthRequiredError, isGoogleAccountNotConnectedError } from '../lib/googleAuthErrors.ts'
import { getGoogleOAuthClientId } from '../lib/googleOAuthClient.ts'
import { assertNoAmbiguousTaskRebindings, assertUnambiguousTaskTitles } from '../lib/workspace/taskMirrorIdentity.ts'

export type CalendarSyncStatus =
  | 'disconnected'
  | 'authorizing'
  | 'syncing'
  | 'synced'
  | 'error'
  | 'reconnect-required'

export type { CalendarEvent, GoogleTask }

const EMPTY_EVENTS: CalendarEvent[] = []
const EMPTY_TASKS: GoogleTask[] = []

export interface VaultTaskNote {
  path: string
  tasks: Array<{
    id: string
    text: string
    checked: boolean
    line: number
    dueDate: string | null
  }>
}

export interface CalendarSyncConfig {
  enabled: boolean
  google_client_id: string | null
  google_calendar_id: string | null
  google_task_list_id: string | null
  lookahead_days: number
  show_events_in_tasks: boolean
  push_vault_tasks: boolean
  capture_note_path: string | null
}

export interface VaultTaskSyncResult {
  created: number
  updated: number
  skipped: number
  failed: number
  /** Mutations intentionally deferred to a later user-approved sync batch. */
  pending: number
}

export interface GoogleCalendarSyncOptions {
  config: CalendarSyncConfig | undefined
  /** Required for mirroring; provider accounts/task lists may be shared by vaults. */
  vaultId?: string | null
  /** Indexed vault notes with task items for push-to-Tasks. */
  vaultNotes?: VaultTaskNote[]
  /** True only after an authoritative all-task query has completed successfully. */
  vaultTasksComplete?: boolean
  /** Auto-refresh interval in seconds (0 = disabled). Default: 300. */
  refreshIntervalSeconds?: number
}

export interface GoogleCalendarSyncResult {
  status: CalendarSyncStatus
  events: CalendarEvent[]
  tasks: GoogleTask[]
  error: string | null
  authedEmail: string | null
  /** Timestamp of the last fully confirmed provider read, never an attempted write. */
  lastSyncedAt: number | null
  /** Changes even when reconnecting the same email; invalidates prepared reviews. */
  accountGeneration: number
  calendars: GoogleCalendarResource[]
  taskLists: GoogleTaskListResource[]
  discoveringResources: boolean
  discoveryError: string | null
  discoverResources: () => Promise<void>
  startAuth: (workspace?: boolean) => Promise<boolean>
  disconnect: () => Promise<void>
  refresh: () => Promise<void>
  pushTask: (task: { title: string; notes?: string; due?: string }) => Promise<GoogleTask | null>
  completeTask: (taskId: string) => Promise<void>
  deleteTask: (taskId: string) => Promise<void>
  /** Push unchecked vault tasks that have not already been mirrored. */
  syncVaultTasks: () => Promise<VaultTaskSyncResult>
  todayAgendaMarkdown: () => string
}

const DEFAULT_LOOKAHEAD_DAYS = 7
const MAX_TASK_SYNC_MUTATIONS_PER_APPROVAL = 1000
const SOURCE_MARKER_PREFIX = 'Scriptor source:'

function announceCalendarAccount(origin: object, kind: 'connected' | 'disconnected' | 'reconnect-required', error: string | null = null): void {
  // Only the current native credential owner may emit this event. Never send
  // tokens or a provider response body; the reason is the existing UI-safe message.
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('scriptor:google-account-changed', {
    detail: { service: 'calendar', origin, kind, error: kind === 'reconnect-required' ? error : null },
  }))
}

/** Selects events whose start date matches the user's local date. */
function eventsToday(events: CalendarEvent[]): CalendarEvent[] {
  const today = formatLocalDate()
  return events.filter((event) => {
    if (event.allDay && /^\d{4}-\d{2}-\d{2}$/.test(event.start)) {
      return event.start === today
    }
    const parsed = new Date(event.start)
    return !Number.isNaN(parsed.getTime()) && formatLocalDate(parsed) === today
  })
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch {
    return iso
  }
}

/** Builds the stable source marker used to deduplicate mirrored vault tasks. */
function vaultSourcePrefix(vaultId: string): string {
  return `${SOURCE_MARKER_PREFIX} vault:${encodeURIComponent(vaultId)}:`
}

function sourceMarker(vaultId: string, taskId: string): string {
  return `${vaultSourcePrefix(vaultId)}${taskId}`
}

/** Converts a task due value to the RFC 3339 form expected by Google Tasks. */
function normalizeTaskDue(dueDate: string | null): string | undefined {
  if (!dueDate) return undefined
  if (/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    return `${dueDate}T00:00:00.000Z`
  }
  const parsed = new Date(dueDate)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString()
}

function taskDueKey(value: string | null | undefined): string | null {
  if (!value) return null
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value)
  return match?.[1] ?? null
}

function reconciledTaskNotes(remoteNotes: string | null, marker: string, legacyMarker: string): string {
  // Never remove unrelated user text or another vault's ownership marker.
  if (!remoteNotes) return marker
  const preserved = remoteNotes.split('\n').filter(line => line !== marker && line !== legacyMarker)
  return [...preserved, marker].join('\n')
}

function hasVaultSourceMarker(task: GoogleTask, vaultId: string): boolean {
  return (task.notes ?? '')
    .split('\n')
    .some((line) => line.startsWith(vaultSourcePrefix(vaultId)))
}

/** Coordinates Google authorization, refresh, task mutations, and vault-task mirroring. */
export function useGoogleCalendarSync({
  config,
  vaultId = null,
  vaultNotes = [],
  vaultTasksComplete = false,
  refreshIntervalSeconds = 300,
}: GoogleCalendarSyncOptions): GoogleCalendarSyncResult {
  const [status, setStatus] = useState<CalendarSyncStatus>('disconnected')
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null)
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [tasks, setTasks] = useState<GoogleTask[]>([])
  const [error, setError] = useState<string | null>(null)
  const [authedEmail, setAuthedEmail] = useState<string | null>(null)
  const [accountGeneration, setAccountGeneration] = useState(0)
  const accountOrigin = useRef<object>({})
  const [resources, setResources] = useState<{ calendars: GoogleCalendarResource[]; taskLists: GoogleTaskListResource[]; loading: boolean; error: string | null }>({ calendars: [], taskLists: [], loading: false, error: null })
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const lifecycleGenerationRef = useRef(0)
  const refreshGenerationRef = useRef(0)
  const taskMutationRevisionRef = useRef(0)
  const vaultSyncRunningRef = useRef(false)
  const discoveryGenerationRef = useRef(0)

  const enabled = config?.enabled ?? false
  const clientId = getGoogleOAuthClientId(config?.google_client_id)
  const calendarId = config?.google_calendar_id ?? 'primary'
  const taskListId = config?.google_task_list_id ?? '@default'
  const lookaheadDays = config?.lookahead_days ?? DEFAULT_LOOKAHEAD_DAYS

  const discoverResources = useCallback(async () => {
    if (!enabled) return
    const lifecycle = lifecycleGenerationRef.current
    const sequence = ++discoveryGenerationRef.current
    setResources((current) => ({ ...current, loading: true, error: null }))
    try {
      const [calendars, taskLists] = await Promise.all([googleCalendarListCalendars(), googleCalendarListTaskLists()])
      if (lifecycle !== lifecycleGenerationRef.current || sequence !== discoveryGenerationRef.current) return
      setResources({ calendars, taskLists, loading: false, error: null })
    } catch (caught) {
      if (lifecycle !== lifecycleGenerationRef.current || sequence !== discoveryGenerationRef.current) return
      const message = googleAuthErrorMessage(caught)
      if (isGoogleAuthRequiredError(caught)) {
        // Resource discovery is another native credential read. A revoked scope
        // invalidates the same remote cache and all mounted consumers as a
        // failed events/tasks refresh; do not leave the last sync marked current.
        lifecycleGenerationRef.current += 1
        refreshGenerationRef.current += 1
        taskMutationRevisionRef.current += 1
        discoveryGenerationRef.current += 1
        setEvents([])
        setTasks([])
        setAuthedEmail(null)
        const kind = isGoogleAccountNotConnectedError(caught) ? 'disconnected' : 'reconnect-required'
        setStatus(kind)
        setError(message)
        setAccountGeneration(current => current + 1)
        announceCalendarAccount(accountOrigin.current, kind, message)
      }
      setResources({ calendars: [], taskLists: [], loading: false, error: message })
    }
  }, [enabled])

  const startAuth = useCallback(async (workspace = false): Promise<boolean> => {
    if (!clientId) {
      setError('Google sign-in is not configured in this build. Ask the Scriptor maintainer to provide an app-owned Desktop OAuth client.')
      return false
    }
    const currentLifecycle = lifecycleGenerationRef.current
    const currentRefreshGen = ++refreshGenerationRef.current
    discoveryGenerationRef.current += 1
    setResources({ calendars: [], taskLists: [], loading: false, error: null })
    setStatus('authorizing')
    setLastSyncedAt(null)
    setError(null)
    try {
      const email = await googleCalendarStartAuth({
        workspace,
        clientId,
        calendarId,
        taskListId,
      })
      if (workspace) {
        for (const service of ['drive', 'gmail']) {
          window.dispatchEvent(new CustomEvent('scriptor:google-account-changed', { detail: { service, origin: 'workspace' } }))
        }
      }
      // Credentials are global to the app: notify other consumers even if this
      // settings instance closed while the native OAuth flow was finishing.
      const stillCurrent = currentLifecycle === lifecycleGenerationRef.current && currentRefreshGen === refreshGenerationRef.current
      announceCalendarAccount(stillCurrent ? accountOrigin.current : {}, 'connected')
      if (!stillCurrent) return false
      setAccountGeneration(generation => generation + 1)
      setEvents([]); setTasks([]); setAuthedEmail(null)
      // OAuth success is not sync success. Load the remote state immediately
      // so automatic vault-task mirroring cannot run against a stale empty list.
      const [evtsRaw, tasksRaw, confirmedEmail] = await Promise.all([
        googleCalendarListEvents(calendarId, lookaheadDays),
        googleCalendarListTasks(taskListId),
        googleCalendarGetAuthedEmail(),
      ])
      if (
        currentLifecycle !== lifecycleGenerationRef.current ||
        currentRefreshGen !== refreshGenerationRef.current
      ) return false
      setEvents(evtsRaw)
      setTasks(tasksRaw)
      setAuthedEmail(confirmedEmail || email)
      setLastSyncedAt(Date.now())
      setStatus('synced')
      void discoverResources()
      return true
    } catch (err) {
      if (
        currentLifecycle !== lifecycleGenerationRef.current ||
        currentRefreshGen !== refreshGenerationRef.current
      ) return false
      setError(googleAuthErrorMessage(err))
      if (isGoogleAuthRequiredError(err)) {
        // Invalidate pending provider reads/writes before clearing the cache.
        // A late successful native reply cannot make an expired account look synced.
        lifecycleGenerationRef.current += 1
        refreshGenerationRef.current += 1
        taskMutationRevisionRef.current += 1
        // A credential rejected by native authority cannot keep its former
        // account identity or remote cache on screen after a reconnect attempt.
        setAuthedEmail(null)
        setEvents([])
        setTasks([])
        setResources({ calendars: [], taskLists: [], loading: false, error: null })
        const kind = isGoogleAccountNotConnectedError(err) ? 'disconnected' : 'reconnect-required'
        setAccountGeneration(current => current + 1)
        setStatus(kind)
        announceCalendarAccount(accountOrigin.current, kind, googleAuthErrorMessage(err))
      } else {
        setStatus('error')
      }
      return false
    }
  }, [clientId, calendarId, taskListId, lookaheadDays, discoverResources])

  const disconnect = useCallback(async () => {
    lifecycleGenerationRef.current += 1
    refreshGenerationRef.current += 1
    taskMutationRevisionRef.current += 1
    discoveryGenerationRef.current += 1
    setResources((current) => ({ ...current, loading: false }))
    const generation = lifecycleGenerationRef.current
    setStatus('authorizing')
    try {
      await googleCalendarDisconnect()
      announceCalendarAccount(generation === lifecycleGenerationRef.current ? accountOrigin.current : {}, 'disconnected')
      if (generation !== lifecycleGenerationRef.current) return
      setAccountGeneration(current => current + 1)
      setStatus('disconnected')
      setLastSyncedAt(null)
      setAuthedEmail(null)
      setEvents([])
      setTasks([])
      setError(null)
      setResources({ calendars: [], taskLists: [], loading: false, error: null })
    } catch (caught) {
      if (generation !== lifecycleGenerationRef.current) return
      setStatus('error')
      setError(googleAuthErrorMessage(caught))
    }
  }, [])

  const refresh = useCallback(async () => {
    if (!enabled) return
    const currentLifecycle = lifecycleGenerationRef.current
    const currentRefreshGen = ++refreshGenerationRef.current
    const capturedMutationRev = taskMutationRevisionRef.current
    setStatus('syncing')
    setError(null)
    try {
      const [evtsRaw, tasksRaw, email] = await Promise.all([
        googleCalendarListEvents(calendarId, lookaheadDays),
        googleCalendarListTasks(taskListId),
        googleCalendarGetAuthedEmail(),
      ])
      if (
        currentLifecycle !== lifecycleGenerationRef.current ||
        currentRefreshGen !== refreshGenerationRef.current
      ) return
      setEvents(evtsRaw)
      if (capturedMutationRev === taskMutationRevisionRef.current) {
        setTasks(tasksRaw)
      }
      setAuthedEmail(email)
      setLastSyncedAt(Date.now())
      setStatus('synced')
      void discoverResources()
    } catch (err) {
      if (
        currentLifecycle !== lifecycleGenerationRef.current ||
        currentRefreshGen !== refreshGenerationRef.current
      ) return
      if (isGoogleAuthRequiredError(err)) {
        lifecycleGenerationRef.current += 1
        refreshGenerationRef.current += 1
        taskMutationRevisionRef.current += 1
        discoveryGenerationRef.current += 1
        setEvents([])
        setTasks([])
        setAuthedEmail(null)
        setResources({ calendars: [], taskLists: [], loading: false, error: null })
        const kind = isGoogleAccountNotConnectedError(err) ? 'disconnected' : 'reconnect-required'
        setAccountGeneration(current => current + 1)
        setStatus(kind)
        setError(googleAuthErrorMessage(err))
        announceCalendarAccount(accountOrigin.current, kind, googleAuthErrorMessage(err))
      } else {
        setError(googleAuthErrorMessage(err))
        setStatus('error')
      }
    }
  }, [enabled, calendarId, taskListId, lookaheadDays, discoverResources])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<{ service?: string; origin?: unknown; kind?: string; error?: string | null }>).detail
      if (detail?.service !== 'calendar' || detail.origin === accountOrigin.current) return
      lifecycleGenerationRef.current++
      refreshGenerationRef.current++
      discoveryGenerationRef.current++
      taskMutationRevisionRef.current++
      setAccountGeneration(current => current + 1)
      const needsReconnect = detail.kind === 'reconnect-required'
      setEvents([]); setTasks([]); setAuthedEmail(null); setLastSyncedAt(null)
      setError(needsReconnect ? detail.error ?? null : null)
      setResources({ calendars: [], taskLists: [], loading: false, error: null })
      setStatus(needsReconnect ? 'reconnect-required' : 'disconnected')
      // Expired or absent credentials must not trigger an automatic retry loop.
      if (enabled && detail.kind !== 'disconnected' && !needsReconnect) void refresh()
    }
    window.addEventListener('scriptor:google-account-changed', changed)
    return () => window.removeEventListener('scriptor:google-account-changed', changed)
  }, [enabled, refresh])

  useEffect(() => {
    lifecycleGenerationRef.current += 1
    discoveryGenerationRef.current += 1
    if (!enabled) return () => {
      lifecycleGenerationRef.current += 1
      discoveryGenerationRef.current += 1
    }
    const initialTimer = setTimeout(() => {
      void refresh()
    }, 0)
    if (refreshIntervalSeconds > 0) {
      intervalRef.current = setInterval(() => void refresh(), refreshIntervalSeconds * 1000)
    }
    return () => {
      clearTimeout(initialTimer)
      lifecycleGenerationRef.current += 1
      discoveryGenerationRef.current += 1
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
    }
  }, [clientId, enabled, refresh, refreshIntervalSeconds, vaultId])

  const pushTask = useCallback(
    async (task: { title: string; notes?: string; due?: string }): Promise<GoogleTask | null> => {
      const currentLifecycle = lifecycleGenerationRef.current
      try {
        const created = await googleCalendarCreateTask({
          taskListId,
          title: task.title,
          notes: task.notes ?? null,
          due: task.due ?? null,
        })
        if (currentLifecycle === lifecycleGenerationRef.current) {
          taskMutationRevisionRef.current += 1
          setTasks((prev) => [...prev, created])
        }
        return created
      } catch (caught) {
        if (currentLifecycle === lifecycleGenerationRef.current) {
          setError(googleAuthErrorMessage(caught))
        }
        return null
      }
    },
    [taskListId],
  )

  const completeTask = useCallback(
    async (taskId: string) => {
      const currentLifecycle = lifecycleGenerationRef.current
      try {
        const etag = tasks.find(task => task.id === taskId)?.etag
        if (!etag) throw new Error('Refresh the Google Tasks list before changing a task without a revision.')
        await googleCalendarCompleteTask(taskListId, taskId, etag)
        if (currentLifecycle === lifecycleGenerationRef.current) {
          taskMutationRevisionRef.current += 1
          setTasks((prev) =>
            prev.map((task) =>
              task.id === taskId
                ? { ...task, status: 'completed' as const, completed: new Date().toISOString() }
                : task,
            ),
          )
        }
      } catch (caught) {
        if (currentLifecycle === lifecycleGenerationRef.current) {
          setError(googleAuthErrorMessage(caught))
        }
      }
    },
    [taskListId, tasks],
  )

  const deleteTask = useCallback(
    async (taskId: string) => {
      const currentLifecycle = lifecycleGenerationRef.current
      try {
        const etag = tasks.find(task => task.id === taskId)?.etag
        if (!etag) throw new Error('Refresh the Google Tasks list before deleting a task without a revision.')
        await googleCalendarDeleteTask(taskListId, taskId, etag)
        if (currentLifecycle === lifecycleGenerationRef.current) {
          taskMutationRevisionRef.current += 1
          setTasks((prev) => prev.filter((task) => task.id !== taskId))
        }
      } catch (caught) {
        if (currentLifecycle === lifecycleGenerationRef.current) {
          setError(googleAuthErrorMessage(caught))
        }
      }
    },
    [taskListId, tasks],
  )

  const syncVaultTasks = useCallback(async (): Promise<VaultTaskSyncResult> => {
    if (!enabled || !vaultId || !vaultTasksComplete || status !== 'synced' || vaultSyncRunningRef.current) {
      return { created: 0, updated: 0, skipped: 0, failed: 0, pending: 0 }
    }

    vaultSyncRunningRef.current = true
    const currentLifecycle = lifecycleGenerationRef.current
    const matchedRemoteIds = new Set<string>()
    const mutations: GoogleTaskSyncMutation[] = []
    let skipped = 0

    try {
      // Both local and provider ownership must be unambiguous before any
      // approved native Google Tasks batch is prepared.
      const localIds = new Set<string>()
      for (const note of vaultNotes) {
        for (const task of note.tasks) {
          if (!task.id?.trim()) {
            throw new Error('Missing vault task identity. Review or reindex the source note before syncing Google Tasks.')
          }
          if (localIds.has(task.id)) {
            throw new Error('Duplicate vault task identity. Review or reindex the source notes before syncing Google Tasks.')
          }
          localIds.add(task.id)
        }
      }
      // Rust assigns same-title stable IDs by authored occurrence order. After
      // a reorder those IDs can point to the opposite checkbox despite being
      // individually unique, so review ambiguous source titles before writes.
      assertUnambiguousTaskTitles(vaultNotes)
      // An owned remote ID missing locally may be a renamed/moved task,
      // not an intentional deletion followed by a new same-title task.
      // Require review instead of silently committing both provider writes.
      assertNoAmbiguousTaskRebindings(vaultId, vaultNotes, tasks)

      // An interrupted prior mirror can leave two remote records claiming
      // the same vault task. Choosing the first would wrongly complete the
      // other as a deleted task. Fail the entire batch before native writes.
      const ownedPrefix = vaultSourcePrefix(vaultId)
      const anyVaultPrefix = `${SOURCE_MARKER_PREFIX} vault:`
      const legacyPrefix = `${SOURCE_MARKER_PREFIX} `
      const remoteOwners = new Set<string>()
      const legacyOwners = new Set<string>()
      const claimedTaskIds = new Set<string>()
      const remoteIds = new Set<string>()
      for (const remoteTask of tasks) {
        if (!remoteTask.id.trim() || remoteIds.has(remoteTask.id)) {
          throw new Error('Duplicate or missing Google Task identity. Refresh and review the Tasks list before syncing.')
        }
        remoteIds.add(remoteTask.id)

        // The same remote task cannot own two different local tasks. Legacy
        // markers only participate when their exact ID exists in this vault;
        // unscoped markers from other vaults do not authorize a rebind.
        const claimedLocalIds = new Set<string>()
        let hasForeignVaultOwner = false
        const markerLines = new Set((remoteTask.notes ?? '').split('\n'))
        for (const marker of markerLines) {
          if (marker.startsWith(ownedPrefix)) {
            const taskId = marker.slice(ownedPrefix.length)
            if (!taskId.trim()) {
              throw new Error('Invalid Google Tasks ownership marker. Review this record before syncing.')
            }
            claimedLocalIds.add(taskId)
            if (remoteOwners.has(marker)) {
              throw new Error('Duplicate Google Tasks ownership marker. Review duplicate Google Tasks before syncing.')
            }
            remoteOwners.add(marker)
          } else if (marker.startsWith(anyVaultPrefix)) {
            // Never rebind a shared provider record across vaults, even when
            // one of its other ownership claims is an exact legacy task ID.
            hasForeignVaultOwner = true
          } else if (marker.startsWith(legacyPrefix)) {
            const taskId = marker.slice(legacyPrefix.length)
            if (!localIds.has(taskId)) continue
            claimedLocalIds.add(taskId)
            if (legacyOwners.has(marker)) {
              throw new Error('Ambiguous legacy Google Tasks ownership. Review duplicates before syncing.')
            }
            legacyOwners.add(marker)
          }
        }
        if (claimedLocalIds.size > 1) {
          throw new Error('Ambiguous Google Tasks ownership. One Google Task claims multiple vault tasks; review before syncing.')
        }
        if (hasForeignVaultOwner && claimedLocalIds.size > 0) {
          throw new Error('A Google Task is claimed by multiple vaults. Review ownership before syncing.')
        }
        // A legacy and a scoped marker on different provider records still
        // claim the same local identity. Never choose one by list order.
        for (const taskId of claimedLocalIds) {
          if (claimedTaskIds.has(taskId)) {
            throw new Error('Ambiguous Google Tasks ownership. Multiple Google Tasks claim one vault task; review before syncing.')
          }
          claimedTaskIds.add(taskId)
        }
      }

      for (const note of vaultNotes) {
        for (const task of note.tasks) {
          const marker = sourceMarker(vaultId, task.id)
          // Native stable task IDs include vault identity. Old path/line markers
          // and title-only matches cannot establish ownership across vaults.
          const legacyMarker = `${SOURCE_MARKER_PREFIX} ${task.id}`

          const matchingRemote = tasks.find((remoteTask) => {
            if (matchedRemoteIds.has(remoteTask.id)) return false
            const markerLines = (remoteTask.notes ?? '').split('\n')
            return markerLines.includes(marker) || markerLines.includes(legacyMarker)
          })

          // A title is not a stable provider identity. A moved or renamed
          // task needs an explicit rebind review instead of guessing by title.
          if (task.checked) {
            if (!matchingRemote || matchingRemote.status === 'completed') {
              skipped += 1
            } else {
              matchedRemoteIds.add(matchingRemote.id)
              if (!matchingRemote.etag) throw new Error('Google Task revisions are missing. Refresh before mirroring.')
              mutations.push({ kind: 'complete', taskId: matchingRemote.id, etag: matchingRemote.etag })
            }
            continue
          }

          if (matchingRemote) {
            matchedRemoteIds.add(matchingRemote.id)
            const desiredDue = normalizeTaskDue(task.dueDate)
            const desiredNotes = reconciledTaskNotes(matchingRemote.notes, marker, legacyMarker)
            const needsUpdate =
              matchingRemote.status === 'completed'
              || matchingRemote.title !== task.text
              || taskDueKey(matchingRemote.due) !== taskDueKey(desiredDue)
              || desiredNotes !== (matchingRemote.notes ?? '')

            if (!needsUpdate) {
              skipped += 1
              continue
            }

            if (!matchingRemote.etag) throw new Error('Google Task revisions are missing. Refresh before mirroring.')
            mutations.push({
              kind: 'update',
              taskId: matchingRemote.id,
              etag: matchingRemote.etag,
              title: task.text,
              notes: desiredNotes,
              due: desiredDue,
              status: matchingRemote.status === 'completed' ? 'needsAction' : undefined,
            })
            continue
          }

          mutations.push({
            kind: 'create',
            title: task.text,
            notes: marker,
            due: normalizeTaskDue(task.dueDate),
          })
        }
      }

      // Only this vault's explicit markers establish that an unmatched task
      // was removed locally. Other vaults and unscoped legacy tasks are left
      // alone; a shared provider task list is not a complete view of one vault.
      for (const remoteTask of tasks) {
        if (
          matchedRemoteIds.has(remoteTask.id)
          || remoteTask.status === 'completed'
          || !hasVaultSourceMarker(remoteTask, vaultId)
        ) {
          continue
        }
        matchedRemoteIds.add(remoteTask.id)
        if (!remoteTask.etag) throw new Error('Google Task revisions are missing. Refresh before mirroring.')
        mutations.push({ kind: 'complete', taskId: remoteTask.id, etag: remoteTask.etag })
      }

      if (mutations.length === 0) {
        return { created: 0, updated: 0, skipped, failed: 0, pending: 0 }
      }

      // One explicit user approval authorizes one bounded provider mutation
      // batch. Large vaults advance deterministically across repeated presses
      // instead of failing the whole sync above the native 1000-item guard or
      // surprising the user with a chain of authorization dialogs.
      const batch = mutations.slice(0, MAX_TASK_SYNC_MUTATIONS_PER_APPROVAL)
      const pending = mutations.length - batch.length
      const results = await googleCalendarApplyTaskSync(taskListId, batch)
      if (currentLifecycle !== lifecycleGenerationRef.current) {
        return { created: 0, updated: 0, skipped, failed: 0, pending }
      }

      let created = 0
      let updated = 0
      let failed = 0
      const errors: string[] = []
      for (const result of results) {
        if (!result.success) {
          failed += 1
          if (result.error) errors.push(result.error)
          continue
        }
        if (result.kind === 'create') created += 1
        else updated += 1
      }

      const successful = created + updated
      if (successful > 0) {
        taskMutationRevisionRef.current += successful
        try {
          const refreshedTasks = await googleCalendarListTasks(taskListId)
          if (currentLifecycle === lifecycleGenerationRef.current) {
            setTasks(refreshedTasks)
          }
        } catch (caught) {
          // The provider accepted mutations, so the cached list is no longer
          // authoritative. Require a successful refresh before another mirror.
          if (currentLifecycle === lifecycleGenerationRef.current) setStatus('error')
          errors.push(googleAuthErrorMessage(caught))
        }
      }

      if (errors.length > 0 && currentLifecycle === lifecycleGenerationRef.current) {
        setError(
          failed > 0
            ? `${failed} Google Task change${failed === 1 ? '' : 's'} failed. ${errors[0]}`
            : errors[0]!,
        )
      } else if (currentLifecycle === lifecycleGenerationRef.current) {
        setError(null)
      }

      return { created, updated, skipped, failed, pending }
    } catch (caught) {
      if (currentLifecycle === lifecycleGenerationRef.current) {
        setError(googleAuthErrorMessage(caught))
      }
      const attempted = Math.min(mutations.length, MAX_TASK_SYNC_MUTATIONS_PER_APPROVAL)
      return {
        created: 0,
        updated: 0,
        skipped,
        failed: attempted,
        pending: Math.max(0, mutations.length - attempted),
      }
    } finally {
      vaultSyncRunningRef.current = false
    }
  }, [enabled, status, taskListId, tasks, vaultId, vaultNotes, vaultTasksComplete])


  const todayAgendaMarkdown = useCallback((): string => {
    const today = eventsToday(events)
    if (today.length === 0) return '> No events today.\n'
    const lines = [`## Today, ${new Date().toLocaleDateString()}\n`]
    for (const event of today) {
      const time = event.allDay ? 'All day' : `${formatTime(event.start)} – ${formatTime(event.end)}`
      const joinUrl = safeExternalMarkdownDestination(event.meetingLink)
      lines.push(`- **${safeExternalMarkdownText(event.summary)}** — ${time}${event.location ? ` @ ${safeExternalMarkdownText(event.location)}` : ''}${joinUrl ? ` [Join](${joinUrl})` : ''}`)
    }
    return lines.join('\n')
  }, [events])

  return {
    status: enabled ? status : 'disconnected',
    events: enabled ? events : EMPTY_EVENTS,
    tasks: enabled ? tasks : EMPTY_TASKS,
    error: enabled ? error : null,
    authedEmail: enabled ? authedEmail : null,
    lastSyncedAt: enabled ? lastSyncedAt : null,
    accountGeneration,
    calendars: enabled ? resources.calendars : [],
    taskLists: enabled ? resources.taskLists : [],
    discoveringResources: enabled && resources.loading,
    discoveryError: enabled ? resources.error : null,
    discoverResources,
    startAuth,
    disconnect,
    refresh,
    pushTask,
    completeTask,
    deleteTask,
    syncVaultTasks,
    todayAgendaMarkdown,
  }
}
