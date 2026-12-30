/**
 * TaskPanel.tsx — W4-5 Task list + quick-edit panel.
 *
 * The native index remains authoritative for vault tasks. When Calendar sync is
 * enabled this panel is also the application-level Google Calendar/Tasks
 * surface, so provider data is useful outside Settings and vault-task mirroring
 * is wired to the complete indexed task set rather than a settings-only hook.
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatLocalDate } from '@scriptor/core/date'
import {
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  RefreshCw,
} from 'lucide-react'

import {
  useTaskStore,
  type RunSourceNoteMutation,
  type TaskFilter,
  type TaskRow,
  type TaskSortKey,
} from '../hooks/useTaskStore'
import {
  useGoogleCalendarSync,
  type CalendarSyncConfig,
  type VaultTaskNote,
} from '../hooks/useGoogleCalendarSync'
import type { GoogleTaskSyncMutation } from '../bridge/commands/google_calendar'
import { ReviewList } from './ReviewList'
import { indexerQueryTasks } from '../bridge/commands/indexer'
import { UnifiedPanelShell } from './chrome/UnifiedPanelShell'
import { TaskStatusGlyph } from './taskStatusGlyph'
import { STATUS_ORDER } from '@scriptor/core/task'
import { useI18n } from '../lib/i18n'
import { PlannerWorkspace } from './PlannerWorkspace'

function cycleStatus(current: string): string {
  const idx = STATUS_ORDER.indexOf(current)
  if (idx === -1) return 'open'
  return STATUS_ORDER[(idx + 1) % STATUS_ORDER.length]
}

interface TaskRowItemProps {
  task: TaskRow
  expanded: boolean
  isPending: boolean
  onSchedule?: () => void
  onToggleExpand: () => void
  onPatchStatus: (taskId: string, status: string) => void
  onPatchDue: (taskId: string, dueAt: string | null) => void
  onOpenNote: (path: string) => void
}

/** Renders one expandable vault task with status and due-date editing. */
const TaskRowItem = memo(function TaskRowItem({
  task,
  expanded,
  isPending,
  onSchedule,
  onToggleExpand,
  onPatchStatus,
  onPatchDue,
  onOpenNote,
}: TaskRowItemProps) {
  const { t, locale } = useI18n()
  const statusLabel = t(`tasks.statuses.${task.status}`)
  const isOverdue =
    task.dueAt != null &&
    task.status !== 'done' &&
    task.status !== 'cancelled' &&
    task.dueAt < formatLocalDate()

  const [editingDue, setEditingDue] = useState(false)
  const [dueValue, setDueValue] = useState(task.dueAt ?? '')
  const dueDateRef = useRef<HTMLInputElement>(null)

  const handleDueSave = () => {
    setEditingDue(false)
    const trimmed = dueValue.trim()
    if (trimmed !== (task.dueAt ?? '')) onPatchDue(task.id, trimmed || null)
  }

  const handleDueKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setDueValue(task.dueAt ?? '')
      setEditingDue(false)
    }
  }

  return (
    <li className={`task-row ${isOverdue ? 'task-row--overdue' : ''}`}>
      <div className="task-row__summary">
        <button
          type="button"
          className="task-row__checkbox"
          aria-label={t('tasks.statusAdvance', { status: statusLabel })}
          title={t('tasks.statusTitle', { status: statusLabel })}
          disabled={isPending}
          onClick={() => onPatchStatus(task.id, cycleStatus(task.status))}
        >
          <TaskStatusGlyph status={task.status} />
        </button>

        <button
          type="button"
          className="task-row__title"
          onClick={onToggleExpand}
          aria-expanded={expanded}
        >
          <span>{task.title}</span>
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>

        {editingDue ? (
          <input
            ref={dueDateRef}
            type="date"
            className="task-row__due-input"
            value={dueValue}
            autoFocus
            disabled={isPending}
            onChange={(e) => setDueValue(e.target.value)}
            onBlur={handleDueSave}
            onKeyDown={handleDueKeyDown}
            aria-label={t('tasks.editDueDate')}
          />
        ) : (
          <button
            type="button"
            className={`task-row__due ${isOverdue ? 'task-row__due--overdue' : ''}`}
            title={task.dueAt ? t('tasks.dueTitle', { date: task.dueAt }) : t('tasks.setDueDate')}
            aria-label={task.dueAt ? t('tasks.dueDate', { date: task.dueAt }) : t('tasks.addDueDate')}
            disabled={isPending}
            onClick={(e) => {
              e.stopPropagation()
              setDueValue(task.dueAt ?? '')
              setEditingDue(true)
            }}
          >
            {task.dueAt ? (
              <time dateTime={task.dueAt}>{task.dueAt}</time>
            ) : (
              <Calendar size={12} aria-hidden />
            )}
          </button>
        )}
      </div>

      {expanded && (
        <div className="task-row__detail">
          {onSchedule && <button type="button" className="toolbar-button" disabled={isPending} onClick={onSchedule}>
            {{ en: 'Schedule', de: 'Einplanen', fa: 'زمان‌بندی' }[locale]}
          </button>}
          <label className="task-row__detail-label">
            {t('tasks.status')}
            <select
              value={task.status}
              onChange={(e) => onPatchStatus(task.id, e.target.value)}
              className="task-row__status-select"
              disabled={isPending}
            >
              {STATUS_ORDER.map((status) => {
                return (
                  <option key={status} value={status}>
                    {t(`tasks.statuses.${status}`)}
                  </option>
                )
              })}
            </select>
          </label>

          {task.tags.length > 0 && (
            <div className="task-row__tags">
              {task.tags.map((tag) => (
                <span key={tag} className="tag-badge">#{tag}</span>
              ))}
            </div>
          )}
          {task.scheduledAt && <p className="task-row__meta"><strong>{t('tasks.scheduled')}:</strong> {task.scheduledAt}</p>}
          {task.rrule && <p className="task-row__meta"><strong>{t('tasks.recurrence')}:</strong> {task.rrule}</p>}
          {task.priority !== 0 && (
            <p className="task-row__meta"><strong>{t('tasks.priority')}:</strong> {task.priority > 0 ? `+${task.priority}` : task.priority}</p>
          )}
          {task.sourceNotePath && (
            <button
              type="button"
              className="task-row__open-note"
              disabled={isPending}
              onClick={() => onOpenNote(task.sourceNotePath!)}
            >
              {t('tasks.openSourceNote')}
            </button>
          )}
          {isPending && <p className="task-row__meta"><strong>{t('tasks.saving')}</strong></p>}
        </div>
      )}
    </li>
  )
})

