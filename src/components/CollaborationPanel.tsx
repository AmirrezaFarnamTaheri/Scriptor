import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { collaborationAppend, collaborationConnect, collaborationDisconnect, collaborationList, collaborationRead, vaultReadNote, vaultSaveNote } from '../bridge/commands'
import { hasUnresolvedSharedConflict, hasPossibleMergeMarkers, mergeSharedRevision, sharedRevisionBase, parseCollaborationMapping, finishPendingSharedRevision, preparePendingSharedRevision, pendingSharedRevisionKey, type SharedRevision } from '../lib/collaboration'
import { SyncMonitor } from './SyncMonitor'
import { DocsContribution } from './DocsContribution'
import { UnifiedPanelShell } from './chrome/UnifiedPanelShell'
import { collaborationReadDocs, collaborationCreateDocs, collaborationGenerateRevisionId } from '../bridge/commands/collaboration'
import type { CollaborationTransport } from '../bridge/commands/collaboration'
import { translateGoogleDoc, docsPlainTextExport } from '../lib/collaborationDocs'
import { useCollaborationPolling } from '../hooks/useCollaborationPolling'
import { collaborationCreateFolder, collaborationGetAccount, collaborationListDocs, collaborationListFolders } from '../bridge/commands/collaboration'
import { acceptGoogleResourcePage, appendGoogleResources, GOOGLE_COLLABORATION_COPY, googleCollaborationMappingKey, parseGoogleCollaborationSetup, type GoogleResource } from '../lib/googleCollaborationSetup'
import { useI18n } from '../lib/i18n'
import { alignReviewedSource } from '../lib/reviewDiff'
import { AutoRevisionInbox } from '../lib/autoRevisionInbox'
import { autoSyncPreferenceKey, browserAutoSyncEnabled, writeAutoSyncEnabled, safeIncomingDecision } from '../lib/autoSyncPreference'
import { mutateVaultConfig } from '../lib/vaultConfigMutation'
import { DEFAULT_VAULT_CONFIG } from '../lib/settingsDefaults'
import { getGoogleOAuthClientId, hasPackagedGoogleOAuthClient } from '../lib/googleOAuthClient'
import type { VaultConfig } from '../types/vault'
import { CollaborationResources } from './CollaborationResources'

const LiveWriting = lazy(() => import('./LiveWriting'))

export interface CollaborationPanelProps {
  claim: import('./LiveWriting').ClaimNote
  path: string | null
  vaultId: string | null
  googleConfig?: VaultConfig['calendar_sync']
  onClose(): void
  onApplied(): void | Promise<void>
  runSourceNoteMutation(sourcePath: string, runMutation: () => Promise<void>): Promise<boolean>
}

