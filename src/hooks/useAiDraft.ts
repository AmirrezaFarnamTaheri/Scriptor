import { useCallback, useLayoutEffect, useRef } from 'react'
import { requestAiDraft } from '../lib/aiDraft'
import type { useAiProvider } from './useAiProvider'
import type { useMcpRuntime } from './useMcpRuntime'
import type { useTextPrompt } from './useTextPrompt'
import type { useVaultWorkspace } from './useVaultWorkspace'

export function useAiDraft(
  workspace: ReturnType<typeof useVaultWorkspace>,
  ai: ReturnType<typeof useAiProvider>,
  mcp: ReturnType<typeof useMcpRuntime>,
  prompt: ReturnType<typeof useTextPrompt>['promptText'],
  showToast: (message: string) => void,
  openPanel: (open: boolean) => void,
) {
  const { activePath: path, draftMarkdown: markdown } = workspace
  const vaultId = workspace.vault?.id
  const hash = workspace.activeNote?.metadata.content_hash
  const { enabled, endpoint, model, proposeDraftFromPrompt: send } = ai
  const { mode, proposeDraftForActiveNote: propose } = mcp
  const revision = useRef(0)
  const pending = useRef(false)
  useLayoutEffect(() => () => { revision.current++ }, [path, vaultId, hash, markdown, mode, enabled, endpoint, model])

  const generate = useCallback(async () => {
    if (!path || !vaultId || !enabled || pending.current) return
    const owner = revision.current
    const current = () => revision.current === owner
    pending.current = true
    try {
      const proposed = await requestAiDraft({ mode, path, markdown, endpoint, model, current, prompt, send, propose })
      if (proposed && current()) openPanel(true)
    } catch (reason) {
      showToast(reason instanceof Error ? reason.message : 'Assistant draft failed.')
    } finally {
      pending.current = false
    }
  }, [path, vaultId, enabled, mode, markdown, endpoint, model, prompt, send, propose, openPanel, showToast])
  return enabled && path && vaultId ? generate : undefined
}
