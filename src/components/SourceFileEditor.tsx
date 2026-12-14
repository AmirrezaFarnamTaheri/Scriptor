import { createOverleafBaseline } from '../lib/overleaf'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { sourceFileCreate, sourceFileRead, sourceFileSave } from '../bridge/commands/source_files'
import { SOURCE_FILE_LIMIT, sourceLanguage, type SourceDocument } from '../lib/sourceFile'
import { useLatexCompiler, type LatexCompilerConfig } from '../hooks/useLatexCompiler'
import { OverleafPanel } from './OverleafPanel'
import { OverleafBackgroundSync } from './OverleafBackgroundSync'
import { overleafBindingKey, readOverleafBinding } from '../lib/overleafBinding'
import { autoSyncPreferenceKey, browserAutoSyncEnabled, writeAutoSyncEnabled } from '../lib/autoSyncPreference'
import { useWorkspaceLeafCloseGuard, useWorkspaceLeafReveal } from '../context/WorkspaceLeafLifecycle'
import { useWorkspaceEmbeddedPanel } from '../context/WorkspacePanelContext'
import type { VaultSwitchDetail } from '../lib/vaultSwitchGuard'
import '../styles/components/source-file-editor.css'

const SourceMonacoEditor = lazy(() => import('./SourceMonacoEditor'))

