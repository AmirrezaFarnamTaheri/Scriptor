import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpenText,
  Box,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FolderOpen,
  GitBranch,
  Globe,
  Heart,
  LayoutDashboard,
  Lock,
  Moon,
  Network,
  PanelLeft,
  PanelRight,
  Palette,
  Puzzle,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  Zap,
} from 'lucide-react'

import { BrandMark, BrandWordmark } from '../../brand/BrandMark'
import { IconButton } from '../chrome/WorkspaceChrome'
import { getDefaultShortcut } from '../../lib/commandShortcutRegistry'
import { formatShortcut } from '../../lib/keyboardShortcuts'
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { WorkspaceSwitcher } from '../app/WorkspaceSwitcher'
import type { AppTheme, AppearanceMode, ResolvedAppearance } from '../../hooks/useAppTheme'
import type { VaultDescriptor } from '../../types/vault'
import { useI18n } from '../../lib/i18n'
import { WORKSPACE_MODE_LABELS, type WorkspaceMode } from '../../hooks/useWorkspaceMode'
import { DEFAULT_WORKSPACE_CHROME, type WorkspaceChromePrefs } from '../../hooks/useWorkspaceChrome'
import { requestHelp } from '../../lib/help/request'

interface AppTopBarProps {
  vault: VaultDescriptor | null
  workspaceMode: WorkspaceMode
  onWorkspaceModeChange: (mode: WorkspaceMode) => void
  onOpenKnowledgeWorkbench: () => void
  onOpenPublishCenter: () => void
  canNavigateBack: boolean
  canNavigateForward: boolean
  onNavigateBack: () => void
  onNavigateForward: () => void
  onChooseVault: () => void
  recentVaults: string[]
  activeVaultPath: string | null
  onOpenVault: (path: string) => void
  onOpenCommandPalette: () => void
  onOpenPortal: () => void
  onOpenQuickCapture: () => void
  onOpenGraph: () => void
  onOpenCanvas: () => void
  gitTitle: string
  gitSuccess: boolean
  gitNeutral?: boolean
  onOpenGit: () => void
  mcpLabel: string
  onOpenMcp: () => void
  onOpenSupport: () => void
  onOpenSettings: () => void
  onOpenPluginManager?: () => void
  onOpenPlugins: () => void
  pluginsActive: boolean
  theme: AppTheme
  appearance: AppearanceMode
  resolvedAppearance: ResolvedAppearance
  onToggleTheme: () => void
  vaultSidebarCollapsed: boolean
  onToggleVaultSidebar: () => void
  inspectorCollapsed: boolean
  onToggleInspector: () => void
  chrome?: WorkspaceChromePrefs
  /** Patches chrome preferences (used by the top-bar customize popover). */
  onPatchChrome?: (patch: Partial<WorkspaceChromePrefs>) => void
}

const MODE_LABEL_KEYS: Record<WorkspaceMode, string> = {
  writing: 'workspaceModes.writing',
  knowledge: 'workspaceModes.knowledge',
  publish: 'workspaceModes.publish',
  review: 'workspaceModes.review',
  automation: 'workspaceModes.automation',
}

