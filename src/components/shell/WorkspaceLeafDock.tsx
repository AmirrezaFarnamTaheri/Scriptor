import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { PluginWorkspaceRoute } from '@scriptor/plugin-api'
import type { useWorkspaceComposition } from '../../hooks/useWorkspaceComposition'
import type { useVaultWorkspace } from '../../hooks/useVaultWorkspace'
import type { usePluginRegistry } from '../../hooks/usePluginRegistry'
import { WorkspaceLeafTabs } from './WorkspaceLeafTabs'
import { WorkspaceShortcutBar } from './WorkspaceShortcutBar'
import { WorkspaceHeaderActionsContext } from './WorkspaceHeaderActionsContext'
import { ReviewFeatureWorkspaces } from '../app/ReviewFeatureWorkspaces'
import { SourceFileWorkspace } from '../app/SourceFileWorkspace'
import { WorkspaceEmbeddedPanel } from '../../context/WorkspacePanelContext'
import { WorkspaceLeafLifecycleProvider } from '../../context/WorkspaceLeafLifecycle'
import { WorkspaceNotePreview } from './WorkspaceNotePreview'
import type { ReviewFeature } from '../../hooks/useReviewFeatureWorkspaces'
import type { WorkspaceLeafReference } from '../../lib/workspaceLeaves'
import { useI18n } from '../../lib/i18n'
import { workspaceCopy, workspaceTransitionCopy } from '../../lib/workspaceCopy'
import './workspace-leaf-dock.css'

