import { assertNoAmbiguousTaskRebindings, assertUnambiguousTaskTitles, indexTaskOwners, sourceMarker } from '../lib/workspace/taskMirrorIdentity'
import { type Ref, useImperativeHandle, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { TaskRow } from '../hooks/useTaskStore'
import type { RunSourceNoteMutation } from '../hooks/useTaskStore'
import { googleCalendarCreateTask, googleCalendarListTasks, googlePlannerWrite, type CalendarEvent, type GoogleTask } from '../bridge/commands/google_calendar'
import { vaultReadNote, vaultSaveNote } from '../bridge/commands/vault'
import { indexerSyncNoteTasks } from '../bridge/commands/indexer'
import { layoutPlannerDay, planReconciliation, rewritePlannerTask, weekDays, type PlannerBlock, type PlannerTaskValue } from '../lib/planner'
import { plannerGoogleTaskBaseKey, readGoogleOwnedPlannerBlocks, serializeGoogleOwnedPlannerBlocks } from '../lib/plannerGoogleOwnership'
import { plannerReviewDirectionLabel } from '../lib/plannerReviewLabels'
import { formatLocalDate } from '@scriptor/core/date'
import '../styles/planner.css'
import { useI18n } from '../lib/i18n'

const CALENDAR_WRITE_HELP = {
  en: 'Calendar writes are unavailable until a writable calendar is confirmed in Google settings. You can still review and import its events.',
  de: 'Kalenderänderungen sind erst nach Bestätigung eines beschreibbaren Kalenders in den Google-Einstellungen verfügbar. Sie können Ereignisse weiterhin prüfen und importieren.',
  fa: 'تا تأیید یک تقویم قابل‌ویرایش در تنظیمات گوگل، نوشتن در تقویم در دسترس نیست. همچنان می‌توانید رویدادها را بررسی و وارد کنید.',
}

export interface PlannerWorkspaceProps {
  scheduleRef?: Ref<(id: string) => void>
  taskFilter?: { query: string; change(query: string): void }
  vaultId: string
  tasks: TaskRow[]
  events: CalendarEvent[]
  showEvents?: boolean
  remoteTasks: GoogleTask[]
  calendarId: string
  taskListId: string
  connected: boolean
  googleAccount?: string | null
  calendarWritable?: boolean
  runSourceNoteMutation?: RunSourceNoteMutation
  onReload: () => void | Promise<void>
  onOpenNote: (path: string) => void
}
type Review = { kind: 'task'; task: TaskRow; remote?: GoogleTask; direction: string } | {kind: 'event'; block: PlannerBlock; remote?: CalendarEvent; direction: string}
const taskValue = (task: TaskRow): PlannerTaskValue => ({title:task.title,done:task.status === 'done' || task.status === 'cancelled',due:task.dueAt})
const remoteValue = (task: GoogleTask): PlannerTaskValue => ({title:task.title,done:task.status === 'completed',due:task.due?.slice(0,10) ?? null})
const eventValue = (event: CalendarEvent) => ({title:event.summary,start:event.start,end:event.end})
const inputTime = (iso: string) => { const date = new Date(iso); return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16) }
const DATE_LANG = { en: 'en-US', de: 'de-DE', fa: 'fa-IR-u-ca-gregory' } as const
const readableTime = (iso: string, locale: 'en' | 'de' | 'fa') => { const date = new Date(iso); return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(DATE_LANG[locale], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }) }
const readablePeriod = (start: string, end: string, locale: 'en' | 'de' | 'fa') => `${readableTime(start, locale)} – ${readableTime(end, locale)}`
function readBases(key: string): Record<string,PlannerTaskValue> {
  try {
    const raw = localStorage.getItem(key)
    if (!raw || raw.length > 1024*1024) return {}
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    return Object.fromEntries(Object.entries(value).slice(0,500).filter(([,row]) => row && typeof row.title === 'string' && row.title.length <= 2048 && typeof row.done === 'boolean' && (row.due === null || /^\d{4}-\d{2}-\d{2}$/.test(row.due))))
  } catch { return {} }
}

