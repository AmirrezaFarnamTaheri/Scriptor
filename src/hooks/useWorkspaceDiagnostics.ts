import type { MutableRefObject } from 'react'
import { useCallback, useEffect, useState } from 'react'
import { OperationGuard } from './operation-guard'

import {
  indexerApplyFilesystemChanges,
  indexerBacklinks,
  indexerGraph,
  indexerRebuild,
  vaultHealthDiagnostics,
} from '../bridge/commands'
import type {
  BacklinkHit,
  GraphQueryOutput,
  RebuildSummary,
  VaultDescriptor,
  VaultHealthDiagnostics,
  VaultHealthReport,
} from '../types/vault'
import type { ActivityEntry } from './useActivityLog'

type WorkspaceStatus = 'idle' | 'opening' | 'indexing' | 'ready' | 'error'

interface UseWorkspaceDiagnosticsOptions {
  openedVaultId: MutableRefObject<string | null>
  vault: VaultDescriptor | null
  setStatus: (status: WorkspaceStatus) => void
  setError: (message: string | null) => void
  logActivity: (kind: ActivityEntry['kind'], message: string, detail?: string) => void
  refreshVaultEntries: () => Promise<void>
  entriesRef: MutableRefObject<{ path: string }[]>
  activePathRef: MutableRefObject<string | null>
  searchQuery: string
  runSearch: (query: string) => Promise<void>
}

export function useWorkspaceDiagnostics({
  openedVaultId,
  vault,
  setStatus,
  setError,
  logActivity,
  refreshVaultEntries,
  entriesRef,
  activePathRef,
  searchQuery,
  runSearch,
}: UseWorkspaceDiagnosticsOptions) {
  const [health, setHealth] = useState<VaultHealthReport | null>(null)
  const [healthDiagnostics, setHealthDiagnostics] = useState<VaultHealthDiagnostics | null>(null)
  const [rebuild, setRebuild] = useState<RebuildSummary | null>(null)
  const [lastRebuildMs, setLastRebuildMs] = useState<number | null>(null)
  const [backlinks, setBacklinks] = useState<BacklinkHit[]>([])
  const [graph, setGraph] = useState<GraphQueryOutput | null>(null)
  const [healthGuard] = useState(() => new OperationGuard())
  const [backlinkGuard] = useState(() => new OperationGuard())
  const [graphGuard] = useState(() => new OperationGuard())
  useEffect(() => () => {
    backlinkGuard.invalidate()
    graphGuard.invalidate()
  }, [vault?.id, backlinkGuard, graphGuard])

  const refreshHealth = useCallback(async (vaultOverride?: VaultDescriptor | null) => {
    const ticket = healthGuard.issue()
    const activeVault = vaultOverride ?? vault
    if (!activeVault) {
      setHealth(null)
      setHealthDiagnostics(null)
      return
    }
    try {
      const diagnostics = await vaultHealthDiagnostics(activeVault.id)
      if (!healthGuard.isCurrent(ticket) || openedVaultId.current !== activeVault.id) return
      setHealth(diagnostics.summary)
      setHealthDiagnostics(diagnostics)
    } catch {
      if (!healthGuard.isCurrent(ticket) || openedVaultId.current !== activeVault.id) return
      setHealth(null)
      setHealthDiagnostics(null)
    }
  }, [vault, healthGuard, openedVaultId])

  const loadBacklinks = useCallback(async (path: string, owner = vault?.id) => {
    if (!owner) return
    const ticket = backlinkGuard.issue()
    try {
      const hits = await indexerBacklinks(path, owner)
      if (backlinkGuard.isCurrent(ticket) && activePathRef.current === path) setBacklinks(hits)
    } catch {
      if (backlinkGuard.isCurrent(ticket) && activePathRef.current === path) setBacklinks([])
    }
  }, [activePathRef, backlinkGuard, vault?.id])

  const graphVaultId = vault?.id
  const loadGraph = useCallback(
    async (focusPath?: string | null, options?: { depth?: number; fullVault?: boolean }) => {
      const ticket = graphGuard.issue()
      try {
        const data = await indexerGraph(
          options?.fullVault ? undefined : (focusPath ?? undefined),
          options?.depth ?? 2,
          graphVaultId,
        )
        if (graphGuard.isCurrent(ticket)) setGraph(data)
      } catch (caught) {
        if (!graphGuard.isCurrent(ticket)) return
        setError(caught instanceof Error ? caught.message : String(caught))
        setGraph(null)
      }
    },
    [setError, graphGuard, graphVaultId],
  )

  const rebuildIndex = useCallback(async () => {
    if (!vault) return
    setStatus('indexing')
    setError(null)
    const started = performance.now()
    try {
      const summary = await indexerRebuild(vault.id)
      if (openedVaultId.current !== vault.id) return
      healthGuard.invalidate()
      setLastRebuildMs(Math.round(performance.now() - started))
      setRebuild(summary)
      setHealth(summary.health)
      await refreshVaultEntries()
      logActivity(
        'success',
        'Index rebuilt',
        `${summary.indexed_notes + summary.skipped_notes} notes processed`,
      )
    } catch (caught) {
      if (openedVaultId.current !== vault.id) return
      const message = caught instanceof Error ? caught.message : String(caught)
      setError(message)
      logActivity('error', 'Index rebuild failed', message)
    } finally {
      if (openedVaultId.current === vault.id) setStatus('ready')
    }
  }, [logActivity, refreshVaultEntries, setError, setStatus, vault, openedVaultId, healthGuard])

  const applyFilesystemChanges = useCallback(
    async (paths: string[]) => {
      const unique = [...new Set(paths.filter(Boolean))]
      if (!vault || openedVaultId.current !== vault.id || unique.length === 0) {
        return
      }

      try {
        const summary = await indexerApplyFilesystemChanges(unique, vault.id)
        if (openedVaultId.current !== vault.id) return
        const knownPaths = new Set(entriesRef.current.map((entry) => entry.path))
        const needsScan = summary.removed > 0 || unique.some((path) => !knownPaths.has(path))
        if (needsScan) {
          await refreshVaultEntries()
        }
        if (openedVaultId.current !== vault.id) return
        await refreshHealth()
        if (openedVaultId.current !== vault.id) return
        if (summary.updated > 0 || summary.removed > 0) {
          const active = activePathRef.current
          if (active && unique.includes(active)) {
            void loadBacklinks(active)
            void loadGraph(active)
          }
          if (searchQuery.trim()) {
            await runSearch(searchQuery)
          }
        }
      } catch {
        if (openedVaultId.current === vault.id) await refreshVaultEntries()
      }
    },
    [
      activePathRef,
      entriesRef,
      openedVaultId,
      vault,
      loadBacklinks,
      loadGraph,
      refreshHealth,
      refreshVaultEntries,
      runSearch,
      searchQuery,
    ],
  )

  return {
    health,
    setHealth,
    healthDiagnostics,
    setHealthDiagnostics,
    rebuild,
    setRebuild,
    backlinks,
    setBacklinks,
    graph,
    refreshHealth,
    loadBacklinks,
    loadGraph,
    rebuildIndex,
    applyFilesystemChanges,
    lastRebuildMs,
  }
}