/** Every remote transfer is authorized by the native broker; previews never write notes. */
export default function CollaborationPanel({ claim, path, vaultId, googleConfig, onClose, onApplied, runSourceNoteMutation }: CollaborationPanelProps) {
  const [live, setLive] = useState(false)
  const { locale, t } = useI18n()
  const copy = GOOGLE_COLLABORATION_COPY[locale]
  const [initial] = useState(() => {
    try { return { ...parseGoogleCollaborationSetup(googleConfig), error: '' } }
    catch (caught) { return { folderId: '', transport: 'drive_json' as const, error: caught instanceof Error ? caught.message : String(caught) } }
  })
  const [clientIdOverride, setClientIdOverride] = useState<string | null>(null)
  const clientId = getGoogleOAuthClientId(clientIdOverride ?? googleConfig?.google_client_id)
  const [folderId, setFolderId] = useState(initial.folderId)
  const [account, setAccount] = useState('')
  const [rows, setRows] = useState<Array<{ id: string; name: string }>>([])
  const [pageToken, setPageToken] = useState<string>()
  const [preview, setPreview] = useState<{ record: SharedRevision; markdown: string; hash: string; conflict: boolean; lineChanges: { added: number; removed: number; changed: number } } | null>(null)
  const [busy, setBusy] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [error, setError] = useState(initial.error)
  const [message, setMessage] = useState('')
  const [autoChoice, setAutoChoice] = useState<{ key: string; enabled: boolean } | null>(null)
  const [docsId, setDocsId] = useState('')
  const [docsConsent, setDocsConsent] = useState(false)
  const [docsPreview, setDocsPreview] = useState<{ markdown: string; hash: string; warnings: string[]; title: string; lineChanges: { added: number; removed: number; changed: number } } | null>(null)
  const [transport, setTransport] = useState<CollaborationTransport>(initial.transport)
  const [folders, setFolders] = useState<GoogleResource[] | null>(null)
  const [folderPage, setFolderPage] = useState<string>()
  const [documents, setDocuments] = useState<GoogleResource[] | null>(null)
  const [documentPage, setDocumentPage] = useState<string>()
  const [newFolderName, setNewFolderName] = useState('')
  const folderTokens = useRef(new Set<string>())
  const documentTokens = useRef(new Set<string>())
  const revisionTokens = useRef(new Set<string>())
  const [historyGap, setHistoryGap] = useState(false)
  const [failedRevision, setFailedRevision] = useState<string | null>(null)
  const autoInbox = useRef(new AutoRevisionInbox())
  const autoUploadPaused = useRef(false)
  const autoKey = (() => {
    try { return account && vaultId && folderId && path ? autoSyncPreferenceKey('google_drive', vaultId, account, folderId, path) + (transport === 'google_docs' ? ':google_docs' : '') : null }
    catch { return null }
  })()
  const autoEnabled = autoKey !== null && (autoChoice?.key === autoKey ? autoChoice.enabled : browserAutoSyncEnabled(autoKey))
  const autoEnabledRef = useRef(autoEnabled)
  useEffect(() => { autoEnabledRef.current = autoEnabled }, [autoEnabled])
  const polling = useCollaborationPolling(folderId, vaultId, path, transport, (result, isCurrent) => {
    const allowed = () => isCurrent() && autoEnabledRef.current && !!autoKey && browserAutoSyncEnabled(autoKey)
    // A background check must not replace the older pages a writer is reviewing.
    if (!occupied.current && revisionTokens.current.size <= 1) {
      revisionTokens.current.add('')
      setRows(appendGoogleResources([], result.files)); setPageToken(result.nextPageToken)
    }
    if (preview || docsPreview || !autoEnabled || !account || !vaultId || !path || !folderId) return
    const fresh = autoInbox.current.observeNewest(result.files.map(item => item.id), !!result.nextPageToken)
    setHistoryGap(autoInbox.current.missingHistory)
    if (occupied.current || !autoInbox.current.canPublish) return
    if (!fresh.length) {
      if (transport === 'drive_json' && !autoUploadPaused.current && autoInbox.current.canPublish && base.current?.path === path) {
        const current = epoch.current
        void vaultReadNote(path, vaultId).then(note => {
          if (current !== epoch.current || !allowed() || occupied.current || autoUploadPaused.current) return
          if (note.markdown !== base.current?.markdown && !hasPossibleMergeMarkers(note.markdown))
            void run(async generation => { await autoPublishSaved(generation, allowed) })
        }).catch(() => { /* Local changes will be inspected during the next bounded check. */ })
      }
      return
    }
    void run(async current => {
      for (const id of fresh) {
        if (current !== epoch.current || !allowed()) return
        try {
          const record = await collaborationRead(vaultId, folderId, id, transport)
          if (current !== epoch.current || !allowed()) return
          if (record.document !== path || record.peer_id === peer.current) { autoInbox.current.markHandled(id); continue }
          const local = await vaultReadNote(path, vaultId)
          if (current !== epoch.current || !allowed()) return
          if (local.metadata.vault_id !== vaultId) throw new Error('Vault changed; reopen collaboration.')
          const trustedBase = base.current?.path === path ? base.current.markdown : null
          const decision = safeIncomingDecision(trustedBase, record.base_markdown, local.markdown, record.markdown)
          if (decision === 'equal') { remember(local.markdown); autoInbox.current.markHandled(id); continue }
          const merged = mergeSharedRevision(record.base_markdown, local.markdown, record.markdown)
          if (decision === 'pull' && !hasPossibleMergeMarkers(record.markdown)) {
            if (!allowed()) return
            let committed = false
            const saved = await runSourceNoteMutation(path, async () => {
              if (!allowed() || current !== epoch.current) return
              await vaultSaveNote(path, record.markdown, local.metadata.content_hash, false, vaultId)
              committed = true
            })
            if (current !== epoch.current || (!committed && !allowed())) return
            if (!saved || !committed) throw new Error('An unsaved editor draft prevented automatic import. Save it and review the incoming revision.')
            autoInbox.current.markHandled(id)
            polling.monitor.record(`Applied a saved revision from ${record.peer_id}`)
            setMessage(`Incoming shared revision automatically applied from ${record.peer_id}.${remember(record.markdown)}`)
            await onApplied()
          } else {
            autoInbox.current.markHandled(id)
            autoInbox.current.blockForReview()
            setPreview({ record, ...merged, hash: local.metadata.content_hash, lineChanges: alignReviewedSource(local.markdown, record.markdown).summary })
            polling.monitor.record(`${record.peer_id} shared changes that need review`)
            setMessage('Concurrent shared changes need a manual merge. Nothing was overwritten.')
            return
          }
        } catch (reason) {
          if (current !== epoch.current || !allowed()) return
          autoInbox.current.blockForReview()
          setFailedRevision(id)
          throw reason
        }
      }
    })
  }, autoEnabled, account)
  const epoch = useRef(0)
  const base = useRef<{ path: string; markdown: string } | null>(null)
  const peer = useRef<string>(crypto.randomUUID())
  const occupied = useRef(false)
  const operation = useRef(0)
  const accountReadGeneration = useRef(0)
  const accountOrigin = useRef<object>({})
  const setupVault = useRef(vaultId)
  // These resets invalidate provider previews when their owning vault changes.
  // They must finish before another operation can consume the previous context.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (setupVault.current === vaultId) return
    setupVault.current = vaultId
    epoch.current++; operation.current++; occupied.current = false; setBusy(false)
    setFolders(null); setFolderPage(undefined); folderTokens.current.clear()
    setNewFolderName(''); setClientIdOverride(null)
    try {
      const saved = parseGoogleCollaborationSetup(googleConfig)
      setFolderId(saved.folderId); setTransport(saved.transport); setError(''); setMessage('')
    } catch (caught) {
      setFolderId(''); setTransport('drive_json')
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }, [vaultId, googleConfig])
  /* eslint-enable react-hooks/set-state-in-effect */
  const stopPolling = polling.stop
  useEffect(() => {
    let mounted = true
    const loadAccount = () => {
      const generation = ++accountReadGeneration.current
      void collaborationGetAccount().then(email => { if (mounted && generation === accountReadGeneration.current) setAccount(email ?? '') }).catch(caught => {
        if (mounted && generation === accountReadGeneration.current) setError(caught instanceof Error ? caught.message : String(caught))
      })
    }
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<{ service?: string; origin?: unknown }>).detail
      if (detail?.service !== 'drive' || detail.origin === accountOrigin.current) return
      epoch.current++
      operation.current++; occupied.current = false
      stopPolling()
      setAccount(''); setRows([]); setPreview(null); setDocsPreview(null); setBusy(false)
      setFolders(null); setFolderPage(undefined); setDocuments(null); setDocumentPage(undefined)
      setPageToken(undefined); setDocsId(''); setDocsConsent(false)
      folderTokens.current.clear(); documentTokens.current.clear(); revisionTokens.current.clear()
      autoInbox.current.reset(); setHistoryGap(false); setFailedRevision(null); autoUploadPaused.current = false
      base.current = null; peer.current = crypto.randomUUID()
      setMessage(copy.accountChanged)
      loadAccount()
    }
    loadAccount()
    window.addEventListener('scriptor:google-account-changed', changed)
    return () => { mounted = false; window.removeEventListener('scriptor:google-account-changed', changed) }
  }, [stopPolling, copy.accountChanged])
  // Discard note/folder-owned state as one synchronous context transition.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    epoch.current++
    operation.current++; occupied.current = false; setBusy(false)
    setRows([]); setPageToken(undefined); setPreview(null); setDocsPreview(null)
    autoInbox.current.reset(); setHistoryGap(false); setFailedRevision(null); autoUploadPaused.current = false
    setDocuments(null); setDocumentPage(undefined); setDocsId(''); setDocsConsent(false)
    documentTokens.current.clear(); revisionTokens.current.clear()
    base.current = null
    peer.current = crypto.randomUUID()
  }, [path, vaultId, folderId, transport])
  /* eslint-enable react-hooks/set-state-in-effect */
  useEffect(() => {
    let live = true
    base.current = null
    peer.current = crypto.randomUUID()
    if (!vaultId || !folderId || !path || !account) return
    const current = epoch.current
    void Promise.resolve().then(() => {
      if (!live || current !== epoch.current) return
      const saved = localStorage.getItem(googleCollaborationMappingKey(account, vaultId, folderId, path, transport))
      if (saved) {
        const mapping = parseCollaborationMapping(saved, vaultId, folderId, path)
        base.current = { path, markdown: mapping.markdown }; peer.current = mapping.peerId
      }
    }).catch(() => {
      if (live && current === epoch.current) setError('The saved collaboration ancestor could not be loaded. Incoming differences will require explicit review; no shared content will be discarded.')
    })
    return () => { live = false }
  }, [path, vaultId, folderId, account, transport])
  useEffect(() => () => { epoch.current++ }, [])
  function remember(markdown: string): string {
    if (!path || !vaultId) return ''
    base.current = { path, markdown }
    try {
      const raw = JSON.stringify({ schema: 'scriptor.collaboration.mapping.v1', vaultId, folderId, path, peerId: peer.current, markdown })
      parseCollaborationMapping(raw, vaultId, folderId, path)
      localStorage.setItem(googleCollaborationMappingKey(account, vaultId, folderId, path, transport), raw)
      return ''
    } catch { return ' The action completed, but its ancestor could not be cached on this device. Review incoming differences explicitly after reopening.' }
  }
  async function run(action: (current: number) => Promise<void>) {
    if (occupied.current) return
    occupied.current = true
    const serial = ++operation.current
    const current = epoch.current
    setBusy(true); setError(''); setMessage('')
    try { await action(current) }
    catch (reason) { if (epoch.current === current) setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { if (serial === operation.current) { occupied.current = false; if (epoch.current === current) setBusy(false) } }
  }
  /** An immutable new revision is safe to append only after an owned base exists.
   * An uncertain prior attempt keeps its original ID; no remote document is overwritten. */
  async function publishSaved(current: number, allowed?: () => boolean) {
    if (!account || !vaultId || !folderId || !path || transport !== 'drive_json' || preview) return
    const automatic = !!allowed
    const valid = () => current === epoch.current && (!allowed || allowed())
    if (!valid() || (automatic && (autoUploadPaused.current || base.current?.path !== path))) return
    const note = await vaultReadNote(path, vaultId)
    if (!valid()) return
    if (note.metadata.vault_id !== vaultId) throw new Error('Vault changed; reopen collaboration.')
    if (hasPossibleMergeMarkers(note.markdown)) {
      if (!automatic) throw new Error(t('collaborationUi.conflict'))
      return
    }
    if (automatic && note.markdown === base.current?.markdown) return
    const key = pendingSharedRevisionKey(account, vaultId, folderId, path, transport)
    const id = localStorage.getItem(key) === null
      ? await collaborationGenerateRevisionId(vaultId, folderId) : crypto.randomUUID()
    if (!valid()) return
    const record = preparePendingSharedRevision(localStorage, key, {
      schema: 'scriptor.collaboration.v1', id, document: path, peer_id: peer.current,
      base_markdown: sharedRevisionBase(base.current, path), markdown: note.markdown, created_at: new Date().toISOString(),
    })
    peer.current = record.peer_id
    await collaborationAppend(vaultId, folderId, record, transport)
    const cleared = finishPendingSharedRevision(localStorage, key, record)
    if (current !== epoch.current) return
    if (!cleared) {
      autoUploadPaused.current = true
      setMessage(t('collaborationUi.newerPending'))
      return
    }
    autoUploadPaused.current = false
    const warning = remember(record.markdown)
    polling.monitor.record('You shared a saved revision')
    setMessage(t(automatic ? 'collaborationUi.autoShared' : 'collaborationUi.shared') + warning)
  }

  async function autoPublishSaved(current: number, allowed: () => boolean) {
    try {
      await publishSaved(current, allowed)
    } catch (caught) {
      autoUploadPaused.current = true
      throw new Error(`Automatic sharing paused. Review this attempt before retrying: ${caught instanceof Error ? caught.message : String(caught)}`, { cause: caught })
    }
  }

  async function list(current: number, next?: string) {
    if (!next) revisionTokens.current.clear()
    const result = await collaborationList(vaultId!, folderId, next, transport)
    if (epoch.current !== current) return
    try { acceptGoogleResourcePage(next, result.nextPageToken, revisionTokens.current) }
    catch (caught) { setPageToken(undefined); throw new Error(caught instanceof Error && caught.message.includes('ten pages') ? copy.pageLimit : copy.repeatedPage, { cause: caught }) }
    setRows(previous => appendGoogleResources(next ? previous : [], result.files))
    setPageToken(result.nextPageToken)
  }
  function reviewRevision(id: string) {
    if (!vaultId || !path || !account || !folderId) return
    void run(async current => {
      const record = await collaborationRead(vaultId, folderId, id, transport)
      if (current !== epoch.current) return
      if (record.document !== path) {
        if (failedRevision !== id) throw new Error(`This revision maps to ${record.document}. Select that local note to review it.`)
        autoInbox.current.markHandled(id)
        autoInbox.current.releaseReview()
        setFailedRevision(null)
        setMessage('This revision belongs to another note. Automatic checks can continue.')
        return
      }
      const local = await vaultReadNote(path, vaultId)
      if (current !== epoch.current) return
      if (local.metadata.vault_id !== vaultId) throw new Error('Vault changed; reopen collaboration.')
      const merged = mergeSharedRevision(record.base_markdown, local.markdown, record.markdown)
      autoInbox.current.markHandled(id)
      autoInbox.current.blockForReview()
      if (failedRevision === id) setFailedRevision(null)
      setPreview({ record, ...merged, hash: local.metadata.content_hash, lineChanges: alignReviewedSource(local.markdown, record.markdown).summary })
    })
  }
  function selectFolder(id: string) {
    if (id === folderId) return
    epoch.current++; operation.current++; occupied.current = false; setBusy(false)
    polling.stop()
    setFolderId(id); setPreview(null); setRows([]); setPageToken(undefined)
    autoInbox.current.reset(); setHistoryGap(false); setFailedRevision(null)
    setDocsConsent(false); setDocsPreview(null); setDocsId('')
    setDocuments(null); setDocumentPage(undefined); documentTokens.current.clear()
  }
  async function browseResources(current: number, kind: 'folders' | 'docs', next: boolean) {
    const token = next ? kind === 'folders' ? folderPage : documentPage : undefined
    const seen = kind === 'folders' ? folderTokens.current : documentTokens.current
    if (!next) seen.clear()
    const result = kind === 'folders' ? await collaborationListFolders(vaultId!, token) : await collaborationListDocs(vaultId!, folderId, token)
    if (epoch.current !== current) return
    try { acceptGoogleResourcePage(token, result.nextPageToken, seen) }
    catch (caught) {
      if (kind === 'folders') setFolderPage(undefined); else setDocumentPage(undefined)
      throw new Error(caught instanceof Error && caught.message.includes('ten pages') ? copy.pageLimit : copy.repeatedPage, { cause: caught })
    }
    if (kind === 'folders') { setFolders(previous => appendGoogleResources(next ? previous ?? [] : [], result.files)); setFolderPage(result.nextPageToken) }
    else { setDocuments(previous => appendGoogleResources(next ? previous ?? [] : [], result.files)); setDocumentPage(result.nextPageToken) }
  }
  async function persistSetup() {
    if (!vaultId) throw new Error(copy.openVault)
    parseGoogleCollaborationSetup({ google_drive_folder_id: folderId, google_drive_transport: transport })
    await mutateVaultConfig(current => ({ ...current, calendar_sync: { ...DEFAULT_VAULT_CONFIG.calendar_sync!, ...current.calendar_sync, google_client_id: hasPackagedGoogleOAuthClient() ? (current.calendar_sync?.google_client_id ?? null) : (clientId.trim() || current.calendar_sync?.google_client_id || null), google_drive_folder_id: folderId || null, google_drive_transport: transport } }), vaultId)
  }
  return <UnifiedPanelShell title="Drive collaboration" ariaLabel="Drive collaboration" helpTopic="integrations" closeOnEscape={!live} onClose={onClose} wide>
    <div className="collaboration-panel">
      <button type="button" disabled={!path || busy || autoEnabled || live || !!preview || !!docsPreview} onClick={() => setLive(true)}>Write together live</button>
      {autoEnabled && <small>Turn off Drive auto-sync before joining a live writing room.</small>}
      {live && <Suspense fallback={<p role="status">Opening live writing…</p>}><LiveWriting claim={claim} dismiss={() => setLive(false)} /></Suspense>}
      <p className="collaboration-next-step">{t(!account ? 'collaborationUi.signInHint' : !folderId ? 'collaborationUi.folderHint' : !path ? 'collaborationUi.noteHint' : preview ? 'collaborationUi.reviewHeading' : 'collaborationUi.syncHint')}</p>
      <details className="collaboration-guidance">
        <summary>How sharing works and where data is stored</summary>
        <p>{t('collaborationUi.drivePermission')}</p>
        <p>The last shared ancestor and this note’s peer identity are cached on this device, scoped to the confirmed Google account, vault and Drive folder. This cache includes note text; it is separate from your Markdown files and credentials.</p>
        <p>Revisions preserve local, base and remote text so overlapping changes can be resolved before applying them.</p>
      </details>
      <label>{t('collaborationUi.format')}<select aria-label={t('collaborationUi.format')} value={transport} disabled={busy || polling.starting} onChange={event => { polling.stop(); autoInbox.current.reset(); setHistoryGap(false); setFailedRevision(null); setTransport(event.target.value as CollaborationTransport); setRows([]); setPageToken(undefined); setPreview(null) }}><option value="drive_json">{t('collaborationUi.driveFiles')}</option><option value="google_docs">{t('collaborationUi.legacyDocs')}</option></select></label>
      {!hasPackagedGoogleOAuthClient() && import.meta.env.DEV && <details className="google-developer-setup">
        <summary>{t('integrations.google.developerSetup')}</summary>
        <label>Google OAuth desktop client ID<input value={clientIdOverride ?? googleConfig?.google_client_id ?? ''} onChange={event => setClientIdOverride(event.target.value)} disabled={busy} autoComplete="off" /></label>
      </details>}
      {message && <p role="status">{message}</p>}
      {error && <p className="collaboration-error" role="alert">{error}</p>}
      {!clientId && <p className="publish-error" role="alert">{t('integrations.google.notConfigured')}</p>}
      <div className="collaboration-actions">
        <button type="button" disabled={!clientId.trim() || busy || polling.starting} aria-busy={signingIn} onClick={() => {
          if (!clientId.trim()) {
            setError(t('integrations.google.notConfigured'))
            return
          }
          // Retire any pending callback from the previous OAuth identity.
          epoch.current++
          polling.stop()
          void run(async current => {
          setSigningIn(true)
          const value = await collaborationConnect(clientId.trim()).finally(() => setSigningIn(false))
          accountReadGeneration.current++
          window.dispatchEvent(new CustomEvent('scriptor:google-account-changed', { detail: { service: 'drive', origin: current === epoch.current ? accountOrigin.current : {} } }))
          if (current !== epoch.current) return
          setAccount(value)
          setRows([]); setPageToken(undefined); setPreview(null); setDocsPreview(null)
          setFolders(null); setFolderPage(undefined); setDocuments(null); setDocumentPage(undefined); setDocsId('')
          setDocsConsent(false)
          folderTokens.current.clear(); documentTokens.current.clear(); revisionTokens.current.clear()
          autoInbox.current.reset(); setHistoryGap(false); setFailedRevision(null); autoUploadPaused.current = false
          base.current = null; peer.current = crypto.randomUUID()
          await persistSetup()
          if (current === epoch.current) { setMessage(copy.saved); await onApplied() }
          })
        }}>{account ? copy.switchDrive : copy.connectDrive}</button>
        {account ? <button disabled={busy || polling.starting} onClick={() => {
          epoch.current++
          polling.stop()
          void run(async current => {
          await collaborationDisconnect()
          accountReadGeneration.current++
          window.dispatchEvent(new CustomEvent('scriptor:google-account-changed', { detail: { service: 'drive', origin: current === epoch.current ? accountOrigin.current : {} } }))
          if (current !== epoch.current) return
          setAccount(''); setRows([]); setPreview(null); setDocsPreview(null); setFolders(null); setDocuments(null)
          setFolderPage(undefined); setDocumentPage(undefined); setPageToken(undefined); setDocsId('')
          setDocsConsent(false); folderTokens.current.clear(); documentTokens.current.clear(); revisionTokens.current.clear()
          base.current = null; peer.current = crypto.randomUUID()
          autoInbox.current.reset(); setHistoryGap(false); setFailedRevision(null); autoUploadPaused.current = false
          setMessage(copy.removed)
          })
        }}>{t('collaborationUi.disconnect')}</button> : null}
      </div>
      {signingIn && <p role="status">{t('collaborationUi.browserSignIn')}</p>}
      {account && <p role="status">{t('collaborationUi.connected', { account })}</p>}
      {/* Keep setup and all review actions available, but stop presenting dozens
          of disabled controls before OAuth. Re-keying on account change opens
          the workflow automatically after a successful connection. */}
      <details className="collaboration-workflow-details" key={account ? 'connected' : 'disconnected'} open={Boolean(account)}>
        <summary>{account ? copy.setupReady : copy.setupNext}</summary>
        <CollaborationResources kind="folders" resources={folders} selectedId={folderId} busy={busy || !vaultId} canAccess={Boolean(account)} hasMore={Boolean(folderPage)} onSelect={selectFolder}
        onBrowse={next => void run(current => browseResources(current, 'folders', next))} newFolderName={newFolderName} onNameChange={setNewFolderName}
        onCreate={() => void run(async current => {
          const folder = await collaborationCreateFolder(vaultId!, newFolderName.trim())
          if (current !== epoch.current) return
          setFolders(previous => appendGoogleResources(previous ?? [], [folder])); setNewFolderName(''); setBusy(false)
          selectFolder(folder.id); setMessage(copy.folderCreated)
        })}
        onSave={() => void run(async current => { await persistSetup(); if (current === epoch.current) { setMessage(copy.bindingSaved); await onApplied() } })} />
      <p className="collaboration-local-note"><span dir="auto">{t('collaborationUi.localNote')}:</span> <bdi dir="auto">{path ?? 'Select a note'}</bdi></p>
      {transport === 'google_docs' && <p role="note">{t('collaborationAtomic.legacyDocsReadOnly')}</p>}
      <div className="collaboration-actions">
        <button disabled={busy || !!preview || !!docsPreview || !folderId || !path || !vaultId || !account || transport === 'google_docs'}
          onClick={() => void run(current => publishSaved(current))}>{t('collaborationUi.share')}</button>
        <button disabled={busy || !folderId || !vaultId || !account} onClick={() => void run(current => list(current))}>{t('collaborationUi.refresh')}</button>
        {pageToken && <button disabled={busy || rows.length >= 1000} onClick={() => void run(current => list(current, pageToken))}>Load next page</button>}
      </div>
      <ul>{rows.map(row => <li key={row.id}><button disabled={busy || !!preview || !!docsPreview || !path} onClick={() => reviewRevision(row.id)}><bdi>{row.name}</bdi></button></li>)}</ul>
      {rows.length >= 1000 && pageToken && <p>Listing reached 1,000 revisions. Use a smaller shared folder.</p>}
      <section className="collaboration-auto-checks" aria-label={t('collaborationUi.autoTitle')}>
        <h3>{t('collaborationUi.autoTitle')}</h3>
        <p>{copy.autoSyncHelp}</p>
        <label><input type="checkbox" checked={autoEnabled} disabled={!autoKey} onChange={event => {
          if (!autoKey) return
          const enabled = event.target.checked
          if (!enabled) {
            autoEnabledRef.current = false
            setAutoChoice({ key: autoKey, enabled: false })
            polling.stop()
          }
          try {
            writeAutoSyncEnabled(localStorage, autoKey, enabled)
            autoEnabledRef.current = enabled
            if (enabled) {
              autoUploadPaused.current = false
              if (autoInbox.current.missingHistory) { autoInbox.current.reset(); setHistoryGap(false); setFailedRevision(null) }
            }
            setAutoChoice({ key: autoKey, enabled })
          } catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)) }
        }} />{copy.autoSyncLabel}</label>
        {failedRevision && <div className="collaboration-error">
          <p>Automatic transfers paused. Review the pending revision before continuing.</p>
          <button type="button" disabled={busy || !!preview || !!docsPreview} onClick={() => reviewRevision(failedRevision)}>Retry incoming revision</button>
        </div>}
        {historyGap && <p role="alert">Automatic transfers paused because the last known revision is missing from this page. Review the history, then turn auto-sync off and on to start from the latest revision.</p>}
        {autoEnabled && <SyncMonitor monitor={polling.monitor} />}
        {polling.status && <p role="status">{polling.status}</p>}{polling.error && <p role="alert">{polling.error}</p>}
        <details className="collaboration-guidance"><summary>{t('collaborationUi.autoLimits')}</summary><p>{t('collaborationUi.autoLimitsText')}</p></details>
      </section>
      {preview && <>
        <h3>{t('collaborationUi.reviewHeading')}</h3>
        <p className="collaboration-revision-provenance" role="note">Incoming revision by peer <bdi>{preview.record.peer_id}</bdi> · <time dateTime={preview.record.created_at}>{new Date(preview.record.created_at).toLocaleString(locale === 'de' ? 'de-DE' : locale === 'fa' ? 'fa-IR-u-ca-gregory' : 'en-US')}</time>. Changes are applied only after your review; this is not simultaneous co-editing.</p>
        <p className="collaboration-revision-diff-summary" role="note">Your saved note compared with this revision: {preview.lineChanges.added} added, {preview.lineChanges.removed} removed, {preview.lineChanges.changed} changed. You can review and edit the proposed merge before saving.</p>
        <p>{t(preview.conflict || hasPossibleMergeMarkers(preview.markdown) ? 'collaborationUi.conflict' : 'collaborationUi.ready')}</p>
        {hasPossibleMergeMarkers(preview.markdown) && <div className="collaboration-conflict-warning" role="alert">
          <strong>Unresolved revision markers need review</strong>
          <p>Resolve all Local, Shared base and Shared revision sections before saving. Your vault note stays unchanged until you confirm the reviewed merge.</p>
        </div>}
        <details className="collaboration-guidance"><summary>{t('collaborationUi.versionDetails')}</summary>
          <p>{t('collaborationUi.versionShared', { date: preview.record.created_at })} · <bdi>{preview.record.peer_id}</bdi></p>
        </details>
        <label>{t('collaborationUi.reviewLabel')}<textarea rows={16} value={preview.markdown} disabled={busy} onChange={event => setPreview({ ...preview, markdown: event.target.value })} /></label>
        <div className="collaboration-actions">
        <button type="button" disabled={busy} onClick={() => {
          if (!failedRevision) autoInbox.current.releaseReview()
          setPreview(null)
          setError('')
          setMessage(t('collaborationUi.keptLocal'))
        }}>{t('collaborationUi.keepLocal')}</button>
        <button disabled={busy || !vaultId || hasUnresolvedSharedConflict(preview.markdown) || hasPossibleMergeMarkers(preview.markdown)} onClick={() => void run(async current => {
          if (preview.record.document !== path) throw new Error('Selected note changed; review again.')
          const applied = await runSourceNoteMutation(path!, async () => {
            await vaultSaveNote(path!, preview.markdown, preview.hash, false, vaultId!)
          })
          if (!applied) throw new Error('The editor could not save its draft. Save it and review the incoming revision again.')
          if (current === epoch.current) {
            polling.monitor.record(`Merged changes from ${preview.record.peer_id}`)
            const warning = remember(preview.markdown)
            if (!failedRevision) autoInbox.current.releaseReview()
            setPreview(null); setMessage(`Reviewed merge saved.${warning}`); await onApplied()
          }
        })}>{t('collaborationUi.saveReviewed')}</button>
        </div>
      </>}
      <details><summary>{t('collaborationUi.docsTitle')}</summary>
        {folderId && <CollaborationResources kind="docs" resources={documents} selectedId={docsId} busy={busy || !!docsPreview || !vaultId} canAccess={Boolean(account)} hasMore={Boolean(documentPage)} onSelect={id => { setDocsId(id); setDocsPreview(null); setDocsConsent(false) }} onBrowse={next => void run(current => browseResources(current, 'docs', next))} />}
        <p>Select a document to import its text or add a paragraph. You can also export the saved note as a new plain-text copy. Formatting, comments and suggestions stay in Docs.</p>
        <label>Google document ID<input value={docsId} disabled={busy || !!docsPreview} onChange={event => { setDocsId(event.target.value.trim()); setDocsPreview(null); setDocsConsent(false) }} autoComplete="off" /></label>
        {account && vaultId && folderId && docsId && <DocsContribution
          key={JSON.stringify([account, vaultId, folderId, docsId])} vaultId={vaultId} folderId={folderId}
          fileId={docsId} account={account} busy={busy || !!preview || !!docsPreview} run={run} current={generation => generation === epoch.current} />}
        <button disabled={busy || !!preview || !!docsPreview || !folderId || !docsId || !path || !vaultId || !account} onClick={() => void run(async current => {
          // A Docs text copy has no verified common ancestor with Drive revision files.
          const translated = translateGoogleDoc(await collaborationReadDocs(vaultId!, folderId, docsId))
          if (current !== epoch.current) return
          const local = await vaultReadNote(path!, vaultId)
          if (local.metadata.vault_id !== vaultId) throw new Error('Vault changed; reopen collaboration.')
          if (current !== epoch.current) return
          const merged = mergeSharedRevision('', local.markdown, translated.markdown)
          setDocsConsent(false); setDocsPreview({ ...translated, markdown: merged.markdown, hash: local.metadata.content_hash, lineChanges: alignReviewedSource(local.markdown, translated.markdown).summary })
        })}>{t('collaborationUi.docsPreview')}</button>
        {docsPreview && <><h3><bdi>{docsPreview.title}</bdi></h3><p className="collaboration-import-summary" role="note">Google Docs text comparison: {docsPreview.lineChanges.added} added, {docsPreview.lineChanges.removed} removed, {docsPreview.lineChanges.changed} changed. This compares text only; formatting and comments do not transfer.</p><ul>{docsPreview.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
          {hasPossibleMergeMarkers(docsPreview.markdown) && <div className="collaboration-conflict-warning" role="alert">
            <strong>Possible unresolved merge markers</strong>
            <p>This text still contains conflict separators. Compare local, shared-base and remote sections, remove the markers, and review the resolved text before saving.</p>
          </div>}
          <label>{t('collaborationUi.docsReview')}<textarea rows={12} value={docsPreview.markdown} disabled={busy} onChange={event => { setDocsConsent(false); setDocsPreview({ ...docsPreview, markdown: event.target.value }) }} /></label>
          <button type="button" disabled={busy} onClick={() => { setDocsPreview(null); setDocsConsent(false); setError('') }}>Discard import preview</button>
        </>}
        <label><input type="checkbox" checked={docsConsent} disabled={busy} onChange={event => setDocsConsent(event.target.checked)} />{t('collaborationUi.docsConsent')}</label>
        {docsPreview && <button disabled={busy || !docsConsent || !path || !vaultId || hasUnresolvedSharedConflict(docsPreview.markdown) || hasPossibleMergeMarkers(docsPreview.markdown)} onClick={() => void run(async current => {
          const applied = await runSourceNoteMutation(path!, () => vaultSaveNote(path!, docsPreview.markdown, docsPreview.hash, false, vaultId!).then(() => undefined))
          if (!applied) throw new Error('Save the editor draft and preview this translation again.')
          if (current === epoch.current) { setMessage('Reviewed Google Docs translation saved.'); setDocsPreview(null); setDocsConsent(false); await onApplied() }
        })}>{t('collaborationUi.docsSave')}</button>}
        <button disabled={busy || !docsConsent || !folderId || !path || !vaultId || !account} onClick={() => void run(async current => {
          if (current !== epoch.current) return
          const local = await vaultReadNote(path!, vaultId)
          if (local.metadata.vault_id !== vaultId) throw new Error('Vault changed; reopen collaboration.')
          if (current !== epoch.current) return
          const result = await collaborationCreateDocs(vaultId!, folderId, `${path} — text copy`, docsPlainTextExport(local.markdown))
          if (current === epoch.current) { setDocsConsent(false); setMessage(`Created new Google document “${result.name}”. Existing documents and local note were unchanged.`) }
        })}>{t('collaborationUi.docsCreate')}</button>
      </details>
      </details>
      {busy && !signingIn && <p role="status">Working…</p>}
    </div>
  </UnifiedPanelShell>
}
