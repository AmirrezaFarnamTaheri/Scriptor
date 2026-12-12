import type { ExportProfileContribution } from '@scriptor/core/contracts/plugin'
import type { ExportProfile } from '@scriptor/core/contracts/export'
import type { SnippetCatalogEntry } from '@scriptor/editor'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { filterVaultSections } from '../lib/filterVaultSections.ts'

import {
  indexerListNoteSummaries,
  indexerRebuild,
  indexerResolveWikilink,
  pickVaultFolder,
  vaultLintFix,
  vaultLoadConfig,
  vaultLoadSnippets,
  vaultOpen,
  vaultScan,
  vaultReadActivityLog,
  vaultAppendActivityLog,
  vaultReadWorkspaceSession,
} from '../bridge/commands'
import { isNativeBridgeAvailable } from '../bridge/platform'
import { parseVaultConfigFromDaemonJson } from '../bridge/daemonEvents'
import type {
  NoteDocument,
  NoteIndexSummary,
  ScannedEntry,
  SearchHit,
  VaultDescriptor,
  VaultConfig,
  VaultSection,
} from '../types/vault'
import { createActivityEntry, type ActivityEntry } from './useActivityLog'
import { useWorkspaceKnowledge } from './useWorkspaceKnowledge'
import { useWorkspaceGit } from './useWorkspaceGit'
import { useWorkspaceExport } from './useWorkspaceExport'
import { useSearchStore } from './useSearchStore'
import { useWorkspaceDiagnostics } from './useWorkspaceDiagnostics'
import { useWorkspaceEditor } from './useWorkspaceEditor'
import { useWorkspaceRename } from './useWorkspaceRename'
import { useWorkspaceNoteFactory } from './useWorkspaceNoteFactory'
import { useVaultBackup } from './useVaultBackup'
import { useWorkspaceFilesystemSync } from './useWorkspaceFilesystemSync'
import { useDaemonConfigEvents } from './useDaemonConfigEvents'
import { buildVaultSections, buildVaultSectionsFromSummaries } from './vault/helpers'
import { prepareVaultSwitch } from '../lib/vaultSwitchGuard'

type WorkspaceStatus = 'idle' | 'opening' | 'indexing' | 'ready' | 'error'

interface VaultLifecycleEventDetail {
  backupName?: string
  indexReady?: boolean
  waitUntil?: (promise: Promise<unknown>) => void
}

export type { OutlineHeading } from './vault/helpers'

const DEFAULT_VAULT_CONFIG: VaultConfig = {
  daily_note: {
    directory: 'daily',
    filename_format: '{iso}',
    title_format: '{iso}',
    template_path: null,
  },
  templates_directory: '.scriptor/templates',
  inbox: { enabled: true, period: 'all', new_note_directory: null },
  workflow: { auto_advance_inbox_after_organize: false },
  note_types: { directory: 'type' },
  export: {
    bibliography_path: 'references.bib',
    csl_style_path: 'apa-lite.csl',
    export_on_save: { enabled: false, profile_id: null },
  },
  writing_targets: { daily_words: 500, history_path: '.scriptor/stats-history.json' },
  graph_groups: [],
  extra_roots: [],
  mcp: { mode: 'read-only', disabled: false },
}

