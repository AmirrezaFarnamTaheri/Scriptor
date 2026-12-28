import { useCallback, useMemo, useRef, useState } from 'react'

import {
  indexerRebuild,
  vaultRenameApply,
  vaultRenameBlockApply,
  vaultRenameBlockDryRun,
  vaultRenameDryRun,
  vaultRenameSectionApply,
  vaultRenameSectionDryRun,
  vaultRenameTagApply,
  vaultRenameTagDryRun,
} from '../bridge/commands'
import type { LinkRewritePreview, RenameNoteDryRunOutput } from '../types/vault'
import type { ActivityEntry } from './useActivityLog'

interface UseWorkspaceRenameOptions {
  remapRenamedNote: (owner: string, from: string, to: string) => void
  vaultId: string | null
  activePath: string | null
  setError: React.Dispatch<React.SetStateAction<string | null>>
  logActivity: (kind: ActivityEntry['kind'], message: string, detail?: string) => void
  refreshVault: () => Promise<void>
  openNote: (path: string, isCurrent?: () => boolean) => Promise<unknown>
  loadGraph: (focusPath?: string | null) => Promise<void>
  flushAllPendingSaves: () => Promise<boolean>
  runNoteMutation: (path: string, mutation: () => Promise<void>) => Promise<boolean>
}

