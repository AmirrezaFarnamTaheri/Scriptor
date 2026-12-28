import type { ExportProfile } from '@scriptor/core/contracts/export'
import { findExportProfile } from '@scriptor/export'
import type { EditorTransformAction, MarkdownEditorHandle, TypographyAction } from '@scriptor/editor'
import { generateLinkReferenceDefinitions } from '@scriptor/editor/pure'
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react'

import {
  exportStartNote,
  indexerApplyFilesystemChanges,
  indexerRecordRecentAccess,
  indexerUpdateNote,
  vaultReadNote,
  vaultRecordRecentNote,
  vaultSaveAsset,
  vaultSaveNote,
} from '../bridge/commands'
import { isDesktopWindowRuntime, isNativeBridgeAvailable } from '../bridge/platform'
import { importVaultFiles } from '../lib/importVaultFiles'
import { isContentHashMismatchError } from '../lib/vaultErrors'
import { coordinateNoteMutation } from '../lib/workspace/coordinateNoteMutation'
import { evaluateFrozenDraftExit } from '../lib/frozenDraftExit'
import type {
  ExternalChangeConflict,
  NoteDocument,
  VaultConfig,
} from '../types/vault'
import type { ActivityEntry } from './useActivityLog'
import { extractOutline, extractWikilinks, type OutlineHeading } from './vault/helpers'

interface OpenTab {
  path: string
  title: string
  contentHash: string
  pinned?: boolean
}

export type WorkspaceCloseState = 'idle' | 'saving' | 'delayed' | 'failed'

interface LiveNoteSaveOwnership {
  vaultId: string
  path: string
  baselineHash: string
  markdown: string
  phase: 'claiming' | 'native-started'
}

export interface LiveNoteSaveLease {
  readonly vaultId: string
  readonly path: string
  readonly baselineHash: string
  readonly markdown: string
  markNativeStarted(): void
  receiveCanonicalText(markdown: string): void
  abortBeforeNativeStart(): Promise<void>
  releaseAfterNativeStop(stopNative: () => Promise<void>): Promise<void>
}

interface SaveRequest {
  path: string
  markdown: string
  contentHash: string
  navigationGeneration?: number
  draftRevision: number
  overwrite: boolean
  vaultId: string
  persistenceGeneration: number
}

export interface WorkspaceEditorRefs {
  activePathRef: MutableRefObject<string | null>
  activeNoteRef: MutableRefObject<NoteDocument | null>
  draftMarkdownRef: MutableRefObject<string>
  isSavingRef: MutableRefObject<boolean>
  checkExternalChangesRef: MutableRefObject<() => Promise<void>>
}

interface UseWorkspaceEditorOptions {
  openedVaultId: RefObject<string | null>
  editorRefs: WorkspaceEditorRefs
  setError: React.Dispatch<React.SetStateAction<string | null>>
  logActivity: (kind: ActivityEntry['kind'], message: string, detail?: string) => void
  loadBacklinks: (path: string, owner?: string) => Promise<void>
  setBacklinks: React.Dispatch<React.SetStateAction<import('../types/vault').BacklinkHit[]>>
  refreshVaultCore: () => Promise<void>
  searchQuery: string
  runSearch: (query: string) => Promise<void>
  vaultConfig: VaultConfig
  exportProfilesRef: RefObject<ExportProfile[]>
}