/** Applies persisted vault settings over complete defaults for nested sections. */
function mergeLoadedVaultConfig(loaded: VaultConfig): VaultConfig {
  return {
    ...DEFAULT_VAULT_CONFIG,
    ...loaded,
    daily_note: { ...DEFAULT_VAULT_CONFIG.daily_note, ...loaded.daily_note },
    export: { ...DEFAULT_VAULT_CONFIG.export, ...loaded.export },
    writing_targets: {
      daily_words: loaded.writing_targets?.daily_words ?? DEFAULT_VAULT_CONFIG.writing_targets!.daily_words,
      history_path: loaded.writing_targets?.history_path ?? DEFAULT_VAULT_CONFIG.writing_targets!.history_path,
    },
    graph_groups: loaded.graph_groups ?? DEFAULT_VAULT_CONFIG.graph_groups,
    extra_roots: loaded.extra_roots ?? DEFAULT_VAULT_CONFIG.extra_roots,
    mcp: {
      mode: loaded.mcp?.mode ?? DEFAULT_VAULT_CONFIG.mcp!.mode,
      disabled: loaded.mcp?.disabled ?? DEFAULT_VAULT_CONFIG.mcp!.disabled,
    },
    inbox: {
      enabled: loaded.inbox?.enabled ?? DEFAULT_VAULT_CONFIG.inbox!.enabled,
      period: loaded.inbox?.period ?? DEFAULT_VAULT_CONFIG.inbox!.period,
      new_note_directory: loaded.inbox?.new_note_directory ?? null,
    },
    workflow: {
      auto_advance_inbox_after_organize:
        loaded.workflow?.auto_advance_inbox_after_organize ?? DEFAULT_VAULT_CONFIG.workflow!.auto_advance_inbox_after_organize,
    },
    note_types: {
      directory: loaded.note_types?.directory ?? DEFAULT_VAULT_CONFIG.note_types!.directory,
    },
  }
}

/** Registers asynchronous lifecycle work with a coordinated vault event. */
function waitOnLifecycleEvent(event: Event, work: () => Promise<unknown> | unknown) {
  const detail = (event as CustomEvent<VaultLifecycleEventDetail>).detail
  const promise = Promise.resolve().then(work)
  detail?.waitUntil?.(promise)
}

