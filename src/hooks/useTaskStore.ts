/** Reload indexed tasks after every source mutation. Markdown is authoritative. */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'

import {
  indexerQueryTasks,
  indexerUpdateTask,
  type TaskQueryFilter,
  type TaskRow,
} from '../bridge/commands/indexer'
import { isNativeBridgeAvailable } from '../bridge/platform'

// ── Public types ──────────────────────────────────────────────────────────────

export type { TaskRow }

export interface TaskFilter {
  status?: string
  tag?: string
  dueBefore?: string
  dueAfter?: string
}

export type TaskSortKey = 'due' | 'status' | 'priority' | 'created'

export interface UseTaskStore {
  tasks: TaskRow[]
  isLoading: boolean
  error: string | null
  mutationError: string | null
  pendingTaskIds: ReadonlySet<string>
  filter: TaskFilter
  sortKey: TaskSortKey
  setFilter: (partial: Partial<TaskFilter>) => void
  clearFilter: () => void
  setSortKey: (key: TaskSortKey) => void
  load: () => void
  hasMore: boolean
  loadMore: () => void
  patchStatus: (taskId: string, newStatus: string) => Promise<void>
  patchDue: (taskId: string, dueAt: string | null) => Promise<void>
}

export type RunSourceNoteMutation = (
  sourcePath: string,
  runMutation: () => Promise<void>,
) => Promise<boolean>

interface TaskLoadState {
  tasks: TaskRow[]
  isLoading: boolean
  error: string | null
}

type TaskLoadAction =
  | { type: 'load-start' }
  | { type: 'load-success'; tasks: TaskRow[] }
  | { type: 'load-error'; message: string }

function taskLoadReducer(state: TaskLoadState, action: TaskLoadAction): TaskLoadState {
  switch (action.type) {
    case 'load-start':
      return { ...state, isLoading: true, error: null }
    case 'load-success':
      return { tasks: action.tasks, isLoading: false, error: null }
    case 'load-error':
      return { ...state, isLoading: false, error: action.message }
  }
}

// ── Sort helpers ─────────────────────────────────────────────────────────────

const STATUS_ORDER: Record<string, number> = {
  'in-progress': 0,
  open: 1,
  forwarded: 2,
  cancelled: 3,
  done: 4,
}

function sortTasks(tasks: TaskRow[], key: TaskSortKey): TaskRow[] {
  const copy = [...tasks]
  switch (key) {
    case 'due':
      return copy.sort((a, b) => {
        if (!a.dueAt && !b.dueAt) return 0
        if (!a.dueAt) return 1
        if (!b.dueAt) return -1
        return a.dueAt.localeCompare(b.dueAt)
      })
    case 'status':
      return copy.sort(
        (a, b) =>
          (STATUS_ORDER[a.status] ?? 99) - (STATUS_ORDER[b.status] ?? 99),
      )
    case 'priority':
      return copy.sort((a, b) => a.priority - b.priority)
    case 'created':
      return copy.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    default:
      return copy
  }
}

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useTaskStore(vaultId: string, runSourceNoteMutation?: RunSourceNoteMutation): UseTaskStore {
  const [loadState, dispatch] = useReducer(taskLoadReducer, {
    tasks: [],
    isLoading: false,
    error: null,
  })
  const [filter, setFilterState] = useState<TaskFilter>({})
  const [sortKey, setSortKey] = useState<TaskSortKey>('due')
  const [pendingTaskIds, setPendingTaskIds] = useState<Set<string>>(new Set())
  const [mutationError, setMutationError] = useState<string | null>(null)

  const [limit, setLimit] = useState(500)
  const [revision, refresh] = useReducer(value => value + 1, 0)
  const requestIdRef = useRef(0)

  const load = useCallback(() => {
    if (!isNativeBridgeAvailable()) {
      dispatch({ type: 'load-error', message: 'Open a vault in the desktop app to load tasks.' })
      return
    }

    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    dispatch({ type: 'load-start' })

    const queryFilter: TaskQueryFilter = {
      status: filter.status,
      tag: filter.tag,
      dueBefore: filter.dueBefore,
      dueAfter: filter.dueAfter,
    }

    const query = async () => {
      const rows: TaskRow[] = []
      while (requestId === requestIdRef.current && rows.length <= limit) {
        const size = Math.min(500, limit + 1 - rows.length)
        const page = await indexerQueryTasks(vaultId, queryFilter, size, rows.length)
        rows.push(...page)
        if (page.length < size) break
      }
      return rows
    }
    void query()
      .then((rows) => {
        if (requestId !== requestIdRef.current) return
        dispatch({ type: 'load-success', tasks: rows })
      })
      .catch((err: unknown) => {
        if (requestId !== requestIdRef.current) return
        dispatch({
          type: 'load-error',
          message: err instanceof Error ? err.message : 'Failed to load tasks',
        })
      })
  }, [filter, limit, vaultId])

  useEffect(() => {
    load()
  }, [load, revision])

  useEffect(() => () => {
    requestIdRef.current += 1
  }, [])

  const setFilter = useCallback((partial: Partial<TaskFilter>) => {
    setLimit(500)
    setFilterState((prev) => ({ ...prev, ...partial }))
  }, [])

  const clearFilter = useCallback(() => {
    setLimit(500)
    setFilterState({})
  }, [])

  const inFlight = useRef(new Set<string>())
  const patchTask = useCallback(async (taskId: string, patch: Parameters<typeof indexerUpdateTask>[2]) => {
    if (inFlight.current.has(taskId)) return
    const generation = requestIdRef.current
    inFlight.current.add(taskId)
    setMutationError(null)
    setPendingTaskIds(new Set(inFlight.current))
    try {
      const row = loadState.tasks.find(task => task.id === taskId)
      if (!row) throw new Error('Refresh the list before editing this task.')
      const write = () => indexerUpdateTask(vaultId, taskId, patch)
      if (row.sourceNotePath && runSourceNoteMutation) {
        if (!await runSourceNoteMutation(row.sourceNotePath, write)) throw new Error('Save the unsaved source note before updating its task.')
      } else await write()
      if (generation === requestIdRef.current) load()
      else refresh()
    } catch (error) {
      setMutationError(error instanceof Error ? error.message : 'Failed to update task')
      throw error
    } finally {
      inFlight.current.delete(taskId)
      setPendingTaskIds(new Set(inFlight.current))
    }
  }, [load, loadState.tasks, runSourceNoteMutation, vaultId])

  const sortedTasks = useMemo(() => sortTasks(loadState.tasks.slice(0, limit), sortKey), [loadState.tasks, limit, sortKey])

  return {
    tasks: sortedTasks,
    isLoading: loadState.isLoading,
    error: loadState.error,
    mutationError,
    pendingTaskIds,
    filter,
    sortKey,
    setFilter,
    clearFilter,
    setSortKey,
    load,
    hasMore: loadState.tasks.length > limit,
    loadMore: () => setLimit(value => value + 500),
    patchStatus: (id, status) => patchTask(id, { status }),
    patchDue: (id, dueAt) => patchTask(id, { dueAt }),
  }
}