// Read in bounded pages instead of requesting an unbounded SQLite response.
const ALL_TASKS_PAGE_SIZE = 500
const MAX_LOADED_TASKS = 20_000
const BUILT_IN_STATUSES = STATUS_ORDER
const SORT_OPTIONS: TaskSortKey[] = ['due', 'status', 'priority', 'created']

interface FilterBarProps {
  filter: TaskFilter
  sortKey: TaskSortKey
  onSetFilter: (p: Partial<TaskFilter>) => void
  onClearFilter: () => void
  onSetSort: (k: TaskSortKey) => void
}

/** Renders task filtering and sorting controls. */
const FilterBar = memo(function FilterBar({ filter, sortKey, onSetFilter, onClearFilter, onSetSort }: FilterBarProps) {
  const { t } = useI18n()
  const hasActiveFilter = !!(filter.status ?? filter.tag ?? filter.dueBefore)
  return (
    <div className="task-filter-bar">
      <label className="task-filter-bar__label">
        {t('tasks.status')}
        <select value={filter.status ?? ''} onChange={(e) => onSetFilter({ status: e.target.value || undefined })}>
          <option value="">{t('tasks.all')}</option>
          {BUILT_IN_STATUSES.map((status) => {
            return <option key={status} value={status}>{t(`tasks.statuses.${status}`)}</option>
          })}
        </select>
      </label>
      <label className="task-filter-bar__label">
        {t('tasks.dueBefore')}
        <input type="date" value={filter.dueBefore ?? ''} onChange={(e) => onSetFilter({ dueBefore: e.target.value || undefined })} />
      </label>
      <label className="task-filter-bar__label">
        {t('tasks.sort')}
        <select value={sortKey} onChange={(e) => onSetSort(e.target.value as TaskSortKey)}>
          {SORT_OPTIONS.map((option) => <option key={option} value={option}>{t(`tasks.sortOptions.${option}`)}</option>)}
        </select>
      </label>
      {hasActiveFilter && <button type="button" className="toolbar-button" onClick={onClearFilter} title={t('tasks.clearFilters')}>{t('tasks.clear')}</button>}
    </div>
  )
})