interface Props {
  expectedVaultId: string
  path: string | null
  onClose: () => void
  onSaved?: (path: string) => void | Promise<void>
  latexConfig?: LatexCompilerConfig
  onCompileTex?: (path: string) => void | Promise<void>
}
type Pending = { path?: string | null; close?: boolean; reload?: boolean; resolve?: (value: boolean) => void }
export function SourceFileEditor({ expectedVaultId, path, onClose, onSaved, latexConfig, onCompileTex }: Props) {
  const workspaceEmbedded = useWorkspaceEmbeddedPanel()
  const [document, setDocument] = useState<SourceDocument | null>(null)
  const [draft, setDraft] = useState('')
  const [richEditor, setRichEditor] = useState(true)
  const [filePath, setFilePath] = useState(path ?? 'main.tex')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState<Pending | null>(null)
  const [compileConfirmed, setCompileConfirmed] = useState(false)
  // Keep the last confirmed common copy when switching between review and background checks.
  const [overleafBase] = useState(createOverleafBaseline)
  const [overleafOpen, setOverleafOpen] = useState(false)
  const [overleafPreferenceVersion, setOverleafPreferenceVersion] = useState(0)
  // An unconfirmed target is ephemeral UI state, not an authorized sync binding.
  const [overleafDraftTarget, setOverleafDraftTarget] = useState<{
    vaultId: string; path: string; project: string; remotePath: string
  } | null>(null)
  const linkedOverleaf = useMemo(() => {
    // The binding lives in localStorage, which React cannot observe. Closing the
    // Overleaf dialog or changing its preference are the two moments it can change.
    void overleafOpen; void overleafPreferenceVersion
    if (!document) return null
    try {
      const binding = readOverleafBinding(localStorage, overleafBindingKey(document.vault_id, document.path))
      if (!binding) return null
      const key = autoSyncPreferenceKey('overleaf', document.vault_id, binding.projectId, binding.remotePath, document.path)
      return { key, enabled: browserAutoSyncEnabled(key) }
    } catch { return null }
  }, [document, overleafOpen, overleafPreferenceVersion])
  const generation = useRef(0)
  const decisionRef = useRef<HTMLDivElement>(null)
  const dirty = document ? draft !== document.content : draft !== ''
  const compiler = useLatexCompiler({ config: latexConfig })
  const compiling = compiler.activeJob !== null
  const navigationBusy = busy || compiling || overleafOpen
  const current = useRef({ dirty, busy: navigationBusy, pending, overleafOpen })
  const ownerApprovedClose = useRef(false)
  const reveal = useWorkspaceLeafReveal()
  useLayoutEffect(() => { current.current = { dirty, busy: navigationBusy, pending, overleafOpen } }, [dirty, navigationBusy, pending, overleafOpen])
  const replacePending = useCallback((next: Pending) => {
    current.current.pending?.resolve?.(false)
    current.current.pending = next
    setPending(next)
  }, [])
  const guardClose = useCallback(async (): Promise<boolean> => {
    if (ownerApprovedClose.current) { ownerApprovedClose.current = false; return true }
    if (current.current.busy || current.current.pending) {
      reveal()
      return false
    }
    if (!current.current.dirty) return true
    reveal()
    return new Promise<boolean>(resolve => replacePending({ resolve }))
  }, [replacePending, reveal])
  useWorkspaceLeafCloseGuard(guardClose)
  useEffect(() => {
    if (pending && !navigationBusy) decisionRef.current?.querySelector<HTMLButtonElement>('button:last-child')?.focus()
  }, [pending, navigationBusy])
  const load = useCallback(async (nextPath: string | null) => {
    const epoch = ++generation.current
    setError(null); setStatus(''); setCompileConfirmed(false)
    setOverleafOpen(false)
    if (!nextPath) { setDocument(null); setDraft(''); setFilePath('main.tex'); return }
    setBusy(true)
    try {
      const next = await sourceFileRead(expectedVaultId, nextPath)
      if (epoch !== generation.current) return
      setDocument(next); setDraft(next.content); setFilePath(next.path)
    } catch (caught) { if (epoch === generation.current) setError(String(caught)) }
    finally { if (epoch === generation.current) setBusy(false) }
  }, [expectedVaultId])
  const requestedPath = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (requestedPath.current === path) return
    requestedPath.current = path
    if (current.current.dirty || current.current.busy) replacePending({ path })
    else void load(path)
  }, [path, load, replacePending])
  useEffect(() => () => { generation.current += 1; current.current.pending?.resolve?.(false) }, [])
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (current.current.dirty || current.current.busy) { event.preventDefault(); event.returnValue = '' }
    }
    const changeVault = (event: Event) => {
      if (!current.current.dirty && !current.current.busy) return
      const detail = (event as CustomEvent<VaultSwitchDetail>).detail
      if (!detail?.waitUntil) return
      detail.waitUntil(guardClose)
    }
    window.addEventListener('beforeunload', unload)
    window.addEventListener('scriptor:vault-change-starting', changeVault)
    return () => { window.removeEventListener('beforeunload', unload); window.removeEventListener('scriptor:vault-change-starting', changeVault) }
  }, [guardClose])
  const save = async (): Promise<boolean> => {
    if (busy || compiling || !sourceLanguage(filePath)) return false
    const epoch = generation.current
    setBusy(true); setError(null); setCompileConfirmed(false)
    try {
      const next = document ? await sourceFileSave(document, draft) : await sourceFileCreate(expectedVaultId, filePath, draft)
      if (epoch !== generation.current) return false
      setDocument(next); setDraft(next.content); setFilePath(next.path); setStatus(document ? 'Saved. The previous version has a recovery copy.' : 'File created.')
      try { await onSaved?.(next.path) } catch { setStatus('File saved. The file list could not refresh; reopen it to refresh.') }
      return true
    } catch (caught) { if (epoch === generation.current) setError(String(caught)); return false }
    finally { if (epoch === generation.current) setBusy(false) }
  }
  const finishPending = async (decision: 'save' | 'discard' | 'cancel') => {
    const next = current.current.pending
    if (!next || current.current.busy) return
    if (decision === 'save' && !(await save())) {
      if (next.resolve && current.current.pending === next) {
        current.current.pending = null
        setPending(null)
        next.resolve(false)
      }
      return
    }
    if (current.current.pending !== next) return
    current.current.pending = null
    setPending(null)
    if (decision === 'cancel') { next.resolve?.(false); return }
    next.resolve?.(true)
    if (next.close) { ownerApprovedClose.current = true; onClose() }
    else if ('path' in next) void load(next.path ?? null)
    else if (next.reload && document) void load(document.path)
  }
  const requestClose = () => {
    if (dirty || busy || compiling) replacePending({ close: true })
    else onClose()
  }
  const compile = async () => {
    if (!document || dirty || busy || compiling || !compileConfirmed) return
    setCompileConfirmed(false); setError(null)
    try {
      if (onCompileTex) await onCompileTex(document.path)
      else await compiler.compile({ inputPath: document.path })
    } catch (caught) { setError(String(caught)) }
  }
  const lineEnding = document?.content.includes('\r\n') ? '\r\n' : '\n'
  const lastJob = compiler.jobs[0]
  return <section className="source-file-editor" aria-label="Source file editor" data-help-topic="editor">
    <header data-workspace-header-only={workspaceEmbedded ? 'true' : undefined}><div><h2>Source files</h2><p>Edit LaTeX, code, and text files in your vault.</p></div>{!workspaceEmbedded && <button type="button" disabled={Boolean(pending) || overleafOpen} onClick={requestClose}>Close editor</button>}</header>
    <div className="source-file-toolbar" inert={Boolean(pending) || overleafOpen}>
      <label>File path<input value={filePath} disabled={Boolean(document) || busy || compiling} onChange={event => { setFilePath(event.target.value); setCompileConfirmed(false) }} placeholder="research/main.tex" /></label>
      <div className="source-file-toolbar-actions">
      <button type="button" disabled={busy || compiling || !sourceLanguage(filePath)} onClick={() => { if (dirty) replacePending({ path: filePath }); else void load(filePath) }}>Open file</button>
      <button type="button" disabled={busy || compiling} onClick={() => { if (dirty) replacePending({ path: null }); else void load(null) }}>New file</button>
      <button type="button" disabled={busy || compiling || !sourceLanguage(filePath) || Boolean(document && !dirty)} onClick={() => { void save() }}>{busy ? 'Working…' : document ? 'Save file' : 'Create file'}</button>
      </div>
    </div>
    <p className="source-file-status" role="status">
      <bdi dir="ltr">{document?.path ?? 'New file'}</bdi>
      <span className="source-file-status-detail"> · <bdi dir="auto">{sourceLanguage(filePath) ?? 'Choose a supported file extension'}</bdi></span>
      <span> · {dirty ? 'Unsaved changes' : document ? 'Saved' : 'Not created'}</span>
      <span className="source-file-status-detail"> · <bdi dir="ltr">{new TextEncoder().encode(draft).length.toLocaleString()} / {SOURCE_FILE_LIMIT.toLocaleString()}</bdi> bytes</span>
    </p>
    {error && <div className={`source-file-alert${/source changed on disk/i.test(error) ? ' source-file-alert--conflict' : ''}`} role="alert">
      <strong>{/source changed on disk/i.test(error) ? 'Disk conflict — local changes retained' : 'Source file error'}</strong>
      <p dir="auto">{error}</p>
      {/source changed on disk/i.test(error) && document && <button type="button" disabled={busy || compiling || Boolean(pending) || overleafOpen}
        onClick={() => { if (dirty) replacePending({ reload: true }); else void load(document.path) }}>Review reload from disk</button>}
    </div>}
    {status && <p role="status">{status}</p>}
    <div className="source-file-content">
      <div className="source-file-mode-toolbar">
        <span>File content</span>
        <div className="source-file-mode" role="group" aria-label="Source editing mode">
          <button type="button" aria-pressed={richEditor} disabled={Boolean(pending) || overleafOpen}
            onClick={() => setRichEditor(true)}>Code editor</button>
          <button type="button" aria-pressed={!richEditor} disabled={Boolean(pending) || overleafOpen}
            onClick={() => setRichEditor(false)}>Plain text</button>
        </div>
      </div>
      {richEditor ? (
        <Suspense fallback={<p role="status">Loading local code editor…</p>}>
          <SourceMonacoEditor value={draft} language={sourceLanguage(filePath)}
            readOnly={busy || compiling || Boolean(pending) || overleafOpen}
            onSave={() => { void save() }}
            onChange={value => { setDraft(value.replace(/\r?\n/g, lineEnding)); setCompileConfirmed(false); setStatus('') }} />
        </Suspense>
      ) : (
        <textarea aria-label="Source file content" placeholder="Start typing source code…"
          value={draft} disabled={busy || compiling || Boolean(pending) || overleafOpen}
          spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off" dir="ltr"
          onChange={event => { setDraft(event.target.value.replace(/\r?\n/g, lineEnding)); setCompileConfirmed(false); setStatus('') }}
          onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void save() } }} />
      )}
    </div>
    {document?.language === 'latex' && <fieldset disabled={busy || compiling || dirty || Boolean(pending) || overleafOpen}><legend>Compile saved LaTeX</legend><p>Tectonic runs on the saved file. It may download missing TeX packages.</p><label><input type="checkbox" checked={compileConfirmed} onChange={event => setCompileConfirmed(event.target.checked)} /><span>I reviewed the saved source and want to compile it.</span></label><button type="button" disabled={!compileConfirmed} onClick={() => { void compile() }}>Compile PDF</button></fieldset>}
    {compiling && <button type="button" onClick={compiler.cancelJob}>Cancel compilation</button>}
    {lastJob && <div aria-live="polite"><p>Compilation: {lastJob.status}{lastJob.outputPath ? ` · ${lastJob.outputPath}` : ''}</p>{lastJob.stderr && <pre>{lastJob.stderr}</pre>}</div>}
    {document && /\.(tex|ltx|bib)$/i.test(document.path) && <button type="button" disabled={dirty || busy || compiling || Boolean(pending) || overleafOpen} onClick={() => setOverleafOpen(true)}>Open Overleaf sync</button>}
    {document && !overleafOpen && linkedOverleaf && <label className="source-file-auto-sync"><input type="checkbox"
      aria-label="Auto-sync linked Overleaf file" checked={linkedOverleaf.enabled} onChange={event => {
        try {
          writeAutoSyncEnabled(localStorage, linkedOverleaf.key, event.target.checked)
          setOverleafPreferenceVersion(value => value + 1)
          setStatus(event.target.checked ? 'Overleaf auto-sync enabled for this linked file.' : 'Overleaf auto-sync off for this linked file. Your unsaved draft is unchanged.')
        } catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)) }
      }} />Auto-sync linked Overleaf file</label>}

    {document && !overleafOpen && /\.(tex|ltx|bib)$/i.test(document.path) && <OverleafBackgroundSync
      key={`${document.vault_id}:${document.path}`}
      baseline={overleafBase}
      enabled={linkedOverleaf?.enabled ?? false}
      document={document}
      canTransfer={() => !current.current.dirty && !current.current.busy && !current.current.pending}
      onApplied={next => {
        if (next.vault_id !== expectedVaultId || next.path !== document.path || current.current.dirty) {
          setError('Overleaf changed the saved source while an unsaved draft was open. Keep the draft and review a reload before editing further.')
          return
        }
        setDocument(next); setDraft(next.content); setCompileConfirmed(false)
        setStatus('Auto-sync imported an Overleaf co-author update.')
        void Promise.resolve().then(() => onSaved?.(next.path)).catch(() => setStatus('Auto-sync saved the source. Reopen the file list to refresh.'))
      }}
      onStatus={setStatus}
    />}

    {overleafOpen && document && <OverleafPanel baseline={overleafBase} document={document} onClose={() => setOverleafOpen(false)}
      onDraft={source => {
        setDraft(source.replace(/\r?\n/g, lineEnding))
        setCompileConfirmed(false)
        setOverleafOpen(false)
        setStatus('Overleaf draft is unsaved. Review before saving.')
      }}
      initialTarget={overleafDraftTarget?.vaultId === document.vault_id && overleafDraftTarget.path === document.path
        ? { project: overleafDraftTarget.project, remotePath: overleafDraftTarget.remotePath } : null}
      onDraftTargetChange={(project, remotePath) => setOverleafDraftTarget({
        vaultId: document.vault_id, path: document.path, project, remotePath,
      })}
      onApplied={(next, keepWatching = false) => {
      if (next.vault_id !== expectedVaultId || next.path !== document.path) { setError('Synced source belongs to another file. Reload before continuing.'); return }
      setDocument(next); setDraft(next.content); setCompileConfirmed(false)
      if (!keepWatching) setOverleafOpen(false)
      setStatus(keepWatching ? 'Auto-sync imported an Overleaf co-author update.' : 'Synced source saved.')
      void Promise.resolve().then(() => onSaved?.(next.path)).catch(() => setStatus('Synced source saved. Reopen the file list to refresh.'))
    }} />}
    {pending && <div ref={decisionRef} className="source-file-decision" role="alertdialog" aria-modal="true" aria-label="Unsaved source changes" onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); void finishPending('cancel') }
      if (event.key === 'Tab') {
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
        const first = buttons[0], last = buttons.at(-1)
        if (event.shiftKey && event.target === first) { event.preventDefault(); last?.focus() }
        else if (!event.shiftKey && event.target === last) { event.preventDefault(); first?.focus() }
      }
    }}><p>{navigationBusy ? 'Finish the current operation or close the sync panel before leaving.' : 'Keep your changes before leaving this file?'}</p><button type="button" disabled={navigationBusy} onClick={() => { void finishPending('save') }}>Save and continue</button><button type="button" disabled={navigationBusy} onClick={() => { void finishPending('discard') }}>Discard and continue</button><button type="button" disabled={navigationBusy} onClick={() => { void finishPending('cancel') }}>Keep editing</button></div>}
    {document && <button type="button" disabled={busy || compiling || Boolean(pending) || overleafOpen} onClick={() => { if (dirty) replacePending({ reload: true }); else void load(document.path) }}>Reload saved file</button>}
  </section>
}