export function useWorkspaceRename({
  remapRenamedNote,
  vaultId,
  activePath,
  setError,
  logActivity,
  refreshVault,
  openNote,
  loadGraph,
  flushAllPendingSaves,
  runNoteMutation,
}: UseWorkspaceRenameOptions) {
  // A new scope also invalidates A → B → A navigation during a dry run.
  const scope = useMemo(() => ({ vaultId, activePath }), [vaultId, activePath])
  const [reviewedNote, setRenamePreview] = useState<{
    scope: typeof scope
    preview: RenameNoteDryRunOutput
  } | null>(null)
  const renamePreview = reviewedNote?.scope === scope ? reviewedNote.preview : null
  const [linkRewritePreview, setLinkRewritePreview] = useState<LinkRewritePreview | null>(null)
  const [isRenaming, setIsRenaming] = useState(false)
  const [isLinkRewriting, setIsLinkRewriting] = useState(false)

  const runRenameMutation = useCallback(async (mutation: () => Promise<void>, movesActiveNote = false) => {
    if (!(await flushAllPendingSaves())) {
      throw new Error('Could not save all pending changes. Rename cancelled; drafts retained.')
    }
    // Rewrites can touch the active note even when a different note, tag,
    // section, or block is being renamed. Use the editor's guarded refresh.
    if (activePath && !movesActiveNote) {
      if (!(await runNoteMutation(activePath, mutation))) {
        throw new Error('The editor is saving. Retry the rename after saving finishes.')
      }
    } else {
      await mutation()
    }
  }, [activePath, flushAllPendingSaves, runNoteMutation])

  const previewGeneration = useRef(0)
  const clearRenamePreview = useCallback(() => {
    previewGeneration.current++
    setRenamePreview(null)
  }, [])

  const previewRename = useCallback(
    async (toPath: string, updateLinks: boolean, fromPath?: string) => {
      const source = fromPath ?? activePath
      if (!source) return
      clearRenamePreview()
      const generation = previewGeneration.current
      try {
        const preview = await vaultRenameDryRun(source, toPath, updateLinks)
        if (generation === previewGeneration.current) setRenamePreview({ scope, preview })
      } catch (error) {
        if (generation === previewGeneration.current) throw error
      }
    },
    [activePath, clearRenamePreview, scope],
  )

  const applyRename = useCallback(
    async (toPath: string, updateLinks: boolean, fromPath?: string) => {
      const source = fromPath ?? activePath
      if (!source) return
      setIsRenaming(true)
      clearRenamePreview()
      setError(null)
      try {
        if (!vaultId) throw new Error('Open the vault before renaming a note.')
        await runRenameMutation(async () => {
          const moved = await vaultRenameApply(source, toPath, updateLinks, undefined, vaultId)
          remapRenamedNote(vaultId, moved.from_path, moved.to_path)
        }, source === activePath)
        const refreshErrors: string[] = []
        const tryRefresh = async (label: string, refresh: () => Promise<unknown>) => {
          try {
            await refresh()
          } catch (caught) {
            const message = caught instanceof Error ? caught.message : String(caught)
            refreshErrors.push(`${label}: ${message}`)
          }
        }
        await tryRefresh('Index', () => indexerRebuild(vaultId))
        await tryRefresh('Vault', refreshVault)
        setRenamePreview(null)
        logActivity('success', 'Note renamed', `${source} -> ${toPath}`)
        if (source === activePath) {
          await tryRefresh('Editor', () => openNote(toPath))
          await tryRefresh('Graph', () => loadGraph(toPath))
        }
        if (refreshErrors.length > 0) {
          const message = `Note renamed, but refresh failed: ${refreshErrors.join('; ')}`
          setError(message)
          logActivity('error', 'Note renamed with refresh errors', message)
        }

      } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught)
        setError(message)
        logActivity('error', 'Rename failed', message)
        throw caught
      } finally {
        setIsRenaming(false)
      }
    },
    [activePath, clearRenamePreview, loadGraph, logActivity, openNote, refreshVault, remapRenamedNote, runRenameMutation, setError, vaultId],
  )

  const refreshAfterRewrite = useCallback(async () => {
    const errors: string[] = []
    const attempt = async (label: string, action: () => Promise<unknown>) => {
      try {
        await action()
      } catch (caught) {
        errors.push(`${label}: ${caught instanceof Error ? caught.message : String(caught)}`)
      }
    }
    await attempt('Index', () => indexerRebuild(vaultId))
    await attempt('Vault', refreshVault)
    if (errors.length > 0) {
      const message = `Items renamed, but refresh failed: ${errors.join('; ')}`
      setError(message)
      logActivity('error', 'Rename completed with refresh errors', message)
    }
  }, [logActivity, refreshVault, setError, vaultId])
  const review = useRef({ generation: 0, key: '' })
  const clearLinkRewritePreview = useCallback(() => {
    review.current = { generation: review.current.generation + 1, key: '' }
    setLinkRewritePreview(null)
  }, [])

  const previewRewrite = useCallback(async (args: unknown[], request: () => Promise<LinkRewritePreview>) => {
    clearLinkRewritePreview()
    const ticket = review.current
    const preview = await request()
    if (ticket !== review.current) return
    ticket.key = JSON.stringify([vaultId, ...args])
    setLinkRewritePreview(preview)
  }, [clearLinkRewritePreview, vaultId])

  const consumePreview = useCallback((...args: unknown[]) => {
    if (!vaultId || review.current.key !== JSON.stringify([vaultId, ...args])) {
      throw new Error('Preview the current rewrite before applying it.')
    }
    clearLinkRewritePreview()
  }, [clearLinkRewritePreview, vaultId])

  const previewTagRename = useCallback(async (oldTag: string, newTag: string) => {
    await previewRewrite(['tag', oldTag, newTag], () => vaultRenameTagDryRun(oldTag, newTag))
  }, [previewRewrite])

  const applyTagRename = useCallback(
    async (oldTag: string, newTag: string) => {
      consumePreview('tag', oldTag, newTag)
      setIsLinkRewriting(true)
      setError(null)
      try {
        let edits = 0
        await runRenameMutation(async () => { edits = (await vaultRenameTagApply(oldTag, newTag)).edits })
        await refreshAfterRewrite()

        logActivity('success', 'Tag renamed', `#${oldTag} -> #${newTag} (${edits} edits)`)
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught)
        setError(message)
        logActivity('error', 'Tag rename failed', message)
        throw caught
      } finally {
        setIsLinkRewriting(false)
      }
    },
    [consumePreview, logActivity, refreshAfterRewrite, runRenameMutation, setError],
  )

  const previewSectionRename = useCallback(
    async (notePath: string, oldSection: string, newSection: string, updateHeading: boolean) => {
      await previewRewrite(['section', notePath, oldSection, newSection, updateHeading], () => vaultRenameSectionDryRun(notePath, oldSection, newSection, updateHeading))
    },
    [previewRewrite],
  )

  const applySectionRename = useCallback(
    async (notePath: string, oldSection: string, newSection: string, updateHeading: boolean) => {
      consumePreview('section', notePath, oldSection, newSection, updateHeading)
      setIsLinkRewriting(true)
      setError(null)
      try {
        let edits = 0
        await runRenameMutation(async () => { edits = (await vaultRenameSectionApply(notePath, oldSection, newSection, updateHeading)).edits })
        await refreshAfterRewrite()

        logActivity(
          'success',
          'Section renamed',
          `${oldSection} -> ${newSection} (${edits} edits)`,
        )
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught)
        setError(message)
        logActivity('error', 'Section rename failed', message)
        throw caught
      } finally {
        setIsLinkRewriting(false)
      }
    },
    [consumePreview, logActivity, refreshAfterRewrite, runRenameMutation, setError],
  )

  const previewBlockRename = useCallback(
    async (notePath: string, oldBlock: string, newBlock: string, updateAnchor: boolean) => {
      await previewRewrite(['block', notePath, oldBlock, newBlock, updateAnchor], () => vaultRenameBlockDryRun(notePath, oldBlock, newBlock, updateAnchor))
    },
    [previewRewrite],
  )

  const applyBlockRename = useCallback(
    async (notePath: string, oldBlock: string, newBlock: string, updateAnchor: boolean) => {
      consumePreview('block', notePath, oldBlock, newBlock, updateAnchor)
      setIsLinkRewriting(true)
      setError(null)
      try {
        let edits = 0
        await runRenameMutation(async () => { edits = (await vaultRenameBlockApply(notePath, oldBlock, newBlock, updateAnchor)).edits })
        await refreshAfterRewrite()

        logActivity('success', 'Block renamed', `${oldBlock} -> ${newBlock} (${edits} edits)`)
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught)
        setError(message)
        logActivity('error', 'Block rename failed', message)
        throw caught
      } finally {
        setIsLinkRewriting(false)
      }
    },
    [consumePreview, logActivity, refreshAfterRewrite, runRenameMutation, setError],
  )

  return {
    renamePreview,
    linkRewritePreview,
    isRenaming,
    isLinkRewriting,
    previewRename,
    applyRename,
    previewTagRename,
    applyTagRename,
    previewSectionRename,
    applySectionRename,
    previewBlockRename,
    applyBlockRename,
    clearRenamePreview,
    clearLinkRewritePreview,
  }
}
