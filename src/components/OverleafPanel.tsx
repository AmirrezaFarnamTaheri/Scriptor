import { type OverleafBaseline } from '../lib/overleaf'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { alignReviewedSource, sourceLineEndingStyle } from '../lib/reviewDiff'
import { SyncMonitor } from './SyncMonitor'
import { useSyncMonitor } from '../hooks/useSyncMonitor'
import { bylineKey, readByline, overleafRead, overleafPush, watchOverleafFile } from '../bridge/commands/overleaf'
import { readReviewedSource, sourceFileSave } from '../bridge/commands/source_files'
import { writeClipboardText } from '../lib/clipboardText'
import { SOURCE_FILE_LIMIT, type SourceDocument } from '../lib/sourceFile'
import { projectRevision, type OverleafSnapshot, overleafProjectId, overleafFilePath } from '../lib/overleaf'
import { autoSyncPreferenceKey, browserAutoSyncEnabled, writeAutoSyncEnabled, decideAutoSync } from '../lib/autoSyncPreference'
import { linkedOverleafScope, overleafBindingKey, readOverleafBinding, saveOverleafBinding, forgetOverleafBinding } from '../lib/overleafBinding'
import type { VaultSwitchDetail } from '../lib/vaultSwitchGuard'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { useEscapeToClose } from '../hooks/useEscapeToClose'
import '../styles/components/overleaf.css'
export interface OverleafPanelProps {
  baseline: OverleafBaseline
  document: SourceDocument
  onClose: () => void
  onDraft: (source: string) => void
  onApplied: (document: SourceDocument, keepWatching?: boolean) => void
  initialTarget?: { project: string; remotePath: string } | null
  onDraftTargetChange?: (project: string, remotePath: string) => void
}
const previewPrompt = 'Fetch a remote preview to compare it with the saved local source.'

