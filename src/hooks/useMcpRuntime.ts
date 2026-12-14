import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { McpMode, McpToolDescriptor } from '@scriptor/core'
import type { CommandResult } from '@scriptor/core'
import type { McpToolContribution } from '@scriptor/core/contracts/plugin'
import { DEFAULT_EXPORT_PROFILES, mergePluginExportProfiles } from '@scriptor/export'
import { renderMarkdownPipeline } from '@scriptor/renderer'
import { McpRuntime, permittedPluginTools, nextMcpMode, type DraftPatch, type McpVaultContext } from '@scriptor/mcp'
import type { ExportProfileContribution } from '@scriptor/core/contracts/plugin'

import {
  dispatchPluginCommandIdAsMcpResult,
  type PluginCommandRuntime,
} from '../lib/pluginCommandDispatch'
import { loadAgentAccessMode, saveAgentAccessMode } from '../bridge/plugin'

import {
  indexerBacklinks,
  indexerGraph,
  indexerListDeadEnds,
  indexerListOrphans,
  indexerListTags,
  indexerListUnresolvedTargets,
  indexerNotesForTag,
  indexerSearch,
  indexerTraverseGraph,
  vaultDeleteNote,
  vaultHealthDiagnostics,
  vaultReadNote,
  vaultRenameApply,
  vaultSaveNote,
} from '../bridge/commands'