/** Manages note tabs, navigation, drafts, conflict handling, and serialized saves. */
export function useWorkspaceEditor({
  openedVaultId,
  editorRefs,
  setError,
  logActivity,
  loadBacklinks,
  setBacklinks,
  refreshVaultCore,
  searchQuery,
  runSearch,
  vaultConfig,
  exportProfilesRef,
}: UseWorkspaceEditorOptions) {
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([])
  const [closedTabs, setClosedTabs] = useState<OpenTab[]>([])
  const [activePath, setActivePath] = useState<string | null>(null)
  const [activeNote, setActiveNote] = useState<NoteDocument | null>(null)
  const [draftMarkdown, setDraftMarkdown] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [liveNoteSaveLocked, setLiveNoteSaveLocked] = useState(false)
  const [closeState, setCloseState] = useState<WorkspaceCloseState>('idle')
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null)
  const [externalChangeConflict, setExternalChangeConflict] = useState<ExternalChangeConflict | null>(null)
  const [noteNav, setNoteNav] = useState<{ paths: string[]; index: number }>({ paths: [], index: -1 })
  const noteNavRef = useRef<{ paths: string[]; index: number }>({ paths: [], index: -1 })
  const [scrollToEditorLine, setScrollToEditorLine] = useState<number | null>(null)
  // Commands belong to the current selection. Never retain one for a later mount.
  const editorTargetRef = useRef<(() => MarkdownEditorHandle | null) | null>(null)

  /** Separate, fail-closed source writer. Never clear while a live projection is unresolved. */
  const liveNoteOwnerRef = useRef<LiveNoteSaveOwnership | null>(null)
  const saveTimer = useRef<number | null>(null)
  const saveOverwriteRef = useRef(false)
  const navigationGenerationRef = useRef(0)
  const draftRevisionRef = useRef(0)
  const savedHashesRef = useRef(new Map<string, string>())
  const saveTailRef = useRef<Promise<void>>(Promise.resolve())
  const saveFailureCountRef = useRef(0)
  const persistenceGenerationRef = useRef(0)
  const persistenceSuspendedRef = useRef(false)
  const pendingSaveCountRef = useRef(0)
  const pendingRefreshRef = useRef<(() => Promise<void>) | null>(null)
  const refreshingRef = useRef(false)
  const pendingSaveRequestRef = useRef<SaveRequest | null>(null)
  const performSaveRef = useRef<(request: SaveRequest) => Promise<boolean>>(() => Promise.resolve(false))
  const createSaveRequestRef = useRef<(markdown: string, customPath?: string, customVaultId?: string) => SaveRequest | null>(() => null)
  const docVaultsRef = useRef<Map<string, string>>(new Map())
  const draftRevisionsByDocRef = useRef<Map<string, number>>(new Map())
  const saveTimersByDocRef = useRef<Map<string, number>>(new Map())
  const pendingRequestsByDocRef = useRef<Map<string, SaveRequest>>(new Map())
  const inFlightSavesByDocRef = useRef<Map<string, Promise<boolean>>>(new Map())
  const flushPendingDocumentSaveRef = useRef<(path: string, vaultId?: string) => Promise<boolean>>(() => Promise.resolve(false))
  const { activePathRef, activeNoteRef, draftMarkdownRef, isSavingRef, checkExternalChangesRef } = editorRefs

  const discardPendingDocumentSave = useCallback((path: string, vaultId?: string) => {
    const targetVaultId = vaultId ?? docVaultsRef.current.get(path) ?? activeNoteRef.current?.metadata.vault_id
    if (!targetVaultId) return
    const docKey = `${targetVaultId}:${path}`
    const timer = saveTimersByDocRef.current.get(docKey)
    if (timer) window.clearTimeout(timer)
    saveTimersByDocRef.current.delete(docKey)
    pendingRequestsByDocRef.current.delete(docKey)
    if (activePathRef.current === path) {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
      saveTimer.current = null
      pendingSaveRequestRef.current = null
    }
  }, [activeNoteRef, activePathRef])

  const isEditorPersistenceSuspended = useCallback(() => persistenceSuspendedRef.current, [])
  const requestFrozenDraftExit = useCallback(async (): Promise<boolean> => {
    const revisionAtPrompt = draftRevisionRef.current
    const hasUnsavedChanges = Boolean(
      activeNoteRef.current && draftMarkdownRef.current !== activeNoteRef.current.markdown,
    ) || pendingSaveCountRef.current > 0 || pendingRequestsByDocRef.current.size > 0 ||
      inFlightSavesByDocRef.current.size > 0
    const allowed = await evaluateFrozenDraftExit({
      hasUnsavedChanges,
      revisionAtPrompt,
      currentRevision: () => draftRevisionRef.current,
      confirmDiscard: async () => {
        const message = 'A backup restore could not be confirmed. Scriptor has paused saving to protect your files. Any edits made after this pause have not been saved. Copy the draft outside this vault before proceeding. Discard these unsaved edits and close Scriptor?'
        if (isDesktopWindowRuntime()) {
          const { ask } = await import('@tauri-apps/plugin-dialog')
          return ask(message, { title: 'Unconfirmed restore', kind: 'warning', okLabel: 'Discard and close', cancelLabel: 'Keep editing' })
        }
        return window.confirm(message)
      },
    })
    if (!allowed) setError('Close cancelled. The paused draft remains in this window; copy it outside this vault before restarting.')
    return allowed
  }, [activeNoteRef, draftMarkdownRef, setError])

  const resetNoteNavigation = useCallback(async (): Promise<boolean> => {
    if (liveNoteOwnerRef.current) {
      setError('Stop collaborative editing and verify the projected file before switching vaults.')
      return false
    }
    if (persistenceSuspendedRef.current) {
      // Never destroy the quarantined vault's paused editor on navigation.
      setError('Vault switching is blocked while a restore outcome is unknown. Copy unsaved draft text outside Scriptor, then close and restart the application before opening a vault.')
      return false
    }
    const failuresBefore = saveFailureCountRef.current
    let saved = true
    if (activePathRef.current) {
      saved = await flushPendingDocumentSaveRef.current(activePathRef.current)
    }
    for (const [docKey, timer] of Array.from(saveTimersByDocRef.current.entries())) {
      window.clearTimeout(timer)
      saveTimersByDocRef.current.delete(docKey)
      const pending = pendingRequestsByDocRef.current.get(docKey)
      if (pending) {
        pendingRequestsByDocRef.current.delete(docKey)
        saved = (await performSaveRef.current(pending)) && saved
      }
    }
    await saveTailRef.current
    if (!saved || saveFailureCountRef.current !== failuresBefore) {
      setError('Could not save all pending note changes. Navigation was cancelled and the current draft was retained.')
      return false
    }
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current)
      saveTimer.current = null
      pendingSaveRequestRef.current = null
    }
    navigationGenerationRef.current += 1
    const nextNav = { paths: [], index: -1 }
    noteNavRef.current = nextNav
    setNoteNav(nextNav)
    return true
  }, [activePathRef, setError])

  const hasPendingSave = useCallback(
    (path: string, vaultId?: string): boolean => {
      const targetVaultId = vaultId ?? docVaultsRef.current.get(path) ?? activeNoteRef.current?.metadata.vault_id
      if (!targetVaultId) return false
      const docKey = `${targetVaultId}:${path}`
      if (saveTimersByDocRef.current.has(docKey)) return true
      if (pendingRequestsByDocRef.current.has(docKey)) return true
      if (inFlightSavesByDocRef.current.has(docKey)) return true
      if (
        activePathRef.current === path &&
        activeNoteRef.current &&
        draftMarkdownRef.current !== activeNoteRef.current.markdown
      ) return true
      if (activePathRef.current === path && (saveTimer.current !== null || pendingSaveRequestRef.current !== null)) return true
      return false
    },
    [activeNoteRef, activePathRef, draftMarkdownRef],
  )

  /**
   * Atomically transfer an already-clean note away from the ordinary autosave
   * coordinator. Ownership is reserved *before* the asynchronous disk read;
   * competing navigation, mutations, saves, and native close then fail closed.
   * No hidden draft flush or overwrite is allowed during this handoff.
   */
  const claimLiveNoteSaveOwnership = useCallback(async (): Promise<LiveNoteSaveLease> => {
    if (liveNoteOwnerRef.current || persistenceSuspendedRef.current) {
      throw new Error('Another writer or suspended restore already owns note persistence')
    }
    const note = activeNoteRef.current
    const path = activePathRef.current
    if (!note || !path || note.metadata.path !== path || !note.metadata.vault_id) {
      throw new Error('Select a saved Markdown note before enabling live collaboration')
    }
    const vaultId = note.metadata.vault_id
    if (isSavingRef.current || hasPendingSave(path, vaultId) || saveOverwriteRef.current || externalChangeConflict) {
      throw new Error('Save and resolve all pending drafts and external conflicts before collaboration')
    }
    const owner: LiveNoteSaveOwnership = {
      vaultId,
      path,
      baselineHash: note.metadata.content_hash,
      markdown: note.markdown,
      phase: 'claiming',
    }
    const generation = navigationGenerationRef.current
    const revision = draftRevisionRef.current
    liveNoteOwnerRef.current = owner
    setLiveNoteSaveLocked(true)

    const ensureOwner = () => {
      if (liveNoteOwnerRef.current !== owner ||
        activePathRef.current !== path ||
        activeNoteRef.current?.metadata.vault_id !== vaultId) {
        throw new Error('Live collaboration note ownership was revoked or switched')
      }
    }
    const verifyDisk = async (expectedMarkdown: string) => {
      ensureOwner()
      const disk = await vaultReadNote(path, vaultId)
      ensureOwner()
      if (disk.metadata.vault_id !== vaultId ||
        disk.metadata.path !== path ||
        disk.markdown !== expectedMarkdown) {
        throw new Error('Live collaboration projection does not match the exact disk note; draft retained')
      }
      return disk
    }
    const finish = (disk: NoteDocument) => {
      ensureOwner()
      // No old autosave request is allowed to reassert a stale hash after this
      // transition; the journal projector was the file's sole writing owner.
      savedHashesRef.current.set(path, disk.metadata.content_hash)
      docVaultsRef.current.set(path, vaultId)
      activeNoteRef.current = disk
      draftMarkdownRef.current = disk.markdown
      setActiveNote(disk)
      setDraftMarkdown(disk.markdown)
      setOpenTabs(tabs => tabs.map(tab => tab.path === path
        ? { ...tab, title: disk.metadata.title, contentHash: disk.metadata.content_hash }
        : tab))
      setExternalChangeConflict(null)
      liveNoteOwnerRef.current = null
      setLiveNoteSaveLocked(false)
    }

    try {
      const disk = await verifyDisk(owner.markdown)
      if (disk.metadata.content_hash !== owner.baselineHash ||
        navigationGenerationRef.current !== generation ||
        draftRevisionRef.current !== revision ||
        activeNoteRef.current?.metadata.content_hash !== owner.baselineHash ||
        draftMarkdownRef.current !== owner.markdown) {
        throw new Error('Live collaboration source revision changed during save ownership handoff')
      }
    } catch (error) {
      if (liveNoteOwnerRef.current === owner) {
        liveNoteOwnerRef.current = null
        setLiveNoteSaveLocked(false)
      }
      throw error
    }

    return {
      path,
      vaultId,
      baselineHash: owner.baselineHash,
      markdown: owner.markdown,
      markNativeStarted: () => {
        ensureOwner()
        if (owner.phase !== 'claiming') {
          throw new Error('Native collaboration session already started')
        }
        owner.phase = 'native-started'
      },
      receiveCanonicalText: (markdown: string) => {
        ensureOwner()
        if (owner.phase !== 'native-started' || typeof markdown !== 'string') {
          throw new Error('Cannot accept unconfirmed collaboration text')
        }
        if (markdown === draftMarkdownRef.current) return
        draftRevisionRef.current += 1
        draftRevisionsByDocRef.current.set(`${vaultId}:${path}`, draftRevisionRef.current)
        draftMarkdownRef.current = markdown
        setDraftMarkdown(markdown)
      },
      abortBeforeNativeStart: async () => {
        ensureOwner()
        if (owner.phase !== 'claiming') {
          throw new Error('Active native collaboration must stop and project before release')
        }
        const disk = await verifyDisk(owner.markdown)
        if (disk.metadata.content_hash !== owner.baselineHash) {
          throw new Error('Cannot abandon live handoff after disk revision changed')
        }
        finish(disk)
      },
      releaseAfterNativeStop: async (stopNative: () => Promise<void>) => {
        ensureOwner()
        if (owner.phase !== 'native-started' || typeof stopNative !== 'function') {
          throw new Error('Native collaboration must have started and be stopped explicitly')
        }
        await stopNative()
        // A native stop never implies that pending local or remote CRDT
        // updates have actually reached the Markdown file. Do not unlock
        // ordinary autosave until exact bytes are proven on disk.
        const disk = await verifyDisk(draftMarkdownRef.current)
        finish(disk)
      },
    }
  }, [activeNoteRef, activePathRef, draftMarkdownRef, externalChangeConflict, hasPendingSave, isSavingRef])

  const loadNote = useCallback(
    async (path: string, isCurrent: () => boolean = () => true) => {
      if (!isCurrent() || persistenceSuspendedRef.current || liveNoteOwnerRef.current) return false
      const navigationGeneration = ++navigationGenerationRef.current
      const draftRevision = draftRevisionRef.current
      const canApplyRead = () => isCurrent()
        && navigationGeneration === navigationGenerationRef.current
        && !persistenceSuspendedRef.current
        && !liveNoteOwnerRef.current
        && draftRevision === draftRevisionRef.current
      const currentPath = activePathRef.current
      const currentVaultId = activeNoteRef.current?.metadata.vault_id
      if (currentPath && currentVaultId && hasPendingSave(currentPath, currentVaultId)) {
        const saved = await flushPendingDocumentSaveRef.current(currentPath, currentVaultId)
        if (!saved) {
          setError(`Failed to save changes to ${currentPath}. The current draft was retained and navigation was cancelled.`)
          return false
        }
      }

      const targetVaultId = openedVaultId.current ?? docVaultsRef.current.get(path) ?? currentVaultId
      if (targetVaultId) {
        const targetDocKey = `${targetVaultId}:${path}`
        const inFlight = inFlightSavesByDocRef.current.get(targetDocKey)
        if (inFlight && !(await inFlight)) {
          setError(`Could not finish saving ${path}; navigation was cancelled.`)
          return false
        }
      }

      if (!canApplyRead()) return false
      setError(null)
      setExternalChangeConflict(null)
      saveOverwriteRef.current = false
      const document = await vaultReadNote(path, targetVaultId)
      if (!canApplyRead()) return false
      docVaultsRef.current.set(path, document.metadata.vault_id)
      setActivePath(path)
      setActiveNote(document)
      setDraftMarkdown(document.markdown)
      activePathRef.current = path
      activeNoteRef.current = document
      draftMarkdownRef.current = document.markdown
      savedHashesRef.current.set(path, document.metadata.content_hash)
      const docKey = `${document.metadata.vault_id}:${path}`
      draftRevisionsByDocRef.current.set(docKey, draftRevisionRef.current)
      setOpenTabs((tabs) => {
        const nextTab: OpenTab = {
          path,
          title: document.metadata.title,
          contentHash: document.metadata.content_hash,
        }
        const existing = tabs.find((tab) => tab.path === path)
        if (existing) {
          return tabs.map((tab) => (tab.path === path ? { ...nextTab, pinned: tab.pinned } : tab))
        }
        return [...tabs, nextTab]
      })
      void loadBacklinks(path, document.metadata.vault_id)
      if (!isCurrent() || navigationGeneration !== navigationGenerationRef.current) return false
      if (isNativeBridgeAvailable()) {
        void vaultRecordRecentNote(path, document.metadata.vault_id).catch(() => undefined)
        void indexerRecordRecentAccess(path, document.metadata.vault_id).catch(() => undefined)
      }
      return true
    },
    [activeNoteRef, activePathRef, draftMarkdownRef, hasPendingSave, loadBacklinks, openedVaultId, setError],
  )

  const remapRenamedNote = useCallback((owner: string, from: string, to: string) => {
    if (openedVaultId.current !== owner || from === to) return
    const remap = (tabs: OpenTab[]) => {
      if (!tabs.some(tab => tab.path === from)) return tabs
      const title = to.split('/').pop()!.replace(/\.md$/i, '')
      return tabs.filter(tab => tab.path !== to).map(tab => tab.path === from ? { ...tab, path: to, title } : tab)
    }
    setOpenTabs(remap)
    setClosedTabs(remap)
    const nav = noteNavRef.current
    const next = { ...nav, paths: nav.paths.map(path => path === from ? to : path) }
    noteNavRef.current = next
    setNoteNav(next)
    docVaultsRef.current.delete(from)
    docVaultsRef.current.set(to, owner)
    draftRevisionsByDocRef.current.delete(`${owner}:${from}`)
  }, [openedVaultId])

  const recordNoteHistory = useCallback((path: string) => {
    const current = noteNavRef.current
    if (current.paths[current.index] === path) return
    const truncated = current.index >= 0 ? current.paths.slice(0, current.index + 1) : []
    const nextPaths = [...truncated, path].slice(-100)
    const nextNav = { paths: nextPaths, index: nextPaths.length - 1 }
    noteNavRef.current = nextNav
    setNoteNav(nextNav)
  }, [])

  const openNote = useCallback(
    async (path: string, isCurrent?: () => boolean): Promise<boolean> => {
      const didLoad = await loadNote(path, isCurrent)
      if (didLoad) recordNoteHistory(path)
      return didLoad
    },
    [loadNote, recordNoteHistory],
  )

  const openNoteAt = useCallback(
    async (path: string, line?: number | null, navigate: (path: string) => Promise<boolean> = openNote) => {
      const didLoad = await navigate(path)
      if (didLoad && activePathRef.current === path && line && line > 0) {
        setScrollToEditorLine(line)
      }
    },
    [activePathRef, openNote],
  )

  const restoreEditorSession = useCallback(
    async (
      tabs: Array<{ path: string; pinned?: boolean }>,
      active: string | null,
      isCurrent: () => boolean = () => true,
    ) => {
      if (tabs.length === 0 || !isCurrent() || liveNoteOwnerRef.current) return
      setOpenTabs(
        tabs.map((tab) => ({
          path: tab.path,
          title: tab.path.split('/').pop()?.replace(/\.md$/i, '') ?? tab.path,
          contentHash: '',
          pinned: tab.pinned,
        })),
      )
      const target = active && tabs.some((tab) => tab.path === active) ? active : tabs[0]?.path
      if (target && isCurrent()) await openNote(target, isCurrent)
    },
    [openNote],
  )

  useEffect(() => {
    activePathRef.current = activePath
  }, [activePath, activePathRef])

  useEffect(() => {
    activeNoteRef.current = activeNote
  }, [activeNote, activeNoteRef])

  useEffect(() => {
    draftMarkdownRef.current = draftMarkdown
  }, [draftMarkdown, draftMarkdownRef])

  useEffect(() => {
    isSavingRef.current = isSaving
  }, [isSaving, isSavingRef])

  /** A history restore may only replace a fully persisted draft in its original vault. */
  const canRestoreNoteHistory = useCallback((path: string, vaultId: string): boolean => {
    if (!path || !vaultId || persistenceSuspendedRef.current || isSavingRef.current || liveNoteOwnerRef.current) return false
    const note = activeNoteRef.current
    return activePathRef.current === path
      && note?.metadata.vault_id === vaultId
      && !hasPendingSave(path, vaultId)
  }, [activeNoteRef, activePathRef, hasPendingSave, isSavingRef])

  const reloadActiveNoteFromDisk = useCallback(async (options?: { requireClean?: boolean }): Promise<boolean> => {
    const path = activePathRef.current
    const vaultId = activeNoteRef.current?.metadata.vault_id
    if (!path || !vaultId || persistenceSuspendedRef.current || liveNoteOwnerRef.current) return false
    const requireClean = options?.requireClean ?? false
    // History restore must never discard an unsaved draft. An explicit
    // external-change reload remains user-controlled and may discard edits.
    if (requireClean && !canRestoreNoteHistory(path, vaultId)) return false
    const navigationGeneration = ++navigationGenerationRef.current
    const draftRevision = draftRevisionRef.current
    const isCurrent = () => navigationGeneration === navigationGenerationRef.current
      && draftRevision === draftRevisionRef.current
      && activePathRef.current === path
      && activeNoteRef.current?.metadata.vault_id === vaultId
      && !persistenceSuspendedRef.current
      && (!requireClean || canRestoreNoteHistory(path, vaultId))
    if (!requireClean) {
      discardPendingDocumentSave(path, vaultId)
      const inFlight = inFlightSavesByDocRef.current.get(`${vaultId}:${path}`)
      if (inFlight) await inFlight
    }
    if (!isCurrent()) return false
    const document = await vaultReadNote(path, vaultId)
    if (!isCurrent() || document.metadata.vault_id !== vaultId) return false
    saveOverwriteRef.current = false
    setExternalChangeConflict(null)
    docVaultsRef.current.set(path, document.metadata.vault_id)
    savedHashesRef.current.set(path, document.metadata.content_hash)
    setActiveNote(document)
    setDraftMarkdown(document.markdown)
    activeNoteRef.current = document
    draftMarkdownRef.current = document.markdown
    setOpenTabs((tabs) => tabs.map((tab) => tab.path === path
      ? { ...tab, title: document.metadata.title, contentHash: document.metadata.content_hash }
      : tab))
    void loadBacklinks(path, document.metadata.vault_id)
    logActivity('info', 'Reloaded note from disk', path)
    return true
  }, [activeNoteRef, activePathRef, canRestoreNoteHistory, discardPendingDocumentSave, draftMarkdownRef, loadBacklinks, logActivity])

  const finishVaultReplacement = useCallback(async () => {
    savedHashesRef.current.clear()
    docVaultsRef.current.clear()
    draftRevisionsByDocRef.current.clear()
    saveOverwriteRef.current = false
    setExternalChangeConflict(null)
    try {
      const path = activePathRef.current
      if (!path) return
      const document = await vaultReadNote(path, openedVaultId.current)
      draftRevisionRef.current += 1
      docVaultsRef.current.set(path, document.metadata.vault_id)
      savedHashesRef.current.set(path, document.metadata.content_hash)
      draftRevisionsByDocRef.current.set(`${document.metadata.vault_id}:${path}`, draftRevisionRef.current)
      setActiveNote(document)
      setDraftMarkdown(document.markdown)
      activeNoteRef.current = document
      draftMarkdownRef.current = document.markdown
      setOpenTabs((tabs) => tabs.map((tab) => tab.path === path
        ? { ...tab, title: document.metadata.title, contentHash: document.metadata.content_hash }
        : tab))
      logActivity('info', 'Reloaded restored note from disk', path)
    } catch (caught) {
      const path = activePathRef.current
      if (path) setOpenTabs((tabs) => tabs.filter((tab) => tab.path !== path))
      activePathRef.current = null
      activeNoteRef.current = null
      draftMarkdownRef.current = ''
      setActivePath(null)
      setActiveNote(null)
      setDraftMarkdown('')
      setBacklinks([])
      logActivity('error', 'Restored vault no longer contains the active note', caught instanceof Error ? caught.message : String(caught))
    } finally {
      persistenceSuspendedRef.current = false
    }
  }, [activeNoteRef, activePathRef, draftMarkdownRef, logActivity, openedVaultId, setBacklinks])

  const keepEditingAfterExternalChange = useCallback(() => {
    if (!externalChangeConflict || liveNoteOwnerRef.current) return
    saveOverwriteRef.current = true
    setExternalChangeConflict(null)
    logActivity('info', 'Keeping local edits', `${externalChangeConflict.path} will overwrite on save`)
  }, [externalChangeConflict, logActivity])

  const syncActiveNoteContent = useCallback(
    async (
      path: string,
      expected?: { navigationGeneration: number; draftRevision: number },
    ) => {
      if (activePath !== path || !activeNote || liveNoteOwnerRef.current) return
      const navigationGeneration = expected?.navigationGeneration ?? navigationGenerationRef.current
      const draftRevision = expected?.draftRevision ?? draftRevisionRef.current
      const doc = await vaultReadNote(path, activeNote.metadata.vault_id)
      if (
        activePathRef.current !== path ||
        navigationGeneration !== navigationGenerationRef.current ||
        draftRevision !== draftRevisionRef.current
      ) return
      setActiveNote(doc)
      setDraftMarkdown(doc.markdown)
      activeNoteRef.current = doc
      draftMarkdownRef.current = doc.markdown
      savedHashesRef.current.set(path, doc.metadata.content_hash)
      setOpenTabs((tabs) => tabs.map((tab) => tab.path === path
        ? { ...tab, title: doc.metadata.title, contentHash: doc.metadata.content_hash }
        : tab))
      setExternalChangeConflict(null)
      await loadBacklinks(path, doc.metadata.vault_id)
    },
    [activeNote, activeNoteRef, activePath, activePathRef, draftMarkdownRef, loadBacklinks],
  )

  const checkExternalChanges = useCallback(async () => {
    const path = activePathRef.current
    const note = activeNoteRef.current
    if (!path || !note || isSavingRef.current || saveOverwriteRef.current || persistenceSuspendedRef.current || liveNoteOwnerRef.current) return

    const navigationGeneration = navigationGenerationRef.current
    const draftRevision = draftRevisionRef.current
    try {
      const disk = await vaultReadNote(path, note.metadata.vault_id)
      if (
        navigationGeneration !== navigationGenerationRef.current ||
        draftRevision !== draftRevisionRef.current ||
        activePathRef.current !== path ||
        activeNoteRef.current !== note ||
        isSavingRef.current
      ) return
      const loadedHash = note.metadata.content_hash
      if (disk.metadata.content_hash === loadedHash) {
        setExternalChangeConflict((current) => (current?.path === path ? null : current))
        return
      }

      const isDirty = draftMarkdownRef.current !== note.markdown
      if (!isDirty) {
        setActiveNote(disk)
        setDraftMarkdown(disk.markdown)
        activeNoteRef.current = disk
        draftMarkdownRef.current = disk.markdown
        savedHashesRef.current.set(path, disk.metadata.content_hash)
        setOpenTabs((tabs) => tabs.map((tab) => tab.path === path
          ? { ...tab, title: disk.metadata.title, contentHash: disk.metadata.content_hash }
          : tab))
        setExternalChangeConflict(null)
        void loadBacklinks(path, disk.metadata.vault_id)
        return
      }

      setExternalChangeConflict({
        path,
        loaded_hash: loadedHash,
        disk_hash: disk.metadata.content_hash,
      })
    } catch {
      // Ignore transient read failures during external change checks.
    }
  }, [activeNoteRef, activePathRef, draftMarkdownRef, isSavingRef, loadBacklinks])

  useEffect(() => {
    checkExternalChangesRef.current = checkExternalChanges
  }, [checkExternalChanges, checkExternalChangesRef])

  const closeTab = useCallback(
    async (path: string, force = false): Promise<boolean> => {
      if (liveNoteOwnerRef.current) return false
      const closing = openTabs.find((tab) => tab.path === path)
      if (closing?.pinned && !force) return false

      const targetVaultId = docVaultsRef.current.get(path) ?? activeNoteRef.current?.metadata.vault_id
      if (targetVaultId && !force && hasPendingSave(path, targetVaultId)) {
        const saved = await flushPendingDocumentSaveRef.current(path, targetVaultId)
        if (!saved || hasPendingSave(path, targetVaultId)) {
          setError(`Failed to save all changes to ${path} before closing. Draft retained.`)
          return false
        }
      } else if (force) {
        discardPendingDocumentSave(path, targetVaultId)
      }

      const nextTabs = openTabs.filter((entry) => entry.path !== path)
      const wasActive = activePathRef.current === path
      const fallback = nextTabs.at(-1)?.path ?? null
      // Closing is transactional: keep the source tab and its persistence
      // metadata until a non-destructive fallback has actually been opened.
      if (wasActive && fallback && !force) {
        try {
          if (!(await openNote(fallback))) return false
        } catch (caught) {
          setError(`Could not open the fallback tab: ${caught instanceof Error ? caught.message : String(caught)}`)
          return false
        }
      }
      setOpenTabs((tabs) => tabs.filter((entry) => entry.path !== path))
      if (closing) setClosedTabs((closed) => [closing, ...closed.filter((entry) => entry.path !== path)].slice(0, 12))
      if (targetVaultId) draftRevisionsByDocRef.current.delete(`${targetVaultId}:${path}`)
      docVaultsRef.current.delete(path)
      savedHashesRef.current.delete(path)

      if (wasActive && force) {
        navigationGenerationRef.current += 1
        activePathRef.current = null
        activeNoteRef.current = null
        draftMarkdownRef.current = ''
        setActivePath(null)
        setActiveNote(null)
        setDraftMarkdown('')
        setBacklinks([])
      }

      if (wasActive) {
        if (fallback && force) {
          try {
            await openNote(fallback)
          } catch (caught) {
            setError(`Could not open the fallback tab: ${caught instanceof Error ? caught.message : String(caught)}`)
          }
        } else if (!fallback && !force) {
          navigationGenerationRef.current += 1
          activePathRef.current = null
          activeNoteRef.current = null
          draftMarkdownRef.current = ''
          setActivePath(null)
          setActiveNote(null)
          setDraftMarkdown('')
          setBacklinks([])
        }
      }
      return true
    },
    [activeNoteRef, activePathRef, discardPendingDocumentSave, draftMarkdownRef, hasPendingSave, openNote, openTabs, setBacklinks, setError],
  )

  const reopenClosedTab = useCallback(() => {
    const [next, ...rest] = closedTabs
    if (!next) return
    void (async () => {
      if (await openNote(next.path)) setClosedTabs(rest)
    })()
  }, [closedTabs, openNote])

  const togglePinTab = useCallback((path: string) => {
    setOpenTabs((tabs) => tabs.map((tab) => (tab.path === path ? { ...tab, pinned: !tab.pinned } : tab)))
  }, [])

  const createSaveRequest = useCallback(
    (markdown: string, customPath?: string, customVaultId?: string): SaveRequest | null => {
      if (persistenceSuspendedRef.current || liveNoteOwnerRef.current) return null
      const path = customPath ?? activePathRef.current
      const note = activeNoteRef.current
      const vaultId = customVaultId ?? (path ? docVaultsRef.current.get(path) : undefined) ?? note?.metadata.vault_id
      if (!path || !vaultId) return null
      const docKey = `${vaultId}:${path}`
      const draftRevision = draftRevisionsByDocRef.current.get(docKey) ?? draftRevisionRef.current
      return {
        path,
        markdown,
        contentHash: savedHashesRef.current.get(path) ?? (note && note.metadata.path === path ? note.metadata.content_hash : ''),
        navigationGeneration: navigationGenerationRef.current,
        draftRevision,
        overwrite: saveOverwriteRef.current,
        vaultId,
        persistenceGeneration: persistenceGenerationRef.current,
      }
    },
    [activeNoteRef, activePathRef],
  )

  useEffect(() => {
    createSaveRequestRef.current = createSaveRequest
  }, [createSaveRequest])

  const isSaveRequestCurrent = useCallback(
    (request: SaveRequest) => {
      if (liveNoteOwnerRef.current || request.persistenceGeneration !== persistenceGenerationRef.current) return false
      const active = activeNoteRef.current
      if (!active || activePathRef.current !== request.path) return false
      if (active.metadata.vault_id !== request.vaultId) return false
      const docKey = `${request.vaultId}:${request.path}`
      const currentRev = draftRevisionsByDocRef.current.get(docKey) ?? draftRevisionRef.current
      return currentRev === request.draftRevision
    },
    [activeNoteRef, activePathRef],
  )

  const scheduleSavedNoteRefresh = useCallback((refresh: () => Promise<void>) => {
    pendingRefreshRef.current = refresh
    if (refreshingRef.current) return
    refreshingRef.current = true
    void (async () => {
      try {
        while (pendingRefreshRef.current) {
          const next = pendingRefreshRef.current
          pendingRefreshRef.current = null
          try {
            await next()
          } catch (caught) {
            logActivity('error', 'Note saved, but workspace details could not refresh', String(caught))
          }
        }
      } finally {
        refreshingRef.current = false
      }
    })()
  }, [logActivity])

  const saveRequest = useCallback(
    async (request: SaveRequest) => {
      const isCurrent = () => isSaveRequestCurrent(request)
      try {
        if (liveNoteOwnerRef.current || request.persistenceGeneration !== persistenceGenerationRef.current || persistenceSuspendedRef.current) {
          return false
        }
        if (isCurrent()) setError(null)
        const expectedHash = savedHashesRef.current.get(request.path) ?? request.contentHash
        const saved = await vaultSaveNote(
          request.path,
          request.markdown,
          request.overwrite ? undefined : expectedHash,
          undefined,
          request.vaultId,
        )
        savedHashesRef.current.set(request.path, saved.metadata.content_hash)

        try {
          await indexerUpdateNote(request.path, request.vaultId)
        } catch (caught) {
          logActivity('error', 'Note saved, but its search index could not refresh', caught instanceof Error ? caught.message : String(caught))
        }

        setOpenTabs((tabs) => tabs.map((tab) => tab.path === request.path
          ? { ...tab, title: saved.metadata.title, contentHash: saved.metadata.content_hash }
          : tab))

        if (!isCurrent()) return true

        if (request.overwrite) saveOverwriteRef.current = false
        setExternalChangeConflict(null)
        const document = { metadata: saved.metadata, markdown: request.markdown }
        setActiveNote(document)
        setDraftMarkdown(request.markdown)
        activeNoteRef.current = document
        draftMarkdownRef.current = request.markdown
        setLastSavedAt(new Date().toLocaleTimeString())
        scheduleSavedNoteRefresh(async () => {
          if (!isCurrent()) return
          await refreshVaultCore()
          if (!isCurrent()) return
          await loadBacklinks(request.path, document.metadata.vault_id)
          if (isCurrent() && searchQuery.trim()) await runSearch(searchQuery)
        })
        if (vaultConfig.export.export_on_save?.enabled && vaultConfig.export.export_on_save.profile_id) {
          const profiles = exportProfilesRef.current ?? []
          const profile = findExportProfile(profiles, vaultConfig.export.export_on_save.profile_id)
          if (profile) {
            void exportStartNote(request.path, profile.id, false).catch((caught) => {
              logActivity('error', 'Note saved, but automatic export failed', String(caught))
            })
          }
        }
        return true
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught)
        if (isCurrent()) {
          if (isContentHashMismatchError(message)) {
            try {
              const disk = await vaultReadNote(request.path, request.vaultId)
              if (!isCurrent()) return false
              setExternalChangeConflict({ path: request.path, loaded_hash: request.contentHash, disk_hash: disk.metadata.content_hash })
            } catch {
              if (!isCurrent()) return false
              setExternalChangeConflict({ path: request.path, loaded_hash: request.contentHash, disk_hash: 'unknown' })
            }
            logActivity('error', 'Save blocked — note changed on disk', request.path)
          } else {
            setError(message)
            logActivity('error', `Failed to save ${request.path}`, message)
          }
        } else {
          logActivity('error', `Failed to save ${request.path}`, message)
          setError(`Failed to save ${request.path}: ${message}`)
        }
        return false
      } finally {
        pendingSaveCountRef.current -= 1
        if (pendingSaveCountRef.current === 0) {
          isSavingRef.current = false
          setIsSaving(false)
        }
      }
    },
    [activeNoteRef, draftMarkdownRef, exportProfilesRef, isSaveRequestCurrent, isSavingRef, loadBacklinks, logActivity, refreshVaultCore, runSearch, searchQuery, scheduleSavedNoteRefresh, setError, vaultConfig],
  )

  const performSave = useCallback(
    (request: SaveRequest) => {
      if (liveNoteOwnerRef.current) return Promise.resolve(false)
      pendingSaveCountRef.current += 1
      isSavingRef.current = true
      setIsSaving(true)
      const docKey = `${request.vaultId}:${request.path}`
      const task = saveTailRef.current.then(() => saveRequest(request)).then((ok) => {
        if (!ok) saveFailureCountRef.current += 1
        return ok
      })
      inFlightSavesByDocRef.current.set(docKey, task)
      saveTailRef.current = task.then(() => undefined, () => undefined)
      void task.finally(() => {
        if (inFlightSavesByDocRef.current.get(docKey) === task) inFlightSavesByDocRef.current.delete(docKey)
      })
      return task
    },
    [isSavingRef, saveRequest],
  )

  useEffect(() => {
    performSaveRef.current = performSave
  }, [performSave])

  const flushPendingDocumentSave = useCallback(
    (path: string, vaultId?: string): Promise<boolean> => {
      const targetVaultId = vaultId ?? docVaultsRef.current.get(path) ?? activeNoteRef.current?.metadata.vault_id
      if (!targetVaultId || persistenceSuspendedRef.current || liveNoteOwnerRef.current) return Promise.resolve(false)
      const docKey = `${targetVaultId}:${path}`
      const timer = saveTimersByDocRef.current.get(docKey)
      if (timer) {
        window.clearTimeout(timer)
        saveTimersByDocRef.current.delete(docKey)
      }
      if (saveTimer.current && activePathRef.current === path) {
        window.clearTimeout(saveTimer.current)
        saveTimer.current = null
      }
      let request: SaveRequest | null | undefined = pendingRequestsByDocRef.current.get(docKey)
      pendingRequestsByDocRef.current.delete(docKey)
      if (activePathRef.current === path) pendingSaveRequestRef.current = null

      if (!request && activePathRef.current === path && activeNoteRef.current && draftMarkdownRef.current !== activeNoteRef.current.markdown) {
        request = createSaveRequest(draftMarkdownRef.current, path, targetVaultId)
      }
      if (request) return performSave(request)
      const inFlight = inFlightSavesByDocRef.current.get(docKey)
      return inFlight ?? Promise.resolve(true)
    },
    [activeNoteRef, activePathRef, createSaveRequest, draftMarkdownRef, performSave],
  )

  useEffect(() => {
    flushPendingDocumentSaveRef.current = flushPendingDocumentSave
  }, [flushPendingDocumentSave])

  const hasPendingPersistence = useCallback(() => {
    const activeDirty = Boolean(
      activeNoteRef.current && draftMarkdownRef.current !== activeNoteRef.current.markdown,
    )
    return persistenceSuspendedRef.current || Boolean(liveNoteOwnerRef.current) || activeDirty ||
      pendingSaveCountRef.current > 0 ||
      pendingRequestsByDocRef.current.size > 0 ||
      saveTimersByDocRef.current.size > 0 ||
      inFlightSavesByDocRef.current.size > 0
  }, [activeNoteRef, draftMarkdownRef])

  const flushAllPendingSaves = useCallback(async (): Promise<boolean> => {
    // Save/mutation callers never receive permission from a frozen-draft
    // discard confirmation. Only the desktop close handler may request exit.
    if (persistenceSuspendedRef.current || liveNoteOwnerRef.current) return false
    const failuresBefore = saveFailureCountRef.current
    let ok = true
    if (activePathRef.current && activeNoteRef.current) {
      ok = await flushPendingDocumentSave(activePathRef.current, activeNoteRef.current.metadata.vault_id)
    }
    for (const [docKey, timer] of Array.from(saveTimersByDocRef.current.entries())) {
      window.clearTimeout(timer)
      saveTimersByDocRef.current.delete(docKey)
      const pending = pendingRequestsByDocRef.current.get(docKey)
      if (pending) {
        pendingRequestsByDocRef.current.delete(docKey)
        ok = (await performSave(pending)) && ok
      }
    }
    await saveTailRef.current
    // A new edit can arrive while the final captured write is in flight. Do not
    // authorize closing or replacing the vault until that newer work is saved.
    return ok && saveFailureCountRef.current === failuresBefore && !hasPendingPersistence()
  }, [activeNoteRef, activePathRef, flushPendingDocumentSave, hasPendingPersistence, performSave])

  const scheduleSave = useCallback(
    (markdown: string) => {
      if (persistenceSuspendedRef.current || liveNoteOwnerRef.current) return
      const request = createSaveRequest(markdown)
      if (!request) return
      const docKey = `${request.vaultId}:${request.path}`
      pendingRequestsByDocRef.current.set(docKey, request)
      pendingSaveRequestRef.current = request

      const existingTimer = saveTimersByDocRef.current.get(docKey)
      if (existingTimer) window.clearTimeout(existingTimer)
      if (saveTimer.current) window.clearTimeout(saveTimer.current)

      const timer = window.setTimeout(() => {
        saveTimersByDocRef.current.delete(docKey)
        if (saveTimer.current === timer) saveTimer.current = null
        if (pendingSaveRequestRef.current === request) pendingSaveRequestRef.current = null
        const pending = pendingRequestsByDocRef.current.get(docKey)
        if (pending) {
          pendingRequestsByDocRef.current.delete(docKey)
          void performSave(pending)
        }
      }, 700)
      saveTimersByDocRef.current.set(docKey, timer)
      saveTimer.current = timer
    },
    [createSaveRequest, performSave],
  )

  const prepareForVaultReplacement = useCallback(async () => {
    const flushed = await flushAllPendingSaves()
    if (!flushed) {
      throw new Error('Could not save all pending note changes. Backup restore was cancelled and the current draft was retained.')
    }
    persistenceSuspendedRef.current = true
    persistenceGenerationRef.current += 1
    navigationGenerationRef.current += 1
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = null
    pendingSaveRequestRef.current = null
    for (const timer of saveTimersByDocRef.current.values()) window.clearTimeout(timer)
    saveTimersByDocRef.current.clear()
    pendingRequestsByDocRef.current.clear()
    pendingRefreshRef.current = null
    await saveTailRef.current
    inFlightSavesByDocRef.current.clear()
  }, [flushAllPendingSaves])

  const abortVaultReplacement = useCallback(() => {
    if (!persistenceSuspendedRef.current) return
    persistenceSuspendedRef.current = false
    const path = activePathRef.current
    const note = activeNoteRef.current
    if (path && note && draftMarkdownRef.current !== note.markdown) {
      scheduleSave(draftMarkdownRef.current)
    }
  }, [activeNoteRef, activePathRef, draftMarkdownRef, scheduleSave])

  const activeVaultId = activeNote?.metadata.vault_id
  const commandTarget = useCallback(() => {
    if (!activePath || !activeVaultId || activePathRef.current !== activePath ||
        activeNoteRef.current?.metadata.path !== activePath || openedVaultId.current !== activeVaultId ||
        activeNoteRef.current.metadata.vault_id !== activeVaultId || persistenceSuspendedRef.current) return null
    const target = editorTargetRef.current?.()
    if (!target) setError('Editor unavailable. Return to the note and try again.')
    return target
  }, [activePath, activeVaultId, activePathRef, activeNoteRef, openedVaultId, setError])

  const insertSnippet = useCallback((snippet: string) => {
    commandTarget()?.insertSnippet(snippet)
  }, [commandTarget])

  const applyEditorTransform = useCallback((action: EditorTransformAction) => {
    commandTarget()?.applyTransform(action)
  }, [commandTarget])

  const applyEditorTypography = useCallback((action: TypographyAction) => {
    commandTarget()?.applyTypography(action)
  }, [commandTarget])

  const saveActiveNoteNow = useCallback(async () => {
    const path = activePathRef.current
    const note = activeNoteRef.current
    if (!path || !note) return false
    return flushPendingDocumentSave(path, note.metadata.vault_id)
  }, [activeNoteRef, activePathRef, flushPendingDocumentSave])

  const runNoteMutation = useCallback(
    async (sourcePath: string, runMutation: () => Promise<void>) => {
      if (liveNoteOwnerRef.current) return false
      const note = activeNoteRef.current
      const navigationGeneration = navigationGenerationRef.current
      const draftRevision = draftRevisionRef.current
      const initiatingPath = activePathRef.current
      const initiatingVault = note?.metadata.vault_id
      // A draft flush may await native I/O while the writer navigates or
      // edits again. Do not let that prior review authorize a later mutation.
      const isStillCurrent = () => !persistenceSuspendedRef.current
        && navigationGeneration === navigationGenerationRef.current
        && draftRevision === draftRevisionRef.current
        && initiatingPath === activePathRef.current
        && initiatingVault === activeNoteRef.current?.metadata.vault_id
      if (sourcePath === initiatingPath && isSavingRef.current) return false
      const didMutate = await coordinateNoteMutation({
        sourcePath,
        activePath: initiatingPath,
        isDirty: Boolean(note && draftMarkdownRef.current !== note.markdown),
        saveActiveNote: saveActiveNoteNow,
        isStillCurrent,
        runMutation,
      })
      if (didMutate && sourcePath === activePathRef.current) {
        try {
          await syncActiveNoteContent(sourcePath, { navigationGeneration, draftRevision })
        } catch (caught) {
          logActivity('error', 'Note updated, but the editor could not refresh', caught instanceof Error ? caught.message : String(caught))
        }
      }
      return didMutate
    },
    [activeNoteRef, activePathRef, draftMarkdownRef, isSavingRef, logActivity, saveActiveNoteNow, syncActiveNoteContent],
  )

  const updateDraft = useCallback(
    (markdown: string) => {
      if (liveNoteOwnerRef.current) {
        throw new Error('Live collaboration owns this note; changes must enter the durable coordinator')
      }
      draftRevisionRef.current += 1
      setDraftMarkdown(markdown)
      const path = activePathRef.current
      const vaultId = activeNoteRef.current?.metadata.vault_id
      if (path && vaultId) draftRevisionsByDocRef.current.set(`${vaultId}:${path}`, draftRevisionRef.current)
      draftMarkdownRef.current = markdown
      scheduleSave(markdown)
    },
    [activeNoteRef, activePathRef, draftMarkdownRef, scheduleSave],
  )

  const saveVaultImage = useCallback(async (file: File) => {
    if (!isNativeBridgeAvailable()) return null
    const owner = openedVaultId.current
    if (!owner || activeNoteRef.current?.metadata.vault_id !== owner) return null
    try {
      if (file.size > 64 * 1024 * 1024) throw new Error('Image exceeds the 64 MiB limit.')
      const extension = file.name.match(/\.([a-z0-9]{1,10})$/i)?.[1] ?? file.type.match(/^image\/([a-z0-9]+)/i)?.[1] ?? 'png'
      const relativePath = `assets/${Date.now()}-${crypto.randomUUID()}.${extension}`
      const bytes = Array.from(new Uint8Array(await file.arrayBuffer()))
      if (openedVaultId.current !== owner) return null
      await vaultSaveAsset(relativePath, bytes, true, owner)
      return openedVaultId.current === owner ? relativePath : null
    } catch (error) {
      if (openedVaultId.current === owner) setError('Image could not be saved: ' + String(error))
      return null
    }
  }, [activeNoteRef, openedVaultId, setError])

  const importDroppedFiles = useCallback(
    async (files: FileList | File[], options?: Parameters<typeof importVaultFiles>[1]) => {
      const owner = openedVaultId.current
      if (!owner) return []
      const paths: string[] = []
      try {
        await importVaultFiles(files, options, owner, paths)
      } catch (error) {
        if (openedVaultId.current === owner) setError(`Import stopped after ${paths.length} files: ${String(error)}`)
      }
      if (openedVaultId.current !== owner) return []
      if (paths.length > 0) {
        try {
          await indexerApplyFilesystemChanges(paths, owner)
        } catch (error) {
          if (openedVaultId.current === owner) setError('Files saved, but indexing failed: ' + String(error))
        }
      }
      return openedVaultId.current === owner ? paths : []
    },
    [openedVaultId, setError],
  )

  const generateLinkReferences = useCallback(() => {
    const next = generateLinkReferenceDefinitions(draftMarkdown)
    if (next !== draftMarkdown) updateDraft(next)
  }, [draftMarkdown, updateDraft])

  const flushAllPendingSavesRef = useRef(flushAllPendingSaves)
  useEffect(() => {
    flushAllPendingSavesRef.current = flushAllPendingSaves
  }, [flushAllPendingSaves])
  const requestFrozenDraftExitRef = useRef(requestFrozenDraftExit)
  useEffect(() => {
    requestFrozenDraftExitRef.current = requestFrozenDraftExit
  }, [requestFrozenDraftExit])

  const hasPendingPersistenceRef = useRef(hasPendingPersistence)
  useEffect(() => {
    hasPendingPersistenceRef.current = hasPendingPersistence
  }, [hasPendingPersistence])

  // Browser unload cannot await an IPC write, so keep the page open whenever a
  // draft/save is pending. The desktop close handler below can await the real
  // flush and only destroy the native window after it succeeds.
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasPendingPersistenceRef.current()) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])

  useEffect(() => {
    // Browser/E2E mode exposes the command bridge, but only a real Tauri window
    // can register a native close handler. Do not call getCurrentWindow() in
    // browser previews or screenshot runs.
    if (!isDesktopWindowRuntime()) return
    let disposed = false
    let unlisten: (() => void) | undefined
    let closingAfterFlush = false
    let delayedCloseTimer: number | null = null

    void import('@tauri-apps/api/window')
      .then(async ({ getCurrentWindow }) => {
        const appWindow = getCurrentWindow()
        const stopListening = await appWindow.onCloseRequested(async (event) => {
          if (closingAfterFlush) {
            event.preventDefault()
            return
          }
          if (!hasPendingPersistenceRef.current()) return
          event.preventDefault()
          closingAfterFlush = true
          setError(null)
          setCloseState('saving')
          delayedCloseTimer = window.setTimeout(() => {
            if (closingAfterFlush) setCloseState('delayed')
          }, 2_000)
          try {
            // Discard approval is a close-only decision; never allow rename,
            // replace, or other mutations to treat it as a successful save.
            const flushed = persistenceSuspendedRef.current
              ? await requestFrozenDraftExitRef.current()
              : await flushAllPendingSavesRef.current()
            if (!flushed) {
              setCloseState('failed')
              setError(persistenceSuspendedRef.current
                ? 'Close cancelled. The restore result is unknown and the paused draft was retained. Copy unsaved edits outside this vault before closing.'
                : 'Could not save all pending note changes. Scriptor kept the window open so your draft is not lost.')
              return
            }
            await appWindow.destroy()
            setCloseState('idle')
          } catch (caught) {
            setCloseState('failed')
            setError(`Could not close Scriptor safely: ${caught instanceof Error ? caught.message : String(caught)}`)
          } finally {
            if (delayedCloseTimer !== null) {
              window.clearTimeout(delayedCloseTimer)
              delayedCloseTimer = null
            }
            closingAfterFlush = false
          }
        })
        if (disposed) stopListening()
        else unlisten = stopListening
      })
      .catch((caught) => {
        logActivity('error', 'Could not install close-save guard', caught instanceof Error ? caught.message : String(caught))
      })

    return () => {
      disposed = true
      unlisten?.()
      if (delayedCloseTimer !== null) window.clearTimeout(delayedCloseTimer)
    }
  }, [logActivity, setError])

  useEffect(() => {
    return () => {
      void flushAllPendingSavesRef.current()
    }
  }, [])

  const jumpToOutlineHeading = useCallback((heading: OutlineHeading) => {
    setScrollToEditorLine(heading.line)
  }, [])

  const navigateBack = useCallback(() => {
    const current = noteNavRef.current
    if (current.index <= 0) return
    const prevNav = current
    const index = current.index - 1
    const path = current.paths[index]
    if (!path) return
    const nextNav = { paths: current.paths, index }
    noteNavRef.current = nextNav
    setNoteNav(nextNav)
    void (async () => {
      const loaded = await loadNote(path)
      if (!loaded && noteNavRef.current === nextNav) {
        noteNavRef.current = prevNav
        setNoteNav(prevNav)
      }
    })()
  }, [loadNote])

  const navigateForward = useCallback(() => {
    const current = noteNavRef.current
    if (current.index >= current.paths.length - 1) return
    const prevNav = current
    const index = current.index + 1
    const path = current.paths[index]
    if (!path) return
    const nextNav = { paths: current.paths, index }
    noteNavRef.current = nextNav
    setNoteNav(nextNav)
    void (async () => {
      const loaded = await loadNote(path)
      if (!loaded && noteNavRef.current === nextNav) {
        noteNavRef.current = prevNav
        setNoteNav(prevNav)
      }
    })()
  }, [loadNote])

  const inspectorOutline = useMemo(() => (activeNote ? extractOutline(activeNote.markdown) : []), [activeNote])
  const inspectorLinks = useMemo(() => (activeNote ? extractWikilinks(activeNote.markdown) : []), [activeNote])
  const isNoteDirty = useMemo(() => (activeNote ? draftMarkdown !== activeNote.markdown : false), [activeNote, draftMarkdown])

  return {
    openTabs,
    remapRenamedNote,
    activePath,
    activeNote,
    draftMarkdown,
    isNoteDirty,
    liveNoteSaveLocked,
    externalChangeConflict,
    isSaving,
    closeState,
    lastSavedAt,
    canNavigateBack: noteNav.index > 0,
    canNavigateForward: noteNav.index >= 0 && noteNav.index < noteNav.paths.length - 1,
    navigateBack,
    navigateForward,
    scrollToEditorLine,
    editorTargetRef,
    inspectorOutline,
    inspectorLinks,
    openNote,
    openNoteAt,
    closeTab,
    reopenClosedTab,
    togglePinTab,
    closedTabs,
    updateDraft,
    claimLiveNoteSaveOwnership,
    saveVaultImage,
    importDroppedFiles,
    generateLinkReferences,
    insertSnippet,
    applyEditorTransform,
    applyEditorTypography,
    saveActiveNoteNow,
    runNoteMutation,
    canRestoreNoteHistory,
    reloadActiveNoteFromDisk,
    keepEditingAfterExternalChange,
    syncActiveNoteContent,
    jumpToOutlineHeading,
    resetNoteNavigation,
    isEditorPersistenceSuspended,
    restoreEditorSession,
    flushPendingDocumentSave,
    flushAllPendingSaves,
    prepareForVaultReplacement,
    finishVaultReplacement,
    abortVaultReplacement,
  }
}