const featureIds: Record<string, ReviewFeature> = { 'open-drive-collaboration': 'collaboration', 'open-diagram-studio': 'diagram', 'open-runtime-console': 'runtime', 'open-semantic-inspector': 'semantic', 'open-asset-deck': 'assets', 'open-publishing-studio': 'publishing', 'open-database-studio': 'database', 'open-capture-reviewer': 'capture' }
interface Props {
  composition: ReturnType<typeof useWorkspaceComposition>
  workspace: ReturnType<typeof useVaultWorkspace>
  plugins: ReturnType<typeof usePluginRegistry>
  children: ReactNode
  onPinnedDraft?: (element: HTMLElement | null) => void
  onOpenAsset(path: string): void
  onNavigate(route: PluginWorkspaceRoute): void | Promise<void>
  onPluginCommand(pluginId: string, commandId: string): Promise<void>
}
export function WorkspaceLeafDock({ onPinnedDraft, composition: dock, workspace, plugins, children, onOpenAsset, onNavigate, onPluginCommand }: Props) {
  const id = useId()
  const { locale } = useI18n()
  const copy = workspaceCopy(locale)
  const primary = dock.leafForGroup('primary')
  const secondary = dock.leafForGroup('secondary')
  const revealed = dock.state.leaves.find(leaf => leaf.id === dock.revealed)
  const visible = (leafId: string, group: 'primary' | 'secondary') => (revealed?.group === group ? revealed.id : group === 'primary' ? primary?.id : secondary?.id) === leafId
  // The vault's editor session can restore a note before the leaf layout is hydrated.
  // When that exact note is already open, render the editor instead of an inert prompt.
  const writing = !primary || (primary.reference.kind === 'note' &&
    (dock.visited.has(primary.id) || workspace.activePath === primary.reference.path)) ||
    (primary.reference.kind === 'feature' && primary.reference.id === 'editor')
  const writingVisible = writing && !(revealed?.group === 'primary' && revealed.reference.kind !== 'note')
  const vaultId = workspace.vault?.id
  const focusedGroup = revealed?.group ?? dock.activeLeaf?.group ?? 'primary'
  const wideSecondary = Boolean(secondary && (secondary.reference.kind === 'source' || secondary.reference.kind === 'plugin' || (secondary.reference.kind === 'feature' && ['source-editor', 'open-drive-collaboration', 'open-runtime-console', 'open-database-studio', 'open-publishing-studio', 'open-capture-reviewer'].includes(secondary.reference.id))))
  const shell = useRef<HTMLElement>(null)
  const [constrained, setConstrained] = useState(false)
  useLayoutEffect(() => {
    if (!secondary || !shell.current) return
    const observer = new ResizeObserver(([entry]) => setConstrained(entry.contentRect.width < 980))
    observer.observe(shell.current)
    return () => observer.disconnect()
  }, [secondary])
  const focusTool = secondary && secondary.reference.kind !== 'note' && constrained
  const focusedWideWorkspace = (wideSecondary || focusTool) && focusedGroup === 'secondary'
  // The editor owns tabs for opened notes. Saved but unopened note references
  // still need a way to activate their inert restoration prompts.
  const primaryHasTools = dock.state.leaves.some(leaf =>
    leaf.group === 'primary' && leaf.reference.kind !== 'note' &&
    !(leaf.reference.kind === 'feature' && leaf.reference.id === 'editor'))
  const visiblePrimaryLeaf = (ref: WorkspaceLeafReference) =>
    ref.kind === 'note'
      ? !workspace.openTabs.some(tab => tab.path === ref.path)
      : !(ref.kind === 'feature' && ref.id === 'editor') || primaryHasTools
  const hasPrimaryLeafTabs = dock.state.leaves.some(leaf => leaf.group === 'primary' && visiblePrimaryLeaf(leaf.reference))
  const workspaceActions = vaultId ? <WorkspaceShortcutBar locale={locale} preferences={dock.shortcuts.preferences} open={dock.shortcuts.open}
      onOpen={dock.shortcuts.show} onClose={dock.shortcuts.close} onSave={dock.shortcuts.save}
      catalog={[
        { id: 'writing', label: copy.writing, run: () => { void dock.open({ kind: 'feature', id: 'editor' }, 'primary') } },
        { id: 'source', label: copy.source, run: () => dock.openSource(null) },
        { id: 'preview', label: copy.preview, disabled: !workspace.activePath, run: () => { if (workspace.activePath) void dock.openPreview(workspace.activePath) } },
        ...dock.commands.map(command => ({ id: command.id, label: command.label, run: () => { void command.run() } })),
      ]} compact /> : null
  return <section ref={shell} className={`editor-panel workspace-leaf-dock${secondary ? ' has-side' : ''} focus-${focusedGroup}${focusedWideWorkspace ? ' is-focused-workspace' : ''}${focusTool ? ' is-constrained-tool' : ''}`} aria-label={copy.navigation}>
    {!writingVisible ? workspaceActions : null}
    {focusedWideWorkspace ? <div className="workspace-focus-toolbar"><button type="button" className="toolbar-button" onClick={() => { if (primary) void dock.select(primary.id); else void dock.open({ kind: 'feature', id: 'editor' }, 'primary') }}>Back to writing</button></div> : null}
    {dock.status !== 'idle' && <p className="workspace-transition-status" role="status">{workspaceTransitionCopy(locale, dock.status === 'pending', dock.reason === 'limit')}</p>}
    <div className="workspace-leaf-grid">
      {(['primary', 'secondary'] as const).map(group => <div key={group} className={`workspace-group-heading ${group}${group === 'primary' && !hasPrimaryLeafTabs ? ' note-only' : ''}`}>
        <WorkspaceLeafTabs state={dock.state} group={group} label={dock.label} onSelect={dock.select} onClose={dock.close} onMove={dock.move} onReorder={dock.reorder} panelId={`${id}-${group}`} pending={dock.status === 'pending'} isVisible={group === 'primary' ? visiblePrimaryLeaf : undefined} />
      </div>)}
      <div className="workspace-writing-leaf" hidden={!writingVisible} id={writing ? `${id}-primary` : undefined}><WorkspaceHeaderActionsContext.Provider value={workspaceActions}>{children}</WorkspaceHeaderActionsContext.Provider></div>
      {dock.state.leaves.filter(leaf => leaf.reference.kind !== 'note' || leaf.group === 'secondary' ||
        (!dock.visited.has(leaf.id) && workspace.activePath !== leaf.reference.path)).map(leaf => {
        const ref = leaf.reference
        if (ref.kind === 'feature' && ref.id === 'editor') return null
        const view = ref.kind === 'plugin' ? plugins.contributions.workspaces.find(view => `${view.pluginId}:${view.id}` === ref.id) ?? null : null
        const active = ref.kind === 'plugin' ? 'plugin' : ref.kind === 'feature' ? featureIds[ref.id] ?? null : null
        return <div key={leaf.id} id={visible(leaf.id, leaf.group) ? `${id}-${leaf.group}` : undefined} className={`workspace-leaf-content ${leaf.group}`} hidden={!visible(leaf.id, leaf.group)} data-leaf-id={leaf.id}>
          {!dock.visited.has(leaf.id) ? <div className="workspace-restore-prompt">
            {ref.kind === 'plugin' && !view ? <p role="status">{copy.unavailable}</p> :
              <button type="button" className="toolbar-button" disabled={dock.status === 'pending'} onClick={() => { void dock.select(leaf.id) }}>
                {dock.refusedSelection === leaf.id ? copy.retry : copy.reopen} <bdi>{dock.label(ref)}</bdi>
              </button>}
          </div> : !vaultId ? null : <WorkspaceLeafLifecycleProvider lifecycle={dock.lifecycle} leafId={leaf.id} onReveal={() => dock.reveal(leaf.id)}><WorkspaceEmbeddedPanel>
            {ref.kind === 'source' || (ref.kind === 'feature' && ref.id === 'source-editor') ? <SourceFileWorkspace selection={{ vaultId, path: ref.kind === 'source' ? ref.path : null }} onClose={() => { void dock.close(leaf.id) }} onSaved={workspace.refreshVault} latexConfig={workspace.vaultConfig.latex} />
              : ref.kind === 'note' ? <WorkspaceNotePreview onPinnedDraft={leaf.group === 'secondary' && visible(leaf.id, leaf.group) ? onPinnedDraft : undefined} key={workspace.activePath === ref.path && workspace.activeNote?.metadata.vault_id === vaultId ? 'live' : 'saved'} path={ref.path} vaultId={vaultId} liveMarkdown={workspace.activePath === ref.path && workspace.activeNote?.metadata.vault_id === vaultId ? workspace.draftMarkdown : undefined} onOpen={() => { void dock.move(leaf.id, 'primary').then(approved => { if (approved) void dock.select(leaf.id) }) }} />
                : ref.kind === 'plugin' && !view ? <p role="alert">{copy.unavailable}</p> : <ReviewFeatureWorkspaces active={active} workspace={{ ...workspace, openNote: dock.openNote }} onClose={() => { void dock.close(leaf.id) }} onOpenAsset={onOpenAsset} pluginWorkspace={view} pluginPolicy={view ? plugins.pluginPolicies[view.pluginId] ?? null : null} onNavigate={async route => { await onNavigate(route); await dock.close(leaf.id) }} onPluginCommand={onPluginCommand} />}
          </WorkspaceEmbeddedPanel></WorkspaceLeafLifecycleProvider>}
        </div>
      })}
    </div>
  </section>
}