export function useMcpRuntime(
  vaultOpen: boolean,
  vaultId: string | undefined,
  activePath: string | null,
  activeContentHash: string | null,
  pluginExportProfiles: ExportProfileContribution[] = [],
  pluginMcpTools: McpToolContribution[] = [],
  pluginCommandRuntime?: PluginCommandRuntime,
  canExecutePluginCommand?: (
    pluginId: string,
    permission: import('@scriptor/core/contracts/plugin').PluginPermission['permission'],
  ) => boolean,
) {
  // Never reuse another vault's permissions during the asynchronous handoff.
  const [access, setAccess] = useState<{ vaultId: string | undefined; mode: McpMode }>({ vaultId, mode: 'off' })
  if (access.vaultId !== vaultId) setAccess({ vaultId, mode: 'off' })
  const mode = vaultOpen && access.vaultId === vaultId ? access.mode : 'off'
  const [lastResult, setLastResult] = useState<CommandResult | null>(null)
  const [snapshot, setSnapshot] = useState(0)
  const revision = useRef(0)
  const pending = useRef(Promise.resolve())

  const reportAccessFailure = useCallback((error: unknown) => {
    setAccess({ vaultId, mode: 'off' })
    setLastResult({
      ok: false,
      requestId: crypto.randomUUID(),
      error: {
        code: 'mcp.config_save_failed',
        message: error instanceof Error ? error.message : 'Could not load or save agent access',
        recoverable: true,
      },
    })
    setSnapshot(value => value + 1)
  }, [vaultId])

  useEffect(() => {
    const request = ++revision.current
    if (!vaultOpen || !vaultId) return
    pending.current = pending.current.then(async () => {
      if (request !== revision.current) return
      const saved = await loadAgentAccessMode(vaultId)
      if (request === revision.current) setAccess({ vaultId, mode: saved })
    }).catch(error => {
      if (request === revision.current) reportAccessFailure(error)
    })
    return () => { revision.current += 1 }
  }, [vaultId, vaultOpen, reportAccessFailure])

  const exportProfiles = useMemo(
    () => mergePluginExportProfiles(DEFAULT_EXPORT_PROFILES, pluginExportProfiles),
    [pluginExportProfiles],
  )

  const setMode = useCallback((nextMode: McpMode) => {
    if (!vaultOpen || !vaultId) return
    const request = ++revision.current
    // Revoke immediately. Publish a grant only after its native write succeeds.
    setAccess({ vaultId, mode: 'off' })
    pending.current = pending.current.then(async () => {
      if (request !== revision.current && nextMode !== 'off') return
      await saveAgentAccessMode(nextMode, vaultId)
      if (request === revision.current) setAccess({ vaultId, mode: nextMode })
    }).catch(error => {
      if (request === revision.current) reportAccessFailure(error)
    })
  }, [vaultId, vaultOpen, reportAccessFailure])

  const resetPermissions = useCallback(() => {
    setMode('off')
  }, [setMode])

  const context = useMemo<McpVaultContext | null>(() => {
    if (!vaultOpen || !vaultId || mode === 'off') return null
    return {
      vaultId,
      search: (query, limit) => indexerSearch(query, limit ?? 25, vaultId),
      readNote: (path) => vaultReadNote(path, vaultId),
      backlinks: (path) => indexerBacklinks(path, vaultId),
      brokenLinks: async () => {
        const diagnostics = await vaultHealthDiagnostics(vaultId)
        return diagnostics.issues.filter((issue) => issue.kind === 'broken_link')
      },
      listTags: () => indexerListTags(vaultId),
      notesForTag: (tag, limit) => indexerNotesForTag(tag.replace(/^#/, ''), vaultId).then((notes) =>
        limit && limit > 0 ? notes.slice(0, limit) : notes,
      ),
      exportGraph: (focusPath, depth) => indexerGraph(focusPath, depth ?? 1, vaultId),
      traverseGraph: (focusPath, depth) => indexerTraverseGraph(focusPath, depth ?? 2, vaultId),
      listOrphans: () => indexerListOrphans(vaultId),
      listDeadEnds: () => indexerListDeadEnds(vaultId),
      listUnresolvedTargets: () => indexerListUnresolvedTargets(vaultId),
      exportProfiles: async () => exportProfiles,
      saveNote: (path, markdown, expectedContentHash) =>
        vaultSaveNote(path, markdown, expectedContentHash, undefined, vaultId),
      renameNote: (from, to, updateLinks, expectedSourceHash) =>
        vaultRenameApply(from, to, updateLinks ?? true, expectedSourceHash, vaultId),
      deleteNote: (path, expectedContentHash) => vaultDeleteNote(path, expectedContentHash, vaultId),
      renderMarkdown: async (markdown, theme) => {
        const themeId = theme === 'grace' ? 'grace' : 'default'
        const publishPack = await import('@scriptor/plugin-publish-pack')
        const html = await publishPack.renderMarkdownForPublish(markdown, {
          render: (body) => renderMarkdownPipeline(body),
        })
        return publishPack.prepareWeChatHtml(html, publishPack.getPublishThemeCss(themeId))
      },
    }
  }, [exportProfiles, mode, vaultId, vaultOpen])

  // Remount only at the vault boundary. Drafts and audit belong to one vault.
  const [owner, setOwner] = useState(() => ({ vaultId, runtime: new McpRuntime(mode, context) }))
  if (owner.vaultId !== vaultId) {
    setOwner({ vaultId, runtime: new McpRuntime('off', null) })
    setLastResult(null)
  }
  const runtime = owner.runtime

  useLayoutEffect(() => {
    runtime.setMode(mode)
    runtime.setContext(context)
  }, [context, mode, runtime])

  const cycleMode = useCallback(() => {
    setMode(nextMcpMode(mode))
  }, [mode, setMode])

  const bump = useCallback(() => {
    setSnapshot((value) => value + 1)
  }, [])

  const pluginTools = useMemo(() => permittedPluginTools(mode, pluginMcpTools,
    (id, permission) => !!pluginCommandRuntime && !!canExecutePluginCommand?.(id, permission)),
    [mode, pluginMcpTools, pluginCommandRuntime, canExecutePluginCommand])

  const invokeTool = useCallback(
    async (toolName: string, input: unknown) => {
      const request = revision.current
      const pluginTool = pluginTools.get(toolName)
      if (pluginTool && pluginCommandRuntime) {
        if (
          runtime.getMode() !== mode ||
          !pluginTool.pluginId ||
          !pluginTool.permission ||
          !canExecutePluginCommand?.(pluginTool.pluginId, pluginTool.permission)
        ) {
          const denied: CommandResult = {
            ok: false,
            requestId: crypto.randomUUID(),
            error: {
              code: 'mcp.plugin_permission_denied',
              message: `Plugin tool ${pluginTool.name} is not authorized for the active vault`,
              recoverable: true,
            },
          }
          setLastResult(denied)
          bump()
          return denied
        }
        const notePath =
          typeof (input as { path?: string })?.path === 'string'
            ? (input as { path: string }).path
            : activePath
        const pluginResult = await dispatchPluginCommandIdAsMcpResult(
          pluginTool.commandId,
          pluginCommandRuntime,
          { notePath, input },
        )
        if (request === revision.current) setLastResult(pluginResult)
        bump()
        return pluginResult
      }

      const result = await runtime.invoke(toolName, input)
      if (request === revision.current) setLastResult(result)
      bump()
      return result
    },
    [activePath, bump, canExecutePluginCommand, pluginCommandRuntime, pluginTools, runtime, mode],
  )

  const approveDraft = useCallback(
    async (patchId: string) => {
      const request = revision.current
      const result = await runtime.approveDraft(patchId)
      if (request === revision.current) setLastResult(result)
      bump()
      return result
    },
    [bump, runtime],
  )

  const rejectDraft = useCallback(
    (patchId: string) => {
      const rejected = runtime.rejectDraft(patchId)
      bump()
      return rejected
    },
    [bump, runtime],
  )

  const proposeDraftForActiveNote = useCallback(
    async (proposedMarkdown: string, summary: string) => {
      if (!activePath) return null
      return invokeTool('mcp.proposePatch', {
        path: activePath,
        proposedMarkdown,
        summary,
        baseContentHash: activeContentHash ?? undefined,
      })
    },
    [activeContentHash, activePath, invokeTool],
  )

  const tools = useMemo<McpToolDescriptor[]>(() => [
    ...runtime.listTools(mode, context),
    ...Array.from(pluginTools.values(), tool => ({
      name: tool.name,
      description: tool.label,
      modeRequired: tool.modeRequired,
      commandId: tool.commandId,
      inputSchema: { type: 'object' as const, properties: {}, additionalProperties: true },
    })),
  ], [runtime, mode, context, pluginTools])
  const audit = useMemo(() => runtime.listAudit(), [runtime, snapshot]) // eslint-disable-line react-hooks/exhaustive-deps
  const drafts = useMemo(() => context ? runtime.listDrafts(context.vaultId) : [], [runtime, snapshot, context]) // eslint-disable-line react-hooks/exhaustive-deps

  return {
    mode,
    setMode,
    cycleMode,
    resetPermissions,
    tools,
    audit,
    drafts: drafts as DraftPatch[],
    lastResult,
    invokeTool,
    approveDraft,
    rejectDraft,
    proposeDraftForActiveNote,
    snapshot,
  }
}