/** Local scheduling stays available offline. Provider changes require review and native consent. */
export function PlannerWorkspace({scheduleRef,taskFilter,vaultId,tasks,events,showEvents = true,remoteTasks,calendarId,taskListId,connected,googleAccount = null,calendarWritable = false,runSourceNoteMutation,onReload,onOpenNote}: PlannerWorkspaceProps) {
  const { locale, t } = useI18n()
  const storageKey = `scriptor:planner:v1:${encodeURIComponent(vaultId)}`
  const owner = googleAccount ? { account: googleAccount, calendarId } : null
  const baseKey = plannerGoogleTaskBaseKey(vaultId, googleAccount, taskListId)
  const [blocks,setBlocks] = useState<PlannerBlock[]>(() => {try {return readGoogleOwnedPlannerBlocks(localStorage.getItem(storageKey), owner)} catch {return []}})
  const [bases,setBases] = useState(() => readBases(baseKey))
  const [day,setDay] = useState(formatLocalDate())
  const [taskId,setTaskId] = useState('')
  const [localQuery, setLocalQuery] = useState('')
  const taskSearch = taskFilter?.query ?? localQuery
  const setTaskSearch = taskFilter?.change ?? setLocalQuery
  const [start,setStart] = useState(`${formatLocalDate()}T09:00`)
  const [end,setEnd] = useState(`${formatLocalDate()}T10:00`)
  const [eventId,setEventId] = useState('')
  const [customTime, setCustomTime] = useState(false)
  const [timeline, setTimeline] = useState(false)
  const [review,setReview] = useState<Review[] | null>(null)
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState<string | null>(null)
  const cancelRef = useRef(false)
  const mountedRef = useRef(false)
  const contextKey = JSON.stringify([vaultId, googleAccount, calendarId, taskListId])
  const currentContextRef = useRef(contextKey)
  useLayoutEffect(() => { currentContextRef.current = contextKey }, [contextKey])
  const contextCurrent = () => mountedRef.current && currentContextRef.current === contextKey
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false; cancelRef.current = true }
  }, [])
  const days = useMemo(() => weekDays(day), [day])
  const selectedBlock = blocks.find(block => block.taskId === taskId)
  const availableEvents = events.filter(event => !event.allDay && event.status !== 'cancelled')
  const selectTask = (id: string) => {
    setMessage(null)
    const block = blocks.find(item => item.taskId === id)
    setTaskId(id)
    setEventId(block?.eventId ?? '')
    setStart(block ? inputTime(block.start) : `${day}T09:00`)
    setEnd(block ? inputTime(block.end) : `${day}T10:00`)
    setCustomTime(Boolean(block))
  }
  const taskSelect = useRef<HTMLSelectElement>(null)
  useImperativeHandle(scheduleRef, () => (id: string) => {
    if (taskId !== id) selectTask(id)
    taskSelect.current?.focus()
  })
  const changeDay = (next: string) => {
    setMessage(null)
    setDay(next)
    if (customTime || selectedBlock || eventId) return
    setStart(`${next}T09:00`)
    setEnd(`${next}T10:00`)
  }
  const selectEvent = (id: string) => {
    setMessage(null)
    setEventId(id)
    const event = availableEvents.find(row => row.id === id)
    if (!event) return
    setCustomTime(true)
    setStart(inputTime(event.start))
    setEnd(inputTime(event.end))
  }
  // Bound DOM option counts without hiding tasks past an arbitrary index.
  const taskChoices = useMemo(() => {
    const query = taskSearch.trim().toLocaleLowerCase()
    const selected = tasks.find(task => task.id === taskId)
    const matches = tasks.filter(task => task.id !== taskId && (!query || task.title.toLocaleLowerCase().includes(query) || (task.sourceNotePath ?? '').toLocaleLowerCase().includes(query))).slice(0, 199)
    return selected ? [selected, ...matches] : matches.slice(0, 200)
  }, [tasks, taskId, taskSearch])
  const saveBlocks = (next: PlannerBlock[]) => {
    if (!contextCurrent()) return
    if (next.length > 500) throw new Error(t('plannerWorkspace.limitBlocks'))
    localStorage.setItem(storageKey,serializeGoogleOwnedPlannerBlocks(next, owner)); setBlocks(next)
  }
  const saveBase = (id: string,value: PlannerTaskValue) => {
    if (!contextCurrent()) return
    const next = {...bases,[id]:value}
    setBases(next)
    localStorage.setItem(baseKey,JSON.stringify(next))
  }
  const schedule = () => {
    if (!contextCurrent()) return
    try {
      const task = tasks.find(row => row.id === taskId)
      if (!task) throw new Error(t('plannerWorkspace.selectTaskError'))
      const begin = new Date(start); const finish = new Date(end)
      if (!Number.isFinite(begin.getTime()) || !Number.isFinite(finish.getTime()) || finish <= begin || finish.getTime()-begin.getTime() > 7*86400000) throw new Error(t('plannerWorkspace.durationError'))
      const remote = availableEvents.find(row => row.id === eventId)
      const sameLink = Boolean(eventId && selectedBlock?.eventId === eventId)
      if (eventId && !sameLink && !remote) throw new Error(t('plannerWorkspace.eventMissing'))
      if (eventId && blocks.some(block => block.taskId !== taskId && block.eventId === eventId)) {
        throw new Error(t('plannerWorkspace.eventInUse'))
      }
      const block: PlannerBlock = {
        taskId, title: task.title, start: begin.toISOString(), end: finish.toISOString(),
        eventId: eventId || undefined,
        base: sameLink ? selectedBlock?.base : remote ? eventValue(remote) : undefined,
      }
      saveBlocks([...blocks.filter(row => row.taskId !== taskId),block]); setReview(null);setMessage(t('plannerWorkspace.blockSaved'))
    } catch(error) {setMessage(String(error))}
  }
  const prepare = () => {
    if (!contextCurrent()) return
    const rows: Review[] = []
    const nextBases = {...bases}
    let owners: Map<string, GoogleTask>
    try {
      const ids = new Set(tasks.map(task => task.id))
      if (ids.size !== tasks.length || tasks.some(task => !task.id.trim())) throw new Error(t('plannerWorkspace.duplicateMapping'))
      const local = tasks.map(task => ({ path: task.sourceNotePath || task.id, tasks: [{ id: task.id, text: task.title }] }))
      assertUnambiguousTaskTitles(local)
      assertNoAmbiguousTaskRebindings(vaultId, local, remoteTasks)
      owners = indexTaskOwners(vaultId, ids, remoteTasks).byTaskId
    } catch (error) {
      setReview(null)
      setMessage(String(error))
      return
    }
    for (const task of tasks) {
      const remote = owners.get(task.id)
      const direction = remote ? planReconciliation(bases[task.id] ?? null,taskValue(task),remoteValue(remote))
        : Object.hasOwn(bases, task.id) ? 'missing task' : 'create'
      if (direction !== 'equal') rows.push({kind:'task',task,remote,direction})
      else nextBases[task.id] = taskValue(task)
    }
    for (const block of blocks) {
      const remote = events.find(event => event.id === block.eventId)
      const local = {title:block.title,start:block.start,end:block.end}
      const direction = remote ? planReconciliation(block.base ?? null,local,eventValue(remote)) : block.eventId ? 'missing event' : 'create'
      if (direction !== 'equal') rows.push({kind:'event',block,remote,direction})
    }
    try {localStorage.setItem(baseKey,JSON.stringify(nextBases));setBases(nextBases)} catch(error) {setMessage(String(error));return}
    setReview(rows);setMessage(rows.length ? t('plannerWorkspace.reviewInstructions') : t('plannerWorkspace.noDiffs'))
  }
  const apply = async (row: Review,direction: 'push' | 'pull') => {
    if (busy || !contextCurrent()) return
    if (!connected) { setMessage(t('plannerWorkspace.refreshConnection')); return }
    if (direction === 'push' && row.kind === 'event' && !calendarWritable) {
      setMessage(CALENDAR_WRITE_HELP[locale])
      return
    }
    setBusy(true);cancelRef.current=false;setMessage(null)
    let completionPending = false
    try {
      if (row.kind === 'task') {
        const value = direction === 'pull' && row.remote ? remoteValue(row.remote) : taskValue(row.task)
        if (direction === 'pull') {
          const path = row.task.sourceNotePath
          if (!path) throw new Error(t('plannerWorkspace.missingSource'))
          const mutate = async () => {
            if (!contextCurrent()) return
            const note = await vaultReadNote(path, vaultId)
            if (!contextCurrent()) return
            const markdown = rewritePlannerTask(note.markdown,row.task,value)
            if (cancelRef.current) throw new Error(t('plannerWorkspace.cancelledBeforeSave'))
            await vaultSaveNote(path,markdown,note.metadata.content_hash,false,vaultId)
            if (!contextCurrent()) return
            await indexerSyncNoteTasks(vaultId, path)
          }
          if (runSourceNoteMutation) {if (!await runSourceNoteMutation(path,mutate)) throw new Error(t('plannerWorkspace.saveSourceFirst'))}
          else await mutate()
        } else if (row.remote) {
          if (!row.remote.etag) throw new Error(t('plannerWorkspace.refreshTaskRevision'))
          await googlePlannerWrite({kind:'task',taskListId,taskId:row.remote.id,etag:row.remote.etag,title:value.title,due:value.due ? `${value.due}T00:00:00Z` : null,done:value.done})
        } else {
          if (row.direction === 'duplicate mapping') throw new Error(t('plannerWorkspace.duplicateMapping'))
          if (row.direction !== 'create' || Object.hasOwn(bases, row.task.id)) {
            throw new Error(plannerReviewDirectionLabel('missing task', locale))
          }
          // Check for a concurrent create just before submitting this row.
          const latest = await googleCalendarListTasks(taskListId)
          if (!contextCurrent()) return
          assertNoAmbiguousTaskRebindings(vaultId, [{ tasks: [{ id: row.task.id, text: row.task.title }] }], latest)
          if (indexTaskOwners(vaultId, new Set([row.task.id]), latest).byTaskId.has(row.task.id)) {
            setReview(null)
            await onReload()
            throw new Error(t('plannerWorkspace.duplicateMapping'))
          }
          const created = await googleCalendarCreateTask({taskListId,title:value.title,notes:sourceMarker(vaultId,row.task.id),due:value.due ? `${value.due}T00:00:00Z` : null})
          if (!contextCurrent()) return
          // Acknowledged creates must leave the review even if persistence or refresh fails.
          setReview(null)
          const saved = remoteValue(created)
          completionPending = value.done && !saved.done
          saveBase(row.task.id, saved)
        }
        if (!contextCurrent()) return
        if (row.remote) saveBase(row.task.id,value)
      } else {
        let block = {...row.block}
        if (direction === 'pull' && row.remote) {
          if (row.remote.status === 'cancelled') throw new Error(t('plannerWorkspace.eventCancelled'))
          if (row.remote.allDay) throw new Error(t('plannerWorkspace.allDayError'))
          block = {...block,...eventValue(row.remote),base:eventValue(row.remote)}
        } else {
          if (block.eventId && !row.remote) throw new Error(t('plannerWorkspace.eventMissing'))
          const id = row.remote?.id ?? blocks.find(item=>item.taskId===block.taskId)?.eventId ?? `scriptor${crypto.randomUUID().replaceAll('-','')}`
          // Persist the identity before submission; retries cannot create a second event.
          block = {...block,eventId:id}
          saveBlocks(blocks.map(item => item.taskId === block.taskId ? block : item))
          const result = await googlePlannerWrite({kind:'event',calendarId,eventId:id,etag:row.remote?.etag ?? null,title:block.title,start:block.start,end:block.end,create:!row.remote})
          if (!contextCurrent()) return
          block = {...block,eventId:result.id,base:{title:block.title,start:block.start,end:block.end}}
        }
        saveBlocks(blocks.map(item => item.taskId === block.taskId ? block : item))
      }
      if (!contextCurrent()) return
      setReview(null);await onReload()
      if (contextCurrent()) {
        if (completionPending) {
          setMessage(t('plannerWorkspace.taskCreatedPendingReview'))
          return
        }
        const subject = row.kind === 'event'
          ? tasks.find(task => task.id === row.block.taskId)?.title ?? row.block.title
          : row.task.title
        setMessage(cancelRef.current ? t('plannerWorkspace.activeFinished') :
          `${t('plannerWorkspace.changeApplied')} · ${t(direction === 'pull' ? 'plannerWorkspace.directionFromGoogle' : 'plannerWorkspace.directionToGoogle')} · ${subject} · ${new Date().toLocaleString(DATE_LANG[locale])}.`)
      }
    } catch(error) {if (contextCurrent()) setMessage(String(error))} finally {if (contextCurrent()) setBusy(false)}
  }
  const shownEvents = showEvents ? events.filter(event => !blocks.some(block => block.eventId === event.id)) : []
  const timed = [...blocks.map(block=>({id:`local:${block.taskId}`,start:block.start,end:block.end,title:block.title,block})),...shownEvents.filter(event=>!event.allDay && event.status!=='cancelled').map(event=>({id:`remote:${event.id}`,start:event.start,end:event.end,title:event.summary,block:undefined}))]
  return <section className="planner-workspace" aria-label={t('plannerWorkspace.title')} lang={locale} dir={locale === 'fa' ? 'rtl' : 'ltr'}>
    <div className="planner-header">
      <h3>{t('plannerWorkspace.title')}</h3>
      <label className="planner-week-control">{t('plannerWorkspace.weekContaining')}
        <input type="date" value={day} onChange={e=>changeDay(e.target.value || formatLocalDate())}/>
      </label>
      <button type="button" className="toolbar-button" aria-pressed={timeline} onClick={() => setTimeline(!timeline)}>
        {t('plannerWorkspace.timeline')}
      </button>
    </div>
    {connected && !calendarWritable && <p className="health-subtitle" role="note">{CALENDAR_WRITE_HELP[locale]}</p>}
    <div className={timeline ? 'planner-week' : 'planner-week planner-agenda'} role="list" aria-label={t('plannerWorkspace.weekGrid')}>
      {days.map(date => <section role="listitem" className="planner-day" key={date} aria-label={date}>
        <h4><button type="button" aria-label={new Date(`${date}T12:00:00`).toLocaleDateString(DATE_LANG[locale], {dateStyle:'full'})} aria-pressed={date === day} onClick={() => changeDay(date)}>
          <time dateTime={date}>
            <span className="planner-weekday">{new Date(`${date}T12:00:00`).toLocaleDateString(DATE_LANG[locale],{weekday:'short'})}</span>
            {locale === 'fa' && <span className="planner-weekday-narrow">{new Date(`${date}T12:00:00`).toLocaleDateString(DATE_LANG[locale],{weekday:'narrow'})}</span>}
            <strong>{new Date(`${date}T12:00:00`).toLocaleDateString(DATE_LANG[locale],{day:'numeric'})}</strong>
          </time>
        </button></h4>
        <div className="planner-day__timeline" data-date={date}><div className="planner-day__hours" aria-hidden="true">{[0,6,12,18].map(hour=><span key={hour}>{String(hour).padStart(2,'0')}:00</span>)}</div>
          {layoutPlannerDay(timed,date).map(slot=>{const item=timed.find(row=>row.id===slot.id)!;return <button type="button" key={item.id} className={`planner-block ${item.block?'':'planner-block--remote'}`} style={{insetBlockStart:`${slot.top}%`,height:`${slot.height}%`,insetInlineStart:`${slot.lane/slot.lanes*100}%`,width:`${100/slot.lanes}%`}} onClick={()=>item.block ? selectTask(item.block.taskId) : selectEvent(item.id.slice(7))}><strong dir="auto">{item.title}</strong><time dir="ltr">{new Date(item.start).toLocaleTimeString(DATE_LANG[locale],{hour:'2-digit',minute:'2-digit'})} – {new Date(item.end).toLocaleTimeString(DATE_LANG[locale],{hour:'2-digit',minute:'2-digit'})}</time></button>})}
        </div><div className="planner-day__entries" data-date={date}>
          {shownEvents.filter(event => event.allDay && event.start<=date && event.end>date).map(event => <div className="planner-block planner-block--remote" key={event.id}><strong dir="auto">{event.summary}</strong><span>{t('plannerWorkspace.allDay')}</span></div>)}
          {tasks.filter(task=>task.dueAt === date).map(task=><button type="button" className="planner-due" key={task.id} onClick={()=>task.sourceNotePath && onOpenNote(task.sourceNotePath)} disabled={!task.sourceNotePath} aria-label={t('plannerWorkspace.dueTask', {title: task.title})}>{t('plannerWorkspace.dueLabel')} <bdi>{task.title}</bdi></button>)}
        </div>
      </section>)}
    </div>
    <form className="planner-schedule" onChange={() => setMessage(null)} onSubmit={event=>{event.preventDefault();schedule()}}>
      <label>{t('plannerWorkspace.searchTasks')}<input type="search" value={taskSearch} onChange={event=>setTaskSearch(event.target.value)} placeholder={t('plannerWorkspace.searchPlaceholder')} /></label>
       <label>{t('plannerWorkspace.vaultTask')}<select ref={taskSelect} value={taskId} onChange={e=>selectTask(e.target.value)} required><option value="">{t('plannerWorkspace.chooseTask')}</option>{taskChoices.map(task=><option key={task.id} value={task.id}>{task.title}</option>)}</select></label>
      {taskChoices.length < tasks.length && <p className="health-subtitle planner-full">
        {t('plannerWorkspace.taskCount', {shown: taskChoices.length, total: tasks.length})}
      </p>}
      <label>{t('plannerWorkspace.start')}<input type="datetime-local" value={start} onChange={e=>{setCustomTime(true);setStart(e.target.value)}} required/></label><label>{t('plannerWorkspace.end')}<input type="datetime-local" value={end} onChange={e=>{setCustomTime(true);setEnd(e.target.value)}} required/></label>
      {(connected || selectedBlock?.eventId || availableEvents.length > 0) && <label className="planner-full">{t('plannerWorkspace.googleEvent')}
        <select value={eventId} onChange={e => selectEvent(e.target.value)}>
          <option value="">{t('plannerWorkspace.createWhenSynced')}</option>
          {eventId && !availableEvents.some(event => event.id === eventId) &&
            <option value={eventId}>{t('plannerWorkspace.eventMissing')}</option>}
          {availableEvents.map(event => <option key={event.id} value={event.id}
            disabled={blocks.some(block => block.taskId !== taskId && block.eventId === event.id)}>{event.summary}</option>)}
        </select>
      </label>}
      {selectedBlock?.eventId && eventId !== selectedBlock.eventId && <p className="planner-full" role="note">{t('plannerWorkspace.unlinkNotice')}</p>}
      {start && !days.includes(start.slice(0, 10)) &&
        <button type="button" className="toolbar-button" onClick={() => changeDay(start.slice(0, 10))}>{t('plannerWorkspace.showWeek')}</button>}
      <div className="planner-full planner-actions">
      <button type="submit" className="primary-button" disabled={busy || !taskId}>{t('plannerWorkspace.saveBlock')}</button>
      {blocks.some(block=>block.taskId===taskId) && <button type="button" className="toolbar-button" disabled={busy} onClick={()=>{try{saveBlocks(blocks.filter(block=>block.taskId!==taskId));setEventId('');setCustomTime(true);setReview(null);setMessage(t('plannerWorkspace.localRemoved'))}catch(error){setMessage(String(error))}}}>{t('plannerWorkspace.removeBlock')}</button>}
      <button type="button" className="toolbar-button" disabled={!connected || busy} onClick={prepare}>{t('plannerWorkspace.reviewSync')}</button>
      </div>
    </form>
    {message && <p role="status" className={message.startsWith(t('plannerWorkspace.changeApplied')) ? 'planner-apply-receipt' : 'health-subtitle'}>{message}</p>}
    {review && <div className="planner-review" role="region" aria-label={t('plannerWorkspace.reviewRegion')} aria-busy={busy}>
      <p>{t('plannerWorkspace.reviewCount', {count: review.length})}</p>
      {review.map((row,index)=><div className="planner-review__row" role="group" aria-label={t('plannerWorkspace.reviewRowIndex', { index: index + 1, count: review.length })} key={index}>
        <p className="planner-review__row-index">{t("plannerWorkspace.reviewRowIndex", { index: index + 1, count: review.length })}</p>
        <strong dir="auto">{row.kind === 'task' ? row.task.title : row.block.title}</strong>
        <span>{plannerReviewDirectionLabel(row.direction, locale)}</span>
        <dl className="planner-review__summary" aria-label={t("plannerWorkspace.reviewedChanges")}>
          <div><dt>{t("plannerWorkspace.reviewVault")}</dt><dd dir="auto">{row.kind === 'task'
            ? `${row.task.title} · ${t(`tasks.statuses.${row.task.status}`)} · ${row.task.dueAt ?? t('plannerWorkspace.noDueDate')}`
            : `${tasks.find(task => task.id === row.block.taskId)?.title ?? row.block.title} · ${readablePeriod(row.block.start, row.block.end, locale)}`}</dd></div>
          <div><dt>{t("plannerWorkspace.reviewGoogle")}</dt><dd dir="auto">{row.kind === 'task'
            ? row.remote ? `${row.remote.title} · ${t(row.remote.status === 'completed' ? 'tasks.statuses.done' : 'tasks.statuses.open')} · ${row.remote.due?.slice(0, 10) ?? t('plannerWorkspace.noDueDate')}` : row.direction === 'missing task' ? '—' : t('plannerWorkspace.notLinked')
            : row.remote ? `${row.remote.summary} · ${readablePeriod(row.remote.start, row.remote.end, locale)}` : t('plannerWorkspace.notLinked')}</dd></div>
        </dl>
        {row.kind === 'event' && !calendarWritable ? <p className="planner-review__constraint" role="note">{t('plannerWorkspace.readOnlyCalendarExplanation')}</p> : null}
        <details className="planner-review__technical"><summary>{t('plannerWorkspace.technicalDetails')}</summary><pre>{JSON.stringify(row.kind === 'task'
          ? {vault:taskValue(row.task),google:row.remote?remoteValue(row.remote):null}
          : {vault:row.block,google:row.remote?eventValue(row.remote):null},null,2)}</pre></details>
        <div className="planner-review__actions">
          <button type="button" disabled={!connected || busy || row.direction === 'duplicate mapping' || row.direction === 'missing task' || (row.kind === 'event' && (!calendarWritable || row.direction === 'missing event'))} onClick={()=>void apply(row,'push')}>{t('plannerWorkspace.push')}</button>
          <button type="button" disabled={!connected || busy || !row.remote} onClick={()=>void apply(row,'pull')}>{t('plannerWorkspace.pull')}</button>
        </div>
      </div>)}
      <button type="button" onClick={()=>{cancelRef.current=true;if(!busy)setReview(null);setMessage(busy?t('plannerWorkspace.cancelAfterActive'):t('plannerWorkspace.cancelledReview'))}}>{t('plannerWorkspace.cancelReview')}</button>
    </div>}
  </section>
}