function AppTopBarImpl({
  vault,
  workspaceMode,
  onWorkspaceModeChange,
  onOpenKnowledgeWorkbench,
  onOpenPublishCenter,
  canNavigateBack,
  canNavigateForward,
  onNavigateBack,
  onNavigateForward,
  onChooseVault,
  recentVaults,
  activeVaultPath,
  onOpenVault,
  onOpenCommandPalette,
  onOpenPortal,
  onOpenQuickCapture,
  onOpenGraph,
  onOpenCanvas,
  gitTitle,
  gitSuccess,
  gitNeutral = false,
  onOpenGit,
  mcpLabel,
  onOpenMcp,
  onOpenSupport,
  onOpenSettings,
  onOpenPluginManager,
  onOpenPlugins,
  pluginsActive,
  theme,
  appearance,
  resolvedAppearance,
  onToggleTheme,
  vaultSidebarCollapsed,
  onToggleVaultSidebar,
  inspectorCollapsed,
  onToggleInspector,
  chrome = DEFAULT_WORKSPACE_CHROME,
  onPatchChrome,
}: AppTopBarProps) {
  const { t } = useI18n()
  const { getShortcut } = useKeyboardShortcuts()
  const sidebarShortcut = formatShortcut(
    getShortcut('toggle-vault-sidebar', getDefaultShortcut('toggle-vault-sidebar')),
  )
  const commandShortcut = formatShortcut('Mod+K') ?? 'Ctrl+K'
  const gitShortcut = formatShortcut(getShortcut('open-git', getDefaultShortcut('open-git')))
  const inspectorShortcut = formatShortcut(
    getShortcut('toggle-inspector', getDefaultShortcut('toggle-inspector')),
  )

  // Palette identity and day/night appearance are separate. The top-bar
  // control only flips appearance and never changes the selected palette.
  const themeToggleLabel = resolvedAppearance === 'dark'
    ? t('topBar.switchToLight')
    : t('topBar.switchToDark')

  const hiddenTopBarActions = useMemo(
    () =>
      new Set<string>(
        Array.isArray(chrome?.topBarHiddenActions)
          ? chrome.topBarHiddenActions.filter((id): id is string => typeof id === 'string')
          : [],
      ),
    [chrome],
  )
  const [customizeOpen, setCustomizeOpen] = useState(false)
  const [customizeRestoreFocusTarget, setCustomizeRestoreFocusTarget] = useState<HTMLElement | null>(null)
  const [customizePos, setCustomizePos] = useState<{ x: number; y: number } | null>(null)
  const customizeAnchorRef = useRef<HTMLButtonElement | null>(null)
  const customizePopupRef = useRef<HTMLDivElement | null>(null)
  useFocusTrap(customizePopupRef, { active: customizeOpen, restoreTo: customizeRestoreFocusTarget })

  const quickActions = [
    { id: 'workbench', label: t('topBar.workbench'), icon: <BookOpenText />, onClick: onOpenKnowledgeWorkbench, emphasized: workspaceMode === 'knowledge', className: 'topbar-secondary-action' },
    { id: 'publish', label: t('topBar.publish'), icon: <Globe />, onClick: onOpenPublishCenter, emphasized: workspaceMode === 'publish', className: 'topbar-quick-publish topbar-secondary-action' },
    { id: 'portal', label: t('topBar.portal'), icon: <LayoutDashboard />, onClick: onOpenPortal, emphasized: false, className: 'topbar-secondary-action' },
    { id: 'capture', label: t('topBar.capture'), icon: <Zap />, onClick: onOpenQuickCapture, emphasized: false, className: 'topbar-secondary-action' },
    { id: 'graph', label: t('topBar.graph'), icon: <Network />, onClick: onOpenGraph, emphasized: false, className: 'topbar-secondary-action' },
    { id: 'canvas', label: t('topBar.canvas'), icon: <Box />, onClick: onOpenCanvas, emphasized: false, className: 'topbar-secondary-action' },
  ]
  const statusActions = [
    { id: 'git', label: gitTitle, icon: <GitBranch />, onClick: onOpenGit },
    { id: 'mcp', label: mcpLabel, icon: <Lock />, onClick: onOpenMcp },
    { id: 'plugins', label: t('topBar.plugins'), icon: <Puzzle />, onClick: onOpenPlugins },
    { id: 'support', label: t('topBar.supportScriptor'), icon: <Heart />, onClick: onOpenSupport },
    ...(onOpenPluginManager
      ? [{ id: 'paletteStore', label: t('topBar.paletteStore'), icon: <Palette />, onClick: onOpenPluginManager }]
      : []),
  ]

  const toggleHiddenAction = useCallback(
    (id: string) => {
      const next = new Set(hiddenTopBarActions)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      onPatchChrome?.({ topBarHiddenActions: Array.from(next) })
    },
    [hiddenTopBarActions, onPatchChrome],
  )

  const positionCustomize = useCallback(() => {
    const zoom = Number.parseFloat(document.body.style.zoom) || 1
    const viewportWidth = window.innerWidth / zoom
    const viewportHeight = window.innerHeight / zoom
    const rect = customizeAnchorRef.current?.getBoundingClientRect()
    const popup = customizePopupRef.current?.getBoundingClientRect()
    const width = popup ? popup.width / zoom : Math.min(264, viewportWidth - 16)
    const height = popup ? popup.height / zoom : Math.min(420, viewportHeight * 0.7)
    const anchorRight = rect ? rect.right / zoom : 272
    const anchorBottom = rect ? rect.bottom / zoom : 58
    const next = {
      x: Math.max(8, Math.min(anchorRight - width, viewportWidth - width - 8)),
      y: Math.max(8, Math.min(anchorBottom + 6, viewportHeight - height - 8)),
    }
    setCustomizePos((current) => (
      current?.x === next.x && current?.y === next.y ? current : next
    ))
  }, [])

  const openCustomize = useCallback(() => {
    positionCustomize()
    setCustomizeRestoreFocusTarget(customizeAnchorRef.current)
    setCustomizeOpen((open) => !open)
  }, [positionCustomize])

  useLayoutEffect(() => {
    if (customizeOpen) positionCustomize()
  }, [customizeOpen, positionCustomize])

  useEffect(() => {
    if (!customizeOpen) return undefined
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest?.('.topbar-customize')) return
      if (customizeAnchorRef.current?.contains(target)) return
      setCustomizeOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setCustomizeOpen(false)
      // The trap restores focus when the customization dialog unmounts.
    }
    const onViewportChange = () => positionCustomize()
    const onViewportScroll = (event: Event) => {
      const target = event.target
      if (target instanceof Node && customizePopupRef.current?.contains(target)) return
      positionCustomize()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportScroll, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onViewportChange)
      window.removeEventListener('scroll', onViewportScroll, true)
    }
  }, [customizeOpen, positionCustomize])

  const onHeaderContextMenu = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault()
      positionCustomize()
      // The Customize icon is hidden at high zoom; keep focus on visible Settings.
      setCustomizeRestoreFocusTarget(document.querySelector<HTMLElement>('.topbar-settings-toggle'))
      setCustomizeOpen(true)
    },
    [positionCustomize],
  )

  if (chrome?.showTopBar === false) return null

  const showHistory = chrome?.showHistoryControls !== false
  const showModeStrip = chrome?.showModeStrip !== false
  const showActions = chrome?.showQuickActions !== false

  return (
    <>
      <header className="topbar surface-glass" onContextMenu={onHeaderContextMenu}>
        <div className="brand">
          <IconButton
            tooltip={false}
            label={vaultSidebarCollapsed ? t('topBar.expandSidebar') : t('topBar.collapseSidebar')}
            shortcut={sidebarShortcut}
            onClick={onToggleVaultSidebar}
          >
            <PanelLeft />
          </IconButton>
          <BrandMark />
          <BrandWordmark />
          {vault && recentVaults.length === 0 ? <small className="vault-badge">{vault.name}</small> : null}
        </div>

        <div className="history-controls" aria-label={showHistory ? t('topBar.historyControls') : t('topBar.switchVault')}>
          {showHistory ? (
            <>
              <IconButton tooltip={false} label={t('actions.back')} disabled={!canNavigateBack} onClick={onNavigateBack}>
                <ChevronRight className="flip" />
              </IconButton>
              <IconButton tooltip={false} label={t('actions.forward')} disabled={!canNavigateForward} onClick={onNavigateForward}>
                <ChevronRight />
              </IconButton>
            </>
          ) : null}
          {recentVaults.length === 0 ? (
            <button type="button" className="action-button" onClick={onChooseVault}>
              <FolderOpen />
              <span className="action-button-label">{t('topBar.openVault')}</span>
            </button>
          ) : null}
          <WorkspaceSwitcher
            recentVaults={recentVaults}
            activeVaultPath={activeVaultPath}
            onOpenVault={onOpenVault}
            onChooseVault={onChooseVault}
          />
        </div>

        {showModeStrip ? (
          <div className="workspace-mode-strip" aria-label={t('topBar.workspaceMode')}>
            <select
              className="workspace-mode-select"
              aria-label={t('topBar.workspaceMode')}
              value={workspaceMode}
              onChange={(event) => onWorkspaceModeChange(event.target.value as WorkspaceMode)}
            >
              {(Object.keys(WORKSPACE_MODE_LABELS) as WorkspaceMode[]).map((mode) => (
                <option key={mode} value={mode}>{t(MODE_LABEL_KEYS[mode])}</option>
              ))}
            </select>
            {(Object.keys(WORKSPACE_MODE_LABELS) as WorkspaceMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                className={workspaceMode === mode ? 'workspace-mode active' : 'workspace-mode'}
                aria-pressed={workspaceMode === mode}
                onClick={() => onWorkspaceModeChange(mode)}
              >
                {t(MODE_LABEL_KEYS[mode])}
              </button>
            ))}
          </div>
        ) : null}

        {/* P0 fix: was a <label> wrapping a readOnly <input> (semantically broken).
           Now a proper <button> styled to look like a search field. */}
        <button
          type="button"
          className="command-search"
          onClick={onOpenCommandPalette}
          aria-label={t('topBar.openCommandPalette', { shortcut: commandShortcut })}
        >
          <Search aria-hidden="true" />
          <span className="command-search-placeholder">
            <span className="command-label-full">{t('topBar.typeCommandOrSearch')}</span>
            <span className="command-label-short">{t('mobile.command')}</span>
          </span>
          <kbd className="kbd" aria-hidden="true">{commandShortcut}</kbd>
        </button>

        <div className="top-actions" data-workspace-mode={workspaceMode}>
          {showActions
            ? quickActions
                .filter((action) => !hiddenTopBarActions.has(action.id))
                .map((action) => (
                  <IconButton
                    tooltip={false}
                    key={action.id}
                    label={action.label}
                    onClick={action.onClick}
                    className={`${action.className ?? ''} ${action.emphasized ? 'emphasized' : ''}`.trim() || undefined}
                  >
                    {action.icon}
                  </IconButton>
                ))
            : null}

          {!hiddenTopBarActions.has('git') ? (
            <button
              type="button"
              className={`topbar-secondary-status status-button ${gitSuccess ? 'success' : ''} ${gitNeutral ? 'neutral' : ''}`}
              aria-label={gitShortcut ? `${gitTitle} (${gitShortcut})` : gitTitle}
              title={gitTitle}
              onClick={onOpenGit}
            >
              <GitBranch />
            </button>
          ) : null}

          {!hiddenTopBarActions.has('mcp') ? (
            <button
              type="button"
              className={`topbar-status-mcp status-button${workspaceMode === 'automation' ? ' emphasized' : ''}`}
              onClick={onOpenMcp}
              aria-label={mcpLabel}
              title={mcpLabel}
            >
              <Lock />
              <span className="sr-only">{mcpLabel}</span>
              <ChevronDown />
            </button>
          ) : null}

          <IconButton
            tooltip={false}
            label={t(appearance === 'system' ? 'topBar.appearanceControlSystem' : 'topBar.appearanceControl', {
              action: themeToggleLabel,
              palette: theme,
            })}
            onClick={onToggleTheme}
            className="topbar-theme-toggle"
          >
            {resolvedAppearance === 'dark' ? <Sun /> : <Moon />}
          </IconButton>
          <IconButton
            tooltip={false}
            label={inspectorCollapsed ? t('topBar.expandInspector') : t('topBar.collapseInspector')}
            shortcut={inspectorShortcut}
            onClick={onToggleInspector}
            className="topbar-inspector-toggle"
          >
            <PanelRight />
          </IconButton>
          {!hiddenTopBarActions.has('support') ? (
            <IconButton tooltip={false} className="support-heart-action" label={t('topBar.supportScriptor')} onClick={onOpenSupport}>
              <Heart fill="currentColor" />
            </IconButton>
          ) : null}
          {onOpenPluginManager && !hiddenTopBarActions.has('paletteStore') ? (
            <IconButton tooltip={false} className="palette-store-action" label={t('topBar.paletteStore')} onClick={onOpenPluginManager}>
              <Palette />
            </IconButton>
          ) : null}
          {!hiddenTopBarActions.has('plugins') ? (
            <button type="button" className="action-button topbar-plugins-entry"
              onClick={onOpenPlugins} aria-label={t('topBar.plugins')} title={t('topBar.plugins')}
              aria-pressed={pluginsActive}>
              <Puzzle aria-hidden="true" />
              <span className="action-button-label">{t('topBar.plugins')}</span>
            </button>
          ) : null}
          <IconButton tooltip={false} className="topbar-settings-toggle" label={t('topBar.settings')} onClick={onOpenSettings}>
            <Settings />
          </IconButton>
          <IconButton tooltip={false} className="topbar-help-toggle" label={t('topBar.help')} onClick={() => requestHelp('workspace')}>
            <CircleHelp />
          </IconButton>
          <button
            type="button"
            ref={customizeAnchorRef}
            className={`topbar-customize-toggle status-button${customizeOpen ? ' emphasized' : ''}`}
            aria-label={t('topBar.customizeAria')}
            aria-expanded={customizeOpen}
            onClick={openCustomize}
          >
            <SlidersHorizontal />
          </button>
        </div>
      </header>
      {customizeOpen && customizePos ? (
        <div
          className="topbar-customize"
          ref={customizePopupRef}
          role="dialog"
          data-help-topic="workspace-chrome"
          aria-label={t('topBar.customizeAria')}
          style={{ left: customizePos.x, top: customizePos.y }}
        >
          <strong>{t('topBar.customizeAria')}</strong>
          {[...quickActions, ...statusActions].map((action) => (
            <label key={action.id}>
              <input
                type="checkbox"
                checked={!hiddenTopBarActions.has(action.id)}
                onChange={() => toggleHiddenAction(action.id)}
              />
              <span>{action.label}</span>
            </label>
          ))}
          <button
            type="button"
            className="customize-reset"
            onClick={() => onPatchChrome?.({ topBarHiddenActions: [...DEFAULT_WORKSPACE_CHROME.topBarHiddenActions] })}
          >
            {t('topBar.customizeRestoreDefaults')}
          </button>
        </div>
      ) : null}
    </>
  )
}

export const AppTopBar = memo(AppTopBarImpl)