/** Composes vault persistence, indexing, search, Git, export, and editor state. */
export function useVaultWorkspace(options?: {
  onSearchComplete?: (hits: SearchHit[]) => void
  onSearchTiming?: (ms: number) => void
  onSessionLayoutRestore?: (layout: {
    collapsedFolders: Record<string, boolean>
    sidebarView: 'vault' | 'inbox'
  }) => void
  hibernateWatcher?: boolean
  hibernateGit?: boolean
  pluginExportProfiles?: ExportProfileContribution[]
  onVaultChanged?: (vaultId: string) => void
}) {
  const {
    onSearchComplete,
    onSearchTiming,
    onSessionLayoutRestore,
    hibernateWatcher,
    hibernateGit,
    pluginExportProfiles = [],
    onVaultChanged,
  } = options ?? {}
  const [status, setStatus] = useState<WorkspaceStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [vault, setVault] = useState<VaultDescriptor | null>(null)
  // Always mounted: scheduled backup timers must outlive the Settings dialog.
  const backup = useVaultBackup(Boolean(vault) && status === 'ready' && isNativeBridgeAvailable(), vault?.id ?? null)
  const [sections, setSections] = useState<VaultSection[]>([])
  const [entries, setEntries] = useState<ScannedEntry[]>([])
  const [isFixingVaultLint, setIsFixingVaultLint] = useState(false)
  const [vaultConfig, setVaultConfig] = useState<VaultConfig>(DEFAULT_VAULT_CONFIG)
  const [snippetCatalog, setSnippetCatalog] = useState<SnippetCatalogEntry[]>([])
  const [noteSummaries, setNoteSummaries] = useState<NoteIndexSummary[]>([])
  const [sidebarView, setSidebarView] = useState<'vault' | 'inbox'>('vault')
  const [activityLog, setActivityLog] = useState<ActivityEntry[]>([])
  const activePathRef = useRef<string | null>(null)
  const activeNoteRef = useRef<NoteDocument | null>(null)
  const draftMarkdownRef = useRef('')
  const isSavingRef = useRef(false)
  const checkExternalChangesRef = useRef<() => Promise<void>>(async () => {})
  const vaultRefreshTimer = useRef<number | null>(null)
  const entriesRef = useRef<ScannedEntry[]>([])
  const applyFilesystemChangesRef = useRef<(paths: string[]) => Promise<void>>(async () => {})
  const loadGraphRef = useRef<(focusPath?: string | null) => Promise<void>>(async () => {})
  const exportProfilesRef = useRef<ExportProfile[]>([])
  const vaultOpenRequestIdRef = useRef(0)
  const getVaultGeneration = useCallback(() => vaultOpenRequestIdRef.current, [])
  const configRefreshSequence = useRef(0)
  const summaryRefreshSequence = useRef(0)
  const snippetsRefreshSequence = useRef(0)
  const entriesRefreshSequence = useRef(0)
  const logActivity = useCallback((kind: ActivityEntry['kind'], message: string, detail?: string) => {
    const entry = createActivityEntry(kind, message, detail)
    setActivityLog((entries) => [entry, ...entries].slice(0, 100))
    if (vault) {
      void vaultAppendActivityLog({
        id: entry.id,
        ts: entry.ts,
        kind: entry.kind,
        message: entry.message,
        detail: entry.detail ?? null,
      }).catch(() => {})
    }
  }, [vault])

  const {
    searchQuery,
    searchResults,
    isSearching,
    searchError,
    runSearch,
    setVaultSearchQuery,
    clearSearch,
  } = useSearchStore({ onSearchComplete, onSearchTiming })

  const noteCount = useMemo(() => entries.filter((entry) => entry.kind === 'note').length, [entries])

  const refreshVaultConfig = useCallback(async (targetVault = vault) => {
    const sequence = ++configRefreshSequence.current
    const requestId = vaultOpenRequestIdRef.current
    if (!targetVault) {
      setVaultConfig(DEFAULT_VAULT_CONFIG)
      return false
    }
    try {
      const loaded = await vaultLoadConfig(targetVault.id)
      if (sequence !== configRefreshSequence.current || requestId !== vaultOpenRequestIdRef.current) return false
      setVaultConfig(mergeLoadedVaultConfig(loaded))
      return true
    } catch {
      return false
    }
  }, [vault])

  useDaemonConfigEvents((event) => {
    try {
      const loaded = parseVaultConfigFromDaemonJson(event.json)
      setVaultConfig(mergeLoadedVaultConfig(loaded))
    } catch {
      // ignore malformed daemon push
    }
  }, () => {
    void refreshVaultConfig()
  })

  const refreshNoteSummaries = useCallback(async (targetVault = vault) => {
    const sequence = ++summaryRefreshSequence.current
    const generation = vaultOpenRequestIdRef.current
    if (!targetVault || !isNativeBridgeAvailable()) {
      setNoteSummaries([])
      return
    }
    try {
      const summaries = await indexerListNoteSummaries()
      if (sequence !== summaryRefreshSequence.current || generation !== vaultOpenRequestIdRef.current) return
      setNoteSummaries(summaries)
    } catch {
      if (sequence === summaryRefreshSequence.current && generation === vaultOpenRequestIdRef.current) setNoteSummaries([])
    }
  }, [vault])

  const refreshVaultSnippets = useCallback(async (targetVault = vault) => {
    const sequence = ++snippetsRefreshSequence.current
    const generation = vaultOpenRequestIdRef.current
    if (!targetVault) {
      setSnippetCatalog([])
      return
    }
    try {
      const snippets = await vaultLoadSnippets()
      if (sequence !== snippetsRefreshSequence.current || generation !== vaultOpenRequestIdRef.current) return
      setSnippetCatalog(snippets.map((snippet) => ({
        name: snippet.name,
        content: snippet.content,
        description: snippet.description ?? undefined,
      })))
    } catch {
      if (sequence === snippetsRefreshSequence.current && generation === vaultOpenRequestIdRef.current) setSnippetCatalog([])
    }
  }, [vault])

  const refreshVaultEntries = useCallback(async () => {
    const sequence = ++entriesRefreshSequence.current
    const generation = vaultOpenRequestIdRef.current
    const scanned = await vaultScan()
    if (sequence !== entriesRefreshSequence.current || generation !== vaultOpenRequestIdRef.current) return
    setEntries(scanned)
    setSections(buildVaultSections(scanned))
  }, [])

  const {
    health,
    setHealth,
    healthDiagnostics,
    setHealthDiagnostics,
    rebuild,
    setRebuild,
    backlinks,
    graph,
    refreshHealth,
    loadBacklinks,
    setBacklinks,
    loadGraph,
    rebuildIndex,
    applyFilesystemChanges,
    lastRebuildMs,
  } = useWorkspaceDiagnostics({
    vault,
    setStatus,
    setError,
    logActivity,
    refreshVaultEntries,
    entriesRef,
    activePathRef,
    searchQuery,
    runSearch,
  })

  const refreshVaultCore = useCallback(async () => {
    await Promise.all([refreshVaultEntries(), refreshHealth(), refreshNoteSummaries()])
  }, [refreshHealth, refreshVaultEntries, refreshNoteSummaries])

  const editorRefs = useMemo(() => ({
    activePathRef,
    activeNoteRef,
    draftMarkdownRef,
    isSavingRef,
    checkExternalChangesRef,
  }), [])

  const editor = useWorkspaceEditor({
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
  })

  const {
    gitStatusState,
    gitStatusError,
    isGitStatusLoading,
    isGitBusy,
    refreshGit,
    commitFiles,
    pullRemote,
    pushRemote,
  } = useWorkspaceGit({
    vaultId: vault?.id ?? null,
    refreshVault: refreshVaultCore,
    logActivity,
    setError,
  })

  const {
    exportProfiles,
    exportResult,
    exportHistory,
    isExporting,
    exportWithProfile,
    cancelExport,
  } = useWorkspaceExport({
    vaultId: vault?.id ?? null,
    activePath: editor.activePath,
    draftMarkdown: editor.draftMarkdown,
    vaultConfig,
    pluginExportProfiles,
    logActivity,
    setError,
    refreshGit,
  })

  useEffect(() => {
    exportProfilesRef.current = exportProfiles
  }, [exportProfiles])

  const {
    activePath,
    activeNote,
    externalChangeConflict,
    openNote,
    reloadActiveNoteFromDisk,
    keepEditingAfterExternalChange,
    resetNoteNavigation,
    isEditorPersistenceSuspended,
    restoreEditorSession,
    prepareForVaultReplacement,
    finishVaultReplacement,
    abortVaultReplacement,
  } = editor

  const fixVaultLint = useCallback(async () => {
    if (!vault) return null
    setIsFixingVaultLint(true)
    try {
      const output = await vaultLintFix(vault.id)
      await refreshVaultCore()
      if (activePathRef.current && output.fixed_paths.includes(activePathRef.current)) {
        await openNote(activePathRef.current)
      }
      logActivity(
        'info',
        output.files_fixed > 0
          ? `Fixed vault lint in ${output.files_fixed} file${output.files_fixed === 1 ? '' : 's'}`
          : 'No fixable vault lint issues remained',
        `${output.edits_applied} edit${output.edits_applied === 1 ? '' : 's'} applied`,
      )
      return output
    } catch (caught) {
      logActivity('error', 'Vault lint fix failed', caught instanceof Error ? caught.message : String(caught))
      return null
    } finally {
      setIsFixingVaultLint(false)
    }
  }, [logActivity, openNote, refreshVaultCore, vault])

  const refreshVault = useCallback(async () => {
    await refreshVaultCore()
    await refreshGit()
  }, [refreshGit, refreshVaultCore])

  const rebuildIndexWithGit = useCallback(async () => {
    await rebuildIndex()
    await refreshGit()
  }, [rebuildIndex, refreshGit])

  useEffect(() => {
    const handleRestoreStarting = (event: Event) => {
      waitOnLifecycleEvent(event, prepareForVaultReplacement)
    }
    const handleRestoreAborted = (event: Event) => {
      waitOnLifecycleEvent(event, abortVaultReplacement)
    }
    const handleFilesRestored = (event: Event) => {
      waitOnLifecycleEvent(event, async () => {
        await finishVaultReplacement()
        await Promise.all([refreshVaultConfig(), refreshVaultSnippets()])
      })
    }
    const handleVaultRestored = (event: Event) => {
      const detail = (event as CustomEvent<VaultLifecycleEventDetail>).detail
      waitOnLifecycleEvent(event, async () => {
        if (detail?.indexReady !== false) {
          await refreshVault()
          const path = activePathRef.current
          if (path) await loadBacklinks(path)
          if (searchQuery.trim()) await runSearch(searchQuery)
          return
        }
        // The filesystem is authoritative after restore, but the derived index
        // is explicitly stale. Never repopulate index-backed UI from old data.
        setNoteSummaries([])
        setBacklinks([])
        setHealthDiagnostics(null)
        clearSearch()
        await Promise.all([
          refreshVaultEntries(),
          refreshGit(),
          refreshVaultConfig(),
          refreshVaultSnippets(),
        ])
        setError('Vault restored, but the search index could not rebuild. Rebuild the index before relying on search, backlinks, graph, or health summaries.')
      })
    }
    window.addEventListener('scriptor:vault-restore-starting', handleRestoreStarting)
    window.addEventListener('scriptor:vault-restore-aborted', handleRestoreAborted)
    window.addEventListener('scriptor:vault-files-restored', handleFilesRestored)
    window.addEventListener('scriptor:vault-restored', handleVaultRestored)
    return () => {
      window.removeEventListener('scriptor:vault-restore-starting', handleRestoreStarting)
      window.removeEventListener('scriptor:vault-restore-aborted', handleRestoreAborted)
      window.removeEventListener('scriptor:vault-files-restored', handleFilesRestored)
      window.removeEventListener('scriptor:vault-restored', handleVaultRestored)
    }
  }, [abortVaultReplacement, clearSearch, finishVaultReplacement, loadBacklinks, prepareForVaultReplacement, refreshGit, refreshVault, refreshVaultConfig, refreshVaultEntries, refreshVaultSnippets, runSearch, searchQuery, setBacklinks, setHealthDiagnostics])

  const rename = useWorkspaceRename({ vaultId: vault?.id ?? null, activePath, setError, logActivity, refreshVault, openNote, loadGraph, flushAllPendingSaves: editor.flushAllPendingSaves, runNoteMutation: editor.runNoteMutation })

  useWorkspaceFilesystemSync({
    vault,
    activePathRef,
    checkExternalChangesRef,
    applyFilesystemChangesRef,
    refreshGit,
    rebuildIndex: rebuildIndexWithGit,
    vaultRefreshTimer,
    hibernated: hibernateWatcher,
    hibernateGit,
  })

  useEffect(() => {
    entriesRef.current = entries
  }, [entries])

  useEffect(() => {
    applyFilesystemChangesRef.current = applyFilesystemChanges
  }, [applyFilesystemChanges])

  useEffect(() => {
    loadGraphRef.current = loadGraph
  }, [loadGraph])

  const openVaultAt = useCallback(
    async (rootPath: string): Promise<{ status: 'opened' | 'failed' | 'cancelled'; isCurrent: () => boolean }> => {
      const requestId = ++vaultOpenRequestIdRef.current
      const isCurrent = () => requestId === vaultOpenRequestIdRef.current
      const cancelled = { status: 'cancelled' as const, isCurrent }
      if (isEditorPersistenceSuspended()) {
        setError('Cannot switch vaults while a restore result is unknown. Copy unsaved edits outside Scriptor, then close and restart the application before opening another vault.')
        return cancelled
      }
      if (!await prepareVaultSwitch() || !isCurrent()) return cancelled
      const saved = await resetNoteNavigation()
      if (!isCurrent()) return cancelled
      if (!saved) {
        setStatus(vault ? 'ready' : 'idle')
        return cancelled
      }

      setStatus('opening')
      setError(null)
      clearSearch()

      try {
        const opened = await vaultOpen(rootPath)
        if (!isCurrent()) return cancelled
        setVault(opened.vault)
        onVaultChanged?.(opened.vault.id)
        setStatus('indexing')

        void indexerListNoteSummaries()
          .then((summaries) => {
            if (requestId !== vaultOpenRequestIdRef.current) return
            setNoteSummaries(summaries)
            if (summaries.length > 0) setSections(buildVaultSectionsFromSummaries(summaries))
          })
          .catch(() => {})

        const [scanned, summary, savedSession] = await Promise.all([
          vaultScan(),
          indexerRebuild(),
          vaultReadWorkspaceSession().catch(() => null),
        ])
        if (!isCurrent()) return cancelled

        entriesRefreshSequence.current += 1
        summaryRefreshSequence.current += 1
        snippetsRefreshSequence.current += 1
        setEntries(scanned)
        setSections(buildVaultSections(scanned))
        setRebuild(summary)
        setHealth(summary.health)
        setHealthDiagnostics(null)

        // Do not advertise an interactive workspace until its editor session is
        // restored. A user action after "ready" must never be overwritten by a
        // later startup tab restore.
        if (savedSession?.open_tabs?.length) {
          if (!isCurrent()) return cancelled
          onSessionLayoutRestore?.({
            collapsedFolders: savedSession.collapsed_folders ?? {},
            sidebarView: savedSession.sidebar_view === 'inbox' ? 'inbox' : 'vault',
          })
          await restoreEditorSession(
            savedSession.open_tabs.map((tab) => ({ path: tab.path, pinned: tab.pinned })),
            savedSession.active_path ?? null,
            () => requestId === vaultOpenRequestIdRef.current,
          )
        } else {
          if (!isCurrent()) return cancelled
          const firstNote = scanned.find((entry) => entry.kind === 'note')
          if (firstNote) await openNote(firstNote.path, () => requestId === vaultOpenRequestIdRef.current)
        }
        if (!isCurrent()) return cancelled
        setStatus('ready')
        void Promise.all([
          refreshHealth(opened.vault),
          refreshGit(opened.vault.id),
          refreshVaultConfig(opened.vault),
          refreshVaultSnippets(opened.vault),
          refreshNoteSummaries(opened.vault),
        ]).catch((err) => {
          if (requestId === vaultOpenRequestIdRef.current) console.error('Failed to load background vault services:', err)
        })
        try {
          const persisted = await vaultReadActivityLog(100)
          if (!isCurrent()) return cancelled
          if (persisted.length > 0) {
            setActivityLog(persisted.map((row) => ({
              id: row.id,
              ts: row.ts,
              kind: row.kind as ActivityEntry['kind'],
              message: row.message,
              detail: row.detail ?? undefined,
            })))
          }
        } catch {
          // activity log is optional until first write
        }
        if (!isCurrent()) return cancelled
        logActivity('success', `Opened vault ${opened.vault.name}`, rootPath)
        return { status: 'opened', isCurrent }
      } catch (caught) {
        if (!isCurrent()) return cancelled
        setStatus('error')
        const message = caught instanceof Error ? caught.message : String(caught)
        setError(message)
        logActivity('error', 'Failed to open vault', message)
        return { status: 'failed', isCurrent }
      }
    },
    [clearSearch, logActivity, onSessionLayoutRestore, onVaultChanged, openNote, refreshGit, refreshHealth, refreshNoteSummaries, refreshVaultConfig, refreshVaultSnippets, resetNoteNavigation, restoreEditorSession, isEditorPersistenceSuspended, setHealth, setHealthDiagnostics, setRebuild, vault],
  )

  const { inboxNotes, noteTypes, templatePaths } = useWorkspaceKnowledge(noteSummaries, entries, vaultConfig)

  const notes = useWorkspaceNoteFactory({
    getVaultGeneration,
    vault,
    vaultConfig,
    activePath,
    sidebarView,
    setSidebarView,
    inboxNotes,
    noteTypes,
    setError,
    logActivity,
    refreshVaultCore,
    refreshNoteSummaries,
    openNote,
    syncActiveNoteContent: editor.syncActiveNoteContent,
  })

  const chooseVaultFolder = useCallback(async () => {
    const folder = await pickVaultFolder()
    if (folder) await openVaultAt(folder)
  }, [openVaultAt])

  const openWikilinkTarget = useCallback(async (target: string, navigate: (path: string) => Promise<boolean> = openNote) => {
    const normalized = target.trim()
    try {
      const resolution = await indexerResolveWikilink(normalized)
      if (resolution.kind === 'resolved' && resolution.path) {
        await navigate(resolution.path)
        return
      }
      if (resolution.kind === 'ambiguous') {
        setError(`Ambiguous wikilink "${normalized}" (${resolution.candidates.length} matches)`)
        logActivity('error', 'Ambiguous wikilink', normalized)
        return
      }
    } catch {
      // Fall through to client-side scan when native bridge is unavailable.
    }

    const match = entries.find((entry) => entry.kind === 'note' && (
      entry.path === normalized ||
      entry.path === `${normalized}.md` ||
      entry.path.endsWith(`/${normalized}.md`) ||
      entry.path.split('/').at(-1)?.replace(/\.md$/i, '') === normalized
    ))

    if (!match) {
      setError(`Could not resolve wikilink: ${normalized}`)
      logActivity('error', 'Unresolved wikilink', normalized)
      return
    }
    await navigate(match.path)
  }, [entries, logActivity, openNote])

  const commitActiveNote = useCallback(async () => {
    if (!activePath) {
      setError('Open a note before committing.')
      return
    }
    await commitFiles([activePath], `Update ${activeNote?.metadata.title ?? activePath}`)
  }, [activeNote, activePath, commitFiles])

  const graphProgress = useMemo(() => {
    if (!rebuild || noteCount === 0) return 0
    const indexed = rebuild.indexed_notes + rebuild.skipped_notes
    return Math.min(100, Math.round((indexed / noteCount) * 100))
  }, [noteCount, rebuild])

  const visibleSections = useMemo(
    () => filterVaultSections(sections, searchQuery, searchResults),
    [searchQuery, searchResults, sections],
  )

  const problemCount = useMemo(() => {
    const vaultIssues = healthDiagnostics?.issues.length ?? 0
    const gitConflicts = gitStatusState?.conflicted_files.length ?? 0
    const externalChanges = externalChangeConflict ? 1 : 0
    return vaultIssues + gitConflicts + externalChanges
  }, [externalChangeConflict, gitStatusState, healthDiagnostics])

  const {
    resetNoteNavigation: _resetNoteNavigation,
    syncActiveNoteContent: _sync,
    prepareForVaultReplacement: _prepareForVaultReplacement,
    finishVaultReplacement: _finishVaultReplacement,
    abortVaultReplacement: _abortVaultReplacement,
    ...editorSurface
  } = editor

  return {
    backup,
    status,
    error,
    vault,
    sections: visibleSections,
    entries,
    health,
    healthDiagnostics,
    problemCount,
    rebuild,
    lastRebuildMs,
    noteCount,
    graphProgress,
    ...editorSurface,
    snippetCatalog,
    backlinks,
    graph,
    ...rename,
    gitStatus: gitStatusState,
    gitStatusError,
    isGitStatusLoading,
    exportResult,
    exportHistory,
    isExporting,
    isGitBusy,
    exportProfiles,
    searchQuery,
    searchResults,
    isSearching,
    searchError,
    runSearch,
    activityLog,
    logActivity,
    openVaultAt,
    chooseVaultFolder,
    vaultConfig,
    setVaultConfig,
    reloadActiveNoteFromDisk,
    keepEditingAfterExternalChange,
    refreshVault,
    refreshHealth,
    fixVaultLint,
    isFixingVaultLint,
    rebuildIndex: rebuildIndexWithGit,
    ...notes,
    inboxNotes,
    noteTypes,
    templatePaths,
    noteSummaries,
    sidebarView,
    setSidebarView,
    refreshNoteSummaries,
    openWikilinkTarget,
    setVaultSearchQuery,
    loadGraph,
    exportWithProfile,
    cancelExport,
    commitFiles,
    commitActiveNote,
    pullRemote,
    pushRemote,
    refreshGit,
    refreshVaultConfig,
    refreshVaultSnippets,
  }
}