/** Groups indexed task rows into the note-shaped payload used for Google Tasks sync. */
function groupVaultTasks(rows: TaskRow[]): VaultTaskNote[] {
  const notes = new Map<string, VaultTaskNote>()
  for (const task of rows) {
    if (!task.sourceNotePath) continue
    const note = notes.get(task.sourceNotePath) ?? { path: task.sourceNotePath, tasks: [] }
    note.tasks.push({
      id: task.id,
      text: task.title,
      checked: task.status === 'done' || task.status === 'cancelled',
      line: task.line,
      dueDate: task.dueAt,
    })
    notes.set(task.sourceNotePath, note)
  }
  return [...notes.values()]
}

export interface TaskPanelProps {
  taskFilter?: { query: string; change(query: string): void }
  onOpenBoard?: () => void
  embedded?: boolean
  vaultOpen: boolean
  vaultId: string
  onClose: () => void
  onOpenNote: (path: string) => void
  runSourceNoteMutation?: RunSourceNoteMutation
  calendarConfig?: CalendarSyncConfig
}

/** Renders indexed vault tasks together with optional Google Calendar and Tasks data. */
export const TaskPanel = memo(function TaskPanel({
  embedded = false,
  taskFilter,
  onOpenBoard,
  vaultOpen,
  vaultId,
  onClose,
  onOpenNote,
  runSourceNoteMutation,
  calendarConfig,
}: TaskPanelProps) {
  const { t } = useI18n()
  const store = useTaskStore(vaultId, runSourceNoteMutation)
  const scheduleRef = useRef<((id: string) => void) | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [pushingVaultTasks, setPushingVaultTasks] = useState(false)
  const [vaultSyncSummary, setVaultSyncSummary] = useState<string | null>(null)
  const [allGoogleTasksVisible, setAllGoogleTasksVisible] = useState(false)
  const [vaultTaskLoadError, setVaultTaskLoadError] = useState<string | null>(null)
  const [allVaultTasks, setAllVaultTasks] = useState<TaskRow[]>([])
  const [vaultTasksComplete, setVaultTasksComplete] = useState(false)
  const taskRevision = store.tasks
    .map(task => JSON.stringify([task.id, task.title, task.updatedAt, task.status, task.dueAt]))
    .sort()
    .join('|')

  // Calendar mirroring must use the complete vault task set, not whatever
  // filter happens to be active in the local task list. The primitive revision
  // key avoids a fetch loop caused by the store's freshly sorted array identity.
  useEffect(() => {
    if (!vaultOpen || !calendarConfig?.enabled) {
      setAllVaultTasks([])
      setVaultTasksComplete(false)
      return
    }
    let cancelled = false
    setVaultTasksComplete(false)
    setVaultTaskLoadError(null)
    void (async () => {
      const rows: TaskRow[] = []
      while (!cancelled && rows.length < MAX_LOADED_TASKS) {
        const page = await indexerQueryTasks(vaultId, {}, ALL_TASKS_PAGE_SIZE, rows.length)
        if (cancelled) return
        rows.push(...page)
        if (page.length < ALL_TASKS_PAGE_SIZE) {
          setAllVaultTasks(rows)
          setVaultTasksComplete(true)
          return
        }
      }
      if (cancelled) return
      // An incomplete snapshot must never be used to complete remote tasks.
      const more = await indexerQueryTasks(vaultId, {}, 1, rows.length)
      if (cancelled) return
      setAllVaultTasks(rows)
      setVaultTasksComplete(more.length === 0)
      if (more.length) setVaultTaskLoadError('tasks.google.incompleteVaultTasks')
    })().catch(() => {
      if (!cancelled) {
        setAllVaultTasks([])
        setVaultTasksComplete(false)
        setVaultTaskLoadError('tasks.google.vaultTaskLoadError')
      }
    })
    return () => {
      cancelled = true
    }
  }, [calendarConfig?.enabled, vaultOpen, vaultId, taskRevision])

  const vaultTaskNotes = useMemo(() => groupVaultTasks(allVaultTasks), [allVaultTasks])
  const calendarSync = useGoogleCalendarSync({
    config: calendarConfig,
    vaultId,
    vaultNotes: vaultTaskNotes,
    vaultTasksComplete,
  })

  const handlePatchStatus = useCallback((taskId: string, status: string) => {
    void store.patchStatus(taskId, status).catch(() => undefined)
  }, [store])
  const handlePatchDue = useCallback((taskId: string, dueAt: string | null) => {
    void store.patchDue(taskId, dueAt).catch(() => undefined)
  }, [store])
  const handleToggleExpand = useCallback((id: string) => {
    setExpandedId((prev) => (prev === id ? null : id))
  }, [])

  const listId = calendarConfig?.google_task_list_id || '@default'
  const scope = JSON.stringify([vaultId, calendarSync.accountGeneration, calendarSync.authedEmail, listId])
  const [review, setReview] = useState<{
    scope: string
    local: TaskRow[]
    remote: typeof calendarSync.tasks
    changes: readonly GoogleTaskSyncMutation[]
    pending: number
  } | null>(null)
  const currentReview = review?.scope === scope && review.local === allVaultTasks &&
    review.remote === calendarSync.tasks && calendarSync.status === 'synced' &&
    vaultTasksComplete && calendarConfig?.push_vault_tasks ? review : null
  useEffect(() => {
    if (!currentReview) setReview(null)
  }, [currentReview])
  const firstKind = currentReview?.changes[0]?.kind
  const sharedKind = firstKind && currentReview?.changes.every(change => change.kind === firstKind) ? firstKind : null
  const actionName = (kind: GoogleTaskSyncMutation['kind']) =>
    t(kind === 'create' ? 'tasks.google.create' : kind === 'complete' ? 'tasks.google.complete' : 'tasks.google.update')
  const handlePushVaultTasks = async (approve = false) => {
    if (pushingVaultTasks || !vaultTasksComplete || calendarSync.status !== 'synced') return
    setPushingVaultTasks(true)
    setVaultSyncSummary(null)
    try {
      let staged = false
      setReview(null)
      const result = await calendarSync.syncVaultTasks((changes, pending) => {
        if (approve && currentReview && pending === currentReview.pending &&
          JSON.stringify(currentReview.changes) === JSON.stringify(changes)) return true
        setReview({ scope, local: allVaultTasks, remote: calendarSync.tasks, changes, pending })
        staged = true
        return false
      })
      if (staged) return
      setVaultSyncSummary(t('tasks.google.pushResult', {
        created: result.created,
        updated: result.updated,
        skipped: result.skipped,
        failed: result.failed,
        pending: result.pending,
      }))
    } finally {
      setPushingVaultTasks(false)
    }
  }

  if (!vaultOpen) {
    return embedded ? <p className="empty-state">{t('tasks.openVault')}</p> : null
  }

  const calendarStatusLabel = calendarSync.status === 'reconnect-required'
    ? t('integrations.google.reconnect')
    : t(`integrations.google.status.${calendarSync.status}`)

  const query = taskFilter?.query.trim().toLocaleLowerCase()
  const listed = query ? store.tasks.filter(task =>
    task.title.toLocaleLowerCase().includes(query) || task.sourceNotePath?.toLocaleLowerCase().includes(query),
  ) : store.tasks
  const body = (
    <div className="task-workspace">
      <div className="task-scheduling">
      {vaultId ? <PlannerWorkspace scheduleRef={scheduleRef} taskFilter={taskFilter} key={`${vaultId}:${calendarSync.accountGeneration}:${calendarSync.authedEmail ?? ''}:${calendarConfig?.google_calendar_id ?? ''}:${calendarConfig?.google_task_list_id ?? ''}`} vaultId={vaultId} tasks={calendarConfig?.enabled && vaultTasksComplete ? allVaultTasks : store.tasks} showEvents={calendarConfig?.show_events_in_tasks !== false} events={calendarSync.events} remoteTasks={calendarSync.tasks} calendarId={calendarConfig?.google_calendar_id || 'primary'} taskListId={calendarConfig?.google_task_list_id || '@default'} connected={calendarSync.status === 'synced'} googleAccount={calendarSync.authedEmail} calendarWritable={calendarSync.calendars.some(calendar => (calendarConfig?.google_calendar_id && calendarConfig.google_calendar_id !== 'primary' ? calendar.id === calendarConfig.google_calendar_id : calendar.primary) && calendar.writable)} runSourceNoteMutation={runSourceNoteMutation} onReload={async()=>{store.load();await calendarSync.refresh()}} onOpenNote={onOpenNote}/> : null}
      {calendarConfig?.enabled ? (
        <section className="task-google" aria-label={t('tasks.google.ariaLabel')}>
          <div className="section-heading-row">
            <div>
              <h3>{t('tasks.google.title')}</h3>
              <p className="health-subtitle">
                {calendarSync.authedEmail && !currentReview ? `${calendarStatusLabel} · ${calendarSync.authedEmail}` : calendarStatusLabel}
              </p>
            </div>
            <div className="calendar-sync-actions">
              <button
                type="button"
                className="toolbar-button"
                onClick={() => { setReview(null); void calendarSync.refresh() }}
                disabled={calendarSync.status === 'syncing' || calendarSync.status === 'authorizing'}
              >
                <RefreshCw size={14} /> {t('tasks.google.sync')}
              </button>
              {calendarConfig.push_vault_tasks && !currentReview && <button
                type="button"
                className="toolbar-button"
                onClick={() => void handlePushVaultTasks()}
                disabled={pushingVaultTasks || !vaultTasksComplete || calendarSync.status !== 'synced'}
              >
                {t(pushingVaultTasks ? 'tasks.google.pushingVaultTasks' : 'tasks.google.pushVaultTasks')}
              </button>}
            </div>
          </div>
          {calendarConfig.push_vault_tasks && !currentReview && <p className="health-subtitle">{t('tasks.google.bulkScope')}</p>}
          {currentReview && <section className="task-batch-review" aria-label={t('tasks.google.reviewTitle')}>
            {sharedKind && <strong>{actionName(sharedKind)}</strong>}
            <p>{calendarSync.authedEmail} · {calendarSync.taskLists.find(list => list.id === listId)?.title ??
              (listId === '@default' ? t('tasks.google.defaultList') : listId)}</p>
            <ReviewList label={t('tasks.google.reviewTitle')} items={currentReview.changes} render={change => {
              const old = 'taskId' in change ? currentReview.remote.find(task => task.id === change.taskId) : undefined
              const title = change.kind === 'complete' ? old?.title : change.title
              return <>
                {!sharedKind && <strong>{actionName(change.kind)} · </strong>}{old && old.title !== title && <><bdi>{old.title}</bdi> → </>}<bdi>{title}</bdi>
                {change.kind !== 'complete' && (old?.due || change.due) && <> · {old?.due?.slice(0, 10)}{old?.due && ' → '}{change.due?.slice(0, 10) ?? '—'}</>}
                {change.kind === 'update' && change.status === 'needsAction' && <> · {t('tasks.google.reopen')}</>}
              </>
            }}/>
            {currentReview.pending > 0 && <p>{t('tasks.google.laterBatch', {count: currentReview.pending})}</p>}
            <div className="calendar-sync-actions">
              <button type="button" className="toolbar-button" onClick={() => setReview(null)}>{t('actions.cancel')}</button>
              <button type="button" className="toolbar-button" disabled={pushingVaultTasks} onClick={() => void handlePushVaultTasks(true)}>
                {t('tasks.google.approveBatch', {count: currentReview.changes.length})}
              </button>
            </div>
          </section>}
          {calendarSync.error ? <p className="error-state" role="alert">{calendarSync.error}</p> : null}
          {vaultTaskLoadError && <p className="error-state" role="alert">{t(vaultTaskLoadError)}</p>}
          {vaultSyncSummary && <p className="health-subtitle" role="status">{vaultSyncSummary}</p>}

          <div>
            <h4>{t('tasks.google.tasks')}</h4>
            {calendarSync.tasks.length === 0 ? (
              <p className="health-subtitle">{t('tasks.google.noTasks')}</p>
            ) : (
              <ul className="google-task-list">
                {(allGoogleTasksVisible ? calendarSync.tasks : calendarSync.tasks.slice(0, 12)).map((task) => (
                  <li key={task.id}>
                    <span><bdi>{task.title}</bdi>
                      {task.due ? <time dateTime={task.due}> · {task.due.slice(0, 10)}</time> : null}
                    </span>
                    {task.status !== 'completed' ? (
                      <button type="button" className="toolbar-button" onClick={() => void calendarSync.completeTask(task.id)}>
                        {t('tasks.google.complete')}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {calendarSync.tasks.length > 12 && (
              <button type="button" className="toolbar-button" aria-expanded={allGoogleTasksVisible}
                onClick={() => setAllGoogleTasksVisible(visible => !visible)}>
                {allGoogleTasksVisible ? t('tasks.google.showFewer') : t('tasks.google.showAll', { count: calendarSync.tasks.length })}
              </button>
            )}
          </div>
        </section>
      ) : null}

      </div>
      <div className="task-local">
      {onOpenBoard && <button className="toolbar-button" type="button" onClick={onOpenBoard}>{t('tasks.activeNoteBoard')}</button>}
      <FilterBar
        filter={store.filter}
        sortKey={store.sortKey}
        onSetFilter={store.setFilter}
        onClearFilter={store.clearFilter}
        onSetSort={store.setSortKey}
      />

      {store.isLoading && <p className="health-subtitle">{t('tasks.loading')}</p>}
      {store.error && <p className="error-state" role="alert">{store.error}</p>}
      {store.mutationError && <p className="error-state" role="alert">{store.mutationError}</p>}

      {!store.isLoading && !store.error && (
        <ul className="task-list">
          {listed.length === 0 ? (
            <li className="empty-state">{t('tasks.noMatches')}</li>
          ) : (
            listed.map((task) => (
              <TaskRowItem
                key={task.id}
                task={task}
                expanded={expandedId === task.id}
                isPending={store.pendingTaskIds.has(task.id)}
                onSchedule={vaultId ? () => scheduleRef.current?.(task.id) : undefined}
                onToggleExpand={() => handleToggleExpand(task.id)}
                onPatchStatus={handlePatchStatus}
                onPatchDue={handlePatchDue}
                onOpenNote={onOpenNote}
              />
            ))
          )}
        </ul>
      )}
      {!store.isLoading && !store.error && store.hasMore && (
        <button className="toolbar-button" type="button" onClick={store.loadMore}>Load more tasks</button>
      )}
      </div>
    </div>
  )

  if (embedded) return <div className="knowledge-workbench-embed">{body}</div>

  return (
    <UnifiedPanelShell
      title={t('tasks.title')}
      subtitle={`${listed.length} ${listed.length === 1 ? t('tasks.taskSingular') : t('tasks.taskPlural')}${store.filter.status ? ` · ${t(`tasks.statuses.${store.filter.status}`)}` : ''}`}
      icon={<CheckSquare size={18} />}
      ariaLabel={t('tasks.ariaLabel')}
      helpTopic="tasks"
      onClose={onClose}
      className="task-panel"
      headerActions={(
        <button type="button" className="toolbar-button" aria-label={t('tasks.refreshAria')} onClick={store.load}>
          <RefreshCw size={14} /> {t('tasks.refresh')}
        </button>
      )}
    >
      {body}
    </UnifiedPanelShell>
  )
})