export function OverleafPanel({ baseline, document, onClose, onDraft, onApplied, initialTarget, onDraftTargetChange }: OverleafPanelProps) {
  const bindingKey = useMemo(() => {
    try { return overleafBindingKey(document.vault_id, document.path) }
    catch { return null }
  }, [document.vault_id, document.path])
  const [linked] = useState(() => linkedOverleafScope(document.vault_id, document.path))
  const [project, setProject] = useState(initialTarget?.project ?? linked?.projectId ?? '')
  const [pasted, setPasted] = useState('')
  const [copyNotice, setCopyNotice] = useState('')
  const liveUrl = useMemo(() => {
    if (!project.trim()) return 'https://www.overleaf.com/project'
    try { return 'https://www.overleaf.com/project/' + overleafProjectId(project) }
    catch { return null }
  }, [project])
  const invalidPaste = pasted.includes('\0') || new TextEncoder().encode(pasted).length > SOURCE_FILE_LIMIT
  const [remotePath, setRemotePath] = useState(initialTarget?.remotePath ?? linked?.remotePath ?? document.path)
  const [snapshot, setSnapshot] = useState<OverleafSnapshot | null>(null); const [reviewed, setReviewed] = useState('')
  const [busy, setBusy] = useState(false); const [accepted, setAccepted] = useState(false)
  const [status, setStatus] = useState(previewPrompt)
  const [error, setError] = useState<string | null>(null)
  const [previousShare, setPreviousShare] = useState<string | null>(null)
  const dialog = useRef<HTMLDivElement>(null); const generation = useRef(0); const pending = useRef(false)
  const reviewEdited = useRef(false)
  // The remote head, remote hash and local text the user last saw. A background
  // check withdraws consent only when one of them changes; an unchanged poll must
  // not silently undo a consent the user just gave.
  const lastSeen = useRef<{ head: string | null; hash: string | null; local: string } | null>(null)
  const sawSame = (remote: OverleafSnapshot, local: string) => {
    const seen = lastSeen.current
    lastSeen.current = { head: remote.head, hash: remote.content_hash, local }
    return seen !== null && seen.head === remote.head && seen.hash === remote.content_hash && seen.local === local
  }
  const [autoChoice, setAutoChoice] = useState<{ key: string; enabled: boolean } | null>(null)
  const autoTarget = useMemo(() => {
    try {
      const projectId = overleafProjectId(project)
      overleafFilePath(remotePath)
      return { projectId, key: autoSyncPreferenceKey('overleaf', document.vault_id, projectId, remotePath, document.path) }
    } catch { return null }
  }, [project, remotePath, document.vault_id, document.path])
  const monitor = useSyncMonitor('Overleaf', autoTarget?.key ?? '')
  const { schedule: scheduleCheck, cancel: cancelCheck, record } = monitor
  const byline = useRef<HTMLInputElement>(null)
  const currentDocument = useRef(document)
  useLayoutEffect(() => { currentDocument.current = document }, [document])
  const applied = useRef(onApplied)
  useEffect(() => { applied.current = onApplied }, [onApplied])
  const autoEnabled = Boolean(autoTarget && (autoChoice?.key === autoTarget.key ? autoChoice.enabled : browserAutoSyncEnabled(autoTarget.key)))
  const activeSavedWatch = () => {
    const saved = linkedOverleafScope(document.vault_id, document.path)
    return saved && browserAutoSyncEnabled(saved.key) ? saved : null
  }
  const savedWatch = activeSavedWatch()
  const draftBlocked = autoEnabled || Boolean(savedWatch)
  const [refreshGeneration, setRefreshGeneration] = useState(0)
  const autoEnabledRef = useRef(autoEnabled)
  useEffect(() => { autoEnabledRef.current = autoEnabled }, [autoEnabled])
  useFocusTrap(dialog, { active: true }); useEscapeToClose(true, onClose)
  // Updating the hash after an approved auto-import must not cancel this watch.
  // The same-file CAS still detects unexpected local changes on each transfer.
  useEffect(() => { const epoch = generation; epoch.current++; return () => { epoch.current++ } }, [document.vault_id, document.path])
  useEffect(() => {
    const preventPendingSwitch = (event: Event) => {
      if (pending.current) (event as CustomEvent<VaultSwitchDetail>).detail?.waitUntil(Promise.resolve(false))
    }
    window.addEventListener('scriptor:vault-change-starting', preventPendingSwitch)
    return () => window.removeEventListener('scriptor:vault-change-starting', preventPendingSwitch)
  }, [])
  const run = async (action: () => Promise<void>, operation: 'preview' | 'local' | 'share' = 'preview') => {
    if (pending.current) return
    pending.current = true
    const current = generation.current
    setBusy(true)
    setError(null)
    setStatus(operation === 'share' ? 'Checking current share attempt…' : operation === 'local' ? 'Saving reviewed source locally…' : 'Fetching latest remote preview…')
    try { await action() }
    catch (failure) {
      if (current === generation.current) {
        const detail = failure instanceof Error ? failure.message : String(failure)
        const stale = operation === 'share' && /changed since review|stale|revision conflict/i.test(detail)
        setStatus(stale ? 'Latest share was not pushed. Fetch the remote revision again before sharing.' :
          operation === 'share' ? 'Latest share not confirmed; check the remote project before retrying.' : 'Latest operation did not complete.')
        // A rejected or uncertain share invalidates the previous review. Native
        // CAS remains authoritative, and the UI must not offer a blind retry.
        if (operation === 'share') { setAccepted(false); setSnapshot(null) }
        setError(stale ? `Latest share was not pushed: ${detail}` : detail)
      }
    } finally {
      pending.current = false
      if (current === generation.current) setBusy(false)
    }
  }
  const guard = () => readReviewedSource(currentDocument.current)
  const changeTarget = () => {
    generation.current++
    baseline.clear()
    lastSeen.current = null
    reviewEdited.current = false
    setSnapshot(null)
    setAccepted(false)
    setReviewed('')
    setError(null)
    setPreviousShare(null)
    setStatus(previewPrompt)
  }
  const fetchRemote = () => void run(async () => {
    const current = generation.current
    const local = await guard()
    if (current !== generation.current) return
    const result = await overleafRead(document.vault_id, project, remotePath)
    if (current !== generation.current) return
    record('Fetched ' + projectRevision(result))
    setSnapshot(result); sawSame(result, local.content)
    if (bindingKey && autoTarget) { try { saveOverleafBinding(localStorage, bindingKey, autoTarget.projectId, remotePath) } catch { /* Keep a working session even when preference storage is full. */ } }
    if (autoTarget && result.content === local.content) baseline.set(autoTarget.key, local.content)
    else baseline.clear()
    if (!reviewEdited.current) setReviewed(result.content ?? local.content)
    if (autoEnabled) setRefreshGeneration(value => value + 1)
    setAccepted(false)
    setStatus(reviewEdited.current ? 'Your draft is preserved. Compare it with the latest remote source before sharing.' :
      result.content === null ? 'Remote file does not exist. Sharing creates it; applying a remote copy is unavailable.' : 'Remote preview loaded. Compare both copies and explicitly review the merged source.')
  })
  useEffect(() => {
    if (!autoEnabled || !autoTarget) return
    const watch = watchOverleafFile(document.vault_id, project, remotePath)
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const epoch = generation.current
    const current = () => !stopped && autoEnabledRef.current && epoch === generation.current && browserAutoSyncEnabled(autoTarget.key)
    const schedule = () => { if (current()) scheduleCheck(() => { void tick() }) }
    const tick = async () => {
      if (!current()) return
      if (window.document.hidden || pending.current) { schedule(); return }
      pending.current = true
      try {
        const local = await guard()
        if (!current() || window.document.hidden) return
        const remote = await watch.read()
        if (!current() || window.document.hidden) return
        if (bindingKey) { try { saveOverleafBinding(localStorage, bindingKey, autoTarget.projectId, remotePath) } catch { /* Sync remains available even when optional link storage fails. */ } }
        const common = baseline.read(autoTarget.key)
        const direction = decideAutoSync(common, local.content, remote.content)
        const previousHead = lastSeen.current?.head
        const unchanged = sawSame(remote, local.content)
        record(previousHead && previousHead !== remote.head ? projectRevision(remote) : undefined)
        if (reviewEdited.current) {
          if (unchanged) return
          setSnapshot(remote); setAccepted(false)
          setStatus('Auto-sync detected the latest remote state while you were editing a review. Check both copies before applying.')
          return
        }
        if (direction === 'equal') {
          baseline.set(autoTarget.key, local.content)
          setSnapshot(remote)
          if (!unchanged) { setReviewed(local.content); setAccepted(false) }
          setStatus('Auto-sync active: the saved local and Overleaf copies match.')
        } else if (direction === 'pull' && remote.content !== null) {
          if (!current()) return
          const updated = await sourceFileSave(local, remote.content)
          if (!current()) return
          baseline.set(autoTarget.key, remote.content)
          setSnapshot(remote); setReviewed(remote.content); setAccepted(false); sawSame(remote, remote.content)
          setStatus('Auto-sync imported an unchanged-base update from Overleaf.')
          record('Imported changes from ' + projectRevision(remote))
          applied.current(updated, true)
        } else if (direction === 'push' && remote.content !== null) {
          if (!current()) return
          await readReviewedSource(local)
          if (!current() || window.document.hidden || reviewEdited.current) return
          const result = await overleafPush(document.vault_id, project, remotePath, local.content, remote, byline.current?.value)
          if (!current()) return
          baseline.set(autoTarget.key, local.content)
          setSnapshot(result); setReviewed(local.content); setAccepted(false); sawSame(result, local.content)
          record('Shared saved changes in ' + result.head.slice(0, 10))
          setStatus('Auto-sync shared saved local changes with Overleaf.')
        } else {
          if (unchanged) return
          setSnapshot(remote); setReviewed(remote.content ?? local.content); setAccepted(false)
          setStatus('Auto-sync found different local and remote content. Review before applying or sharing; neither copy was overwritten.')
        }
      } catch (caught) {
        if (current()) {
          const detail = caught instanceof Error ? caught.message : String(caught)
          setError(`Auto-sync paused: ${detail}`)
          watch.stop()
          stopped = true
        }
      } finally {
        pending.current = false
        if (current()) schedule()
      }
    }
    const resumed = () => {
      if (!window.document.hidden && current()) {
        if (timer) clearTimeout(timer)
        schedule()
      }
    }
    window.document.addEventListener('visibilitychange', resumed)
    timer = setTimeout(() => { void tick() }, 1_000)
    return () => {
      stopped = true
      watch.stop()
      cancelCheck()
      if (timer) clearTimeout(timer)
      window.document.removeEventListener('visibilitychange', resumed)
    }
  }, [baseline, refreshGeneration, autoEnabled, autoTarget, bindingKey, document.vault_id, document.path, project, remotePath, record, scheduleCheck, cancelCheck])
  const comparison = useMemo(() => snapshot ? alignReviewedSource(document.content, snapshot.content ?? '') : null, [document.content, snapshot])
  const localEndings = useMemo(() => sourceLineEndingStyle(document.content), [document.content])
  const remoteEndings = useMemo(() => snapshot?.content == null ? null : sourceLineEndingStyle(snapshot.content), [snapshot])
  return <div className="modal-backdrop"><section className="modal-card overleaf-panel" ref={dialog} role="dialog" aria-modal="true" aria-label="Overleaf source sync" data-help-topic="git">
    <header><h2>Overleaf source sync</h2><button type="button" aria-label="Close Overleaf sync" title="Close" onClick={onClose}><X aria-hidden="true" size={18} /></button></header>
    <div className="overleaf-panel-body" dir="auto">
    <h3 className="overleaf-step-heading">1. Choose the remote file</h3>
    <p>Saved local source: <bdi>{document.path}</bdi></p>
    <label>Overleaf project ID or official URL<input value={project} disabled={busy} autoComplete="off" onChange={event => { changeTarget(); setProject(event.target.value); onDraftTargetChange?.(event.target.value, remotePath) }}/></label>
    <details className="overleaf-free">
      <summary>Write together on Overleaf Free</summary>
      <p>Open the project and use Share to invite one collaborator. Edit together in Overleaf. Your local file stays separate.</p>
      {liveUrl ? <a href={liveUrl} target="_blank" rel="noopener noreferrer">{project.trim() ? 'Open live project' : 'Open Overleaf projects'}</a>
        : <p role="alert">Enter an official Overleaf project URL or project ID above.</p>}
      <p>For a new project, paste the saved source into an empty file. Check existing work before replacing anything.</p>
      <button type="button" disabled={busy} onClick={() => void writeClipboardText(document.content).then(
        () => setCopyNotice('Saved source copied.'), () => setCopyNotice('Copy failed. Check clipboard access.'),
      )}>Copy saved source</button>
      {copyNotice && <p role="status">{copyNotice}</p>}
      <label>Paste the complete Overleaf source<textarea value={pasted} disabled={busy} spellCheck={false}
        onChange={event => setPasted(event.target.value)} /></label>
      {invalidPaste && <p role="alert">Use plain text without null characters, up to 2 MiB.</p>}
      {draftBlocked && <p>Turn off auto-sync for the linked file before importing a draft. Changing the project here does not disconnect the saved link.</p>}
      {savedWatch && savedWatch.key !== autoTarget?.key && <button type="button" disabled={busy} onClick={() => {
        try {
          writeAutoSyncEnabled(localStorage, savedWatch.key, false)
          setAutoChoice(choice => choice?.key === savedWatch.key ? null : choice)
          setStatus('Auto-sync stopped for the saved link. Your pasted draft is unchanged.')
        } catch { setError('Could not turn off auto-sync. Check local storage.') }
      }}>Stop auto-sync for <bdi>{savedWatch.projectId}/{savedWatch.remotePath}</bdi></button>}
      <button type="button" disabled={busy || draftBlocked || invalidPaste || !pasted.trim()}
        onClick={() => {
          if (activeSavedWatch()) { setError('The linked file is syncing. Turn off auto-sync before importing.'); return }
          onDraft(pasted)
        }}>Review in local editor</button>
    </details>
    <p>To sync saved files with Git, preview changes first. Concurrent edits need your review.</p>
    <details className="overleaf-requirements">
      <summary>Connection requirements and limits</summary>
      <p>Needs an Overleaf plan with Git access and a Git token saved in your system credential manager under the username “git”.</p>
      <p>Only the selected UTF-8 .tex, .ltx or .bib file is exchanged. Figures, included files, and compiler settings remain in their projects. Existing remote edits are never force-pushed.</p>
    </details>
    <label>Remote project source path<input value={remotePath} disabled={busy} autoComplete="off" onChange={event => { changeTarget(); setRemotePath(event.target.value); onDraftTargetChange?.(project, event.target.value) }}/></label>
    {autoTarget && <label>Public Git byline (optional)
      <input ref={byline} key={autoTarget.key} disabled={busy} placeholder="Scriptor" maxLength={100}
        defaultValue={readByline(document.vault_id, autoTarget.projectId)} onChange={event => {
          setAccepted(false)
          try { localStorage.setItem(bylineKey(document.vault_id, autoTarget.projectId), event.target.value) }
          catch { setError('Could not save this byline. Check local storage before sharing.') }
        }} />
      <small>Shown on future commits to this project. Leave blank to use Scriptor.</small>
    </label>}
    {bindingKey && project && <button type="button" className="toolbar-button" disabled={busy} onClick={() => {
      autoEnabledRef.current = false
      setAutoChoice(autoTarget ? { key: autoTarget.key, enabled: false } : null)
      try {
        const saved = readOverleafBinding(localStorage, bindingKey)
        if (saved) localStorage.removeItem(bylineKey(document.vault_id, saved.projectId))
        if (saved) writeAutoSyncEnabled(localStorage, autoSyncPreferenceKey('overleaf', document.vault_id, saved.projectId, saved.remotePath, document.path), false)
        if (autoTarget) localStorage.removeItem(bylineKey(document.vault_id, autoTarget.projectId))
        if (autoTarget) writeAutoSyncEnabled(localStorage, autoTarget.key, false)
        forgetOverleafBinding(localStorage, bindingKey)
      } catch {
        setError('Could not clear the saved link. Check local storage and try again.')
        return
      }
      changeTarget(); setProject(''); setRemotePath(document.path); onDraftTargetChange?.('', document.path)
      setStatus('Saved Overleaf project link cleared. Select a project to connect again.')
    }}>Forget saved Overleaf link</button>}
    {autoTarget && <label className="overleaf-auto-sync-toggle"><input type="checkbox" checked={autoEnabled} onChange={event => {
      const enabled = event.target.checked
      if (!enabled) {
        autoEnabledRef.current = false
        setAutoChoice({ key: autoTarget.key, enabled: false })
      }
      try {
        writeAutoSyncEnabled(localStorage, autoTarget.key, enabled)
        autoEnabledRef.current = enabled
        setAutoChoice({ key: autoTarget.key, enabled })
        if (!enabled) setStatus('Overleaf auto-sync is off for this project file. Manual review and sharing remain available.')
      } catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)) }
    }} />Auto-sync with Overleaf</label>}
    {(autoEnabled || monitor.events.length > 0) && <SyncMonitor monitor={monitor} />}
    {autoTarget && <p className="health-subtitle">Checks saved changes while this file is open. Read access lasts up to 15 minutes. Sharing needs separate approval.</p>}
    {autoTarget && <p className="health-subtitle">Git pushes can move or remove comments and tracked changes. Use the Overleaf editor to preserve them.</p>}
    {error && <div className="overleaf-operation-error" role="alert">
      <strong dir="auto">{error}</strong>
    </div>}
    <button type="button" disabled={busy || !project.trim() || !remotePath.trim()} onClick={fetchRemote}>
      {error ? 'Fetch latest remote preview' : 'Fetch remote source preview'}
    </button>
    {!error && <p role="status" className="overleaf-current-status">{status}</p>}
    {error && previousShare && <details className="overleaf-previous-share">
      <summary>Previous successful share</summary>
      <p>Earlier reviewed source was shared at <time>{previousShare}</time>. This does not confirm the latest attempt.</p>
    </details>}
    {snapshot && <>
      <h3 className="overleaf-step-heading">2. Compare and review changes</h3>
      {snapshot.author && <small>Latest project commit by <bdi>{snapshot.author}</bdi>. This commit may include edits from several writers.</small>}
      <p className="overleaf-diff-legend">Aligned line review · {comparison?.summary.added ?? 0} added · {comparison?.summary.removed ?? 0} removed · {comparison?.summary.changed ?? 0} changed. Local content check <code>{document.content_hash.slice(0, 10)}</code> · Remote revision <code>{snapshot.head.slice(0, 10)}</code>. {comparison?.simplified ? 'Large comparison: simplified alignment; review both full copies before sharing.' : null}</p>
      {remoteEndings && localEndings !== 'none' && remoteEndings !== 'none' && localEndings !== remoteEndings ? <p className="overleaf-diff-legend" role="note">Line-ending formats differ: saved source uses {localEndings}, remote source uses {remoteEndings}. Line counts describe visible text; preserving the chosen source formatting requires checking the exact source.</p> : null}
      <div className="overleaf-comparison">
        <section aria-label="Saved local source"><h3>Saved local source</h3><pre>{comparison?.rows.map((row, index) => <span key={index} className={`overleaf-diff-line${row.kind === 'equal' ? '' : ' is-changed'}${row.local === null ? ' is-placeholder' : ''}`}>{row.local ?? '\u00a0'}</span>)}</pre></section>
        <section aria-label="Reviewed remote source"><h3>Remote source</h3><pre>{snapshot.content === null ? 'File absent from remote project.' : comparison?.rows.map((row, index) => <span key={index} className={`overleaf-diff-line${row.kind === 'equal' ? '' : ' is-changed'}${row.remote === null ? ' is-placeholder' : ''}`}>{row.remote ?? '\u00a0'}</span>)}</pre></section>
      </div>
      <label>Reviewed source to apply locally or share<textarea aria-label="Reviewed source to apply locally or share" value={reviewed} disabled={busy} spellCheck={false} onChange={event => { reviewEdited.current = true; setReviewed(event.target.value); setAccepted(false) }}/></label>
      <div className="overleaf-action-footer">
      <label className="overleaf-consent"><input type="checkbox" checked={accepted} disabled={busy} onChange={event => setAccepted(event.target.checked)}/><span>I compared both copies and reviewed this source for the selected action</span></label>
      <div className="overleaf-review-actions">
      <button type="button" disabled={busy || !accepted || snapshot.content === null} onClick={() => void run(async () => {
        const current = generation.current
        const local = await guard()
        if (current !== generation.current) return
        const updated = await sourceFileSave(local, reviewed)
        if (current !== generation.current) return
        record('Applied reviewed changes locally')
        if (autoTarget && snapshot.content === reviewed) baseline.set(autoTarget.key, reviewed)
        else baseline.clear()
        setStatus('Reviewed source saved locally. Remote source remains unchanged.'); onApplied(updated)
      }, 'local')} aria-label="Apply reviewed source locally"><span className="overleaf-action-full">Apply reviewed source locally</span><span className="overleaf-action-compact" aria-hidden="true">Save locally</span></button>
      <button type="button" disabled={busy || !accepted} onClick={() => void run(async () => {
        const current = generation.current
        await guard()
        if (current !== generation.current) return
        const result = await overleafPush(document.vault_id, project, remotePath, reviewed, snapshot, byline.current?.value)
        if (current !== generation.current) return
        if (autoTarget && result.content === document.content) baseline.set(autoTarget.key, document.content)
        else baseline.clear()
        record('You shared revision ' + result.head.slice(0, 10))
        reviewEdited.current = false
        setSnapshot(result); sawSame(result, document.content); setAccepted(false); setPreviousShare(new Date().toLocaleString()); setStatus('Reviewed source shared with Overleaf. Local source remains unchanged.')
      }, 'share')} aria-label="Share reviewed source with Overleaf"><span className="overleaf-action-full">Share reviewed source with Overleaf</span><span className="overleaf-action-compact" aria-hidden="true">Share with Overleaf</span></button>
      </div>
      </div>
    </>}
    {busy && <p>The submitted operation is pending. Closing discards its display result; an already submitted share or local save may still complete.</p>}
    </div>
  </section></div>
}
