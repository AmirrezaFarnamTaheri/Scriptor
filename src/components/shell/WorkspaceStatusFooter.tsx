import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Activity, AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, FolderOpen, GitBranch, PanelRight } from 'lucide-react'

import { DiagnosticsPanel } from '../DiagnosticsPanel'
import { StatusDockPanel, type StatusDockTab } from '../StatusDockPanel'
import { SubsystemToggles } from './SubsystemToggles'
import { usePersistedBoolean } from '../../hooks/usePersistedBoolean'
import { useI18n } from '../../lib/i18n'
import { cacheStatusLabel } from '../../lib/vaultHealth'
import type { ClientDiagnosticEvent } from '../../hooks/useDiagnosticsSettings'
import type { ActivityEntry } from '../../hooks/useActivityLog'
import type { EditorLintMessage } from '@scriptor/editor'
import type {
  ExportJobOutput,
  ExportJobRecord,
  ExternalChangeConflict,
  GitChangedFile,
  SearchHit,
  VaultDescriptor,
  VaultHealthDiagnostics,
  VaultHealthReport,
} from '../../types/vault'

interface WorkspaceStatusFooterProps {
  statusDockTab: StatusDockTab
  onStatusDockTabChange: (tab: StatusDockTab) => void
  totalProblemCount: number
  diagnosticsPanelProps: {
    issues: VaultHealthDiagnostics['issues']
    gitConflicts: GitChangedFile[]
    externalChange: ExternalChangeConflict | null
    clientEvents: ClientDiagnosticEvent[]
    editorLintMessages: EditorLintMessage[]
    activeNotePath: string | null
    onClose: () => void
    onOpenIssue: (path: string, line?: number | null) => void
    onOpenEditorLint: (line: number) => void
    onGenerateLinkReferences: () => void
    onReloadExternalChange: () => void
    onKeepEditingExternalChange: () => void
    onRebuildIndex: () => void
    onFixVaultLint: () => void
    isFixingVaultLint: boolean
  }
  activity: ActivityEntry[]
  searchResults: SearchHit[]
  searchQuery: string
  isSearching: boolean
  searchError: string | null
  onRetrySearch: () => void
  exportResult: ExportJobOutput | null
  exportHistory: ExportJobRecord[]
  isExporting: boolean
  isIndexing: boolean
  graphProgress: number
  onOpenNote: (path: string) => void
  onCancelExport: () => void
  workspaceStatus: string
  rebuildSummary: { indexed_notes: number; skipped_notes: number } | null
  lastRebuildMs: number | null
  noteCount: number
  health: VaultHealthReport | null
  vault: VaultDescriptor | null
  diagnosticsOptIn: boolean
  onDiagnosticsOptInChange: (enabled: boolean) => void
  timeToFirstEditMs?: number | null
  timeToFirstExportMs?: number | null
  hibernateGraph: boolean
  onHibernateGraphChange: (enabled: boolean) => void
  hibernateWatcher: boolean
  onHibernateWatcherChange: (enabled: boolean) => void
  hibernateGit: boolean
  onHibernateGitChange: (enabled: boolean) => void
  hibernateSpellcheck: boolean
  onHibernateSpellcheckChange: (enabled: boolean) => void
}

/** Renders workspace status controls and the active diagnostics dock content. */
function WorkspaceStatusFooterImpl({
  statusDockTab,
  onStatusDockTabChange,
  totalProblemCount,
  diagnosticsPanelProps,
  activity,
  searchResults,
  searchQuery,
  isSearching,
  searchError,
  onRetrySearch,
  exportResult,
  exportHistory,
  isExporting,
  isIndexing,
  graphProgress,
  onOpenNote,
  onCancelExport,
  workspaceStatus,
  rebuildSummary,
  lastRebuildMs,
  noteCount,
  health,
  vault,
  diagnosticsOptIn,
  onDiagnosticsOptInChange,
  timeToFirstEditMs = null,
  timeToFirstExportMs = null,
  hibernateGraph,
  onHibernateGraphChange,
  hibernateWatcher,
  onHibernateWatcherChange,
  hibernateGit,
  onHibernateGitChange,
  hibernateSpellcheck,
  onHibernateSpellcheckChange,
}: WorkspaceStatusFooterProps) {
  const [dockExpanded, setDockExpanded] = useState(false)
  const [chromeCollapsed, setChromeCollapsed] = usePersistedBoolean(
    'scriptor:status-dock-collapsed',
    true,
  )
  const { t } = useI18n()
  const cacheStatusText = health ? cacheStatusLabel(t, health.cache_status) : null
  const emptyStatus = t(workspaceStatus === 'opening' ? 'statusDock.openingVault' : 'statusDock.noVaultOpen')
  const previousDockTab = useRef(statusDockTab)

  useEffect(() => {
    if (previousDockTab.current !== statusDockTab) {
      previousDockTab.current = statusDockTab
      setDockExpanded(true)
      setChromeCollapsed(false)
    }
  }, [statusDockTab, setChromeCollapsed])

  const activateDockTab = (tab: StatusDockTab) => {
    if (tab === statusDockTab) {
      setDockExpanded((expanded) => !expanded)
      return
    }
    onStatusDockTabChange(tab)
  }

  const toggleChrome = useCallback(() => {
    if (chromeCollapsed) setDockExpanded(true)
    setChromeCollapsed(!chromeCollapsed)
  }, [chromeCollapsed, setChromeCollapsed])

  const summaryTab: StatusDockTab = totalProblemCount > 0 ? 'problems' : 'jobs'
  const indexComplete = workspaceStatus === 'ready' && Boolean(rebuildSummary)
  const skipped = rebuildSummary?.skipped_notes ?? 0
  const indexLabel = skipped > 0 ? t('statusDock.skipped', {count:skipped})
    : graphProgress === 100 && rebuildSummary?.indexed_notes === noteCount
      ? t('statusDock.indexReadyAria', { percent: graphProgress })
      : t('statusDock.indexReady')

  return (
    <footer className={`status-strip${!vault || chromeCollapsed ? ' is-dock-collapsed' : ''}`} data-help-topic="status">
      <div className="status-summary">
        {vault ? (
          <>
        <button
          type="button"
          className={`jobs-button${totalProblemCount > 0 ? ' has-problems' : ''}`}
          onClick={() => {
            if (chromeCollapsed) {
              setChromeCollapsed(false)
              setDockExpanded(true)
              onStatusDockTabChange(summaryTab)
            } else {
              activateDockTab(summaryTab)
            }
          }}
          aria-pressed={statusDockTab === summaryTab}
          aria-expanded={statusDockTab === summaryTab && dockExpanded && !chromeCollapsed}
          aria-label={totalProblemCount > 0 ? `${t('statusDock.problems')}: ${totalProblemCount}` : t('statusDock.backgroundJobs')}
        >
          {totalProblemCount > 0 ? <AlertTriangle size={14} /> : <PanelRight size={14} />}
          {totalProblemCount > 0 ? (
            <>{t('statusDock.problems')} <span>{totalProblemCount}</span></>
          ) : (
            t('statusDock.backgroundJobs')
          )}
          <ChevronDown size={14} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="dock-chrome-toggle has-custom-tooltip"
          onClick={toggleChrome}
          aria-expanded={!chromeCollapsed}
          aria-controls="status-dock-chrome"
          aria-label={chromeCollapsed ? t('statusDock.showTabs') : t('statusDock.hideTabs')}
        >
          {chromeCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
          <span className="custom-tooltip" aria-hidden="true">
            {chromeCollapsed ? t('statusDock.showTabs') : t('statusDock.hideTabs')}
          </span>
        </button>

        {indexComplete ? (
          <div className="job-progress is-done" aria-label={indexLabel}>
            <CheckCircle2 size={14} />
            <div className="job-progress-text">
              <strong>{t('statusDock.indexReady')}</strong>
              <small>
                {t('statusDock.notesCount', { count: noteCount })}
                {skipped > 0 && ' · ' + indexLabel}
                {diagnosticsOptIn && lastRebuildMs != null ? ` · ${lastRebuildMs}ms` : ''}
              </small>
            </div>
          </div>
        ) : workspaceStatus === 'indexing' ? (
          <div
            className="job-progress"
            aria-label={t('statusDock.buildingGraphAria', { percent: graphProgress })}
          >
            <Activity />
            <div>
              <strong>{t('statusDock.buildingIndex')}</strong>
              <div className="progress-track">
                <span style={{ width: `${graphProgress}%` }} />
              </div>
            </div>
            <span>{graphProgress}%</span>
            <small>
              {rebuildSummary
                ? t('statusDock.notesProgress', { done: rebuildSummary.indexed_notes + rebuildSummary.skipped_notes, total: noteCount })
                : t('statusDock.notesCount', { count: noteCount })}
            </small>
          </div>
        ) : workspaceStatus === 'opening' ? <span role="status">{emptyStatus}</span> : null}

        <div className="repo-state">
          {/* Sits in the same row as the subsystem pills below, which are
              `subsystem-toggle-badge` buttons with a coloured status dot. This
              opt-in is a toggle of exactly the same kind, so it is a button with
              the same tokenised treatment rather than a bare checkbox sitting
              among them. */}
          <button
            type="button"
            className={`subsystem-toggle-badge ${diagnosticsOptIn ? 'active' : 'hibernated'}`}
            onClick={() => onDiagnosticsOptInChange(!diagnosticsOptIn)}
            aria-pressed={diagnosticsOptIn}
            aria-label={t('statusDock.diagnosticsOptInAria')}
            title={t('statusDock.diagnosticsTitle')}
          >
            {t('statusDock.diagnostics')}
          </button>
          {cacheStatusText && <span>{cacheStatusText}</span>}
          {diagnosticsOptIn && timeToFirstEditMs != null ? <span title="Time to first edit this session">TTFE {timeToFirstEditMs < 1000 ? `${timeToFirstEditMs}ms` : `${(timeToFirstEditMs / 1000).toFixed(1)}s`}</span> : null}
          {diagnosticsOptIn && timeToFirstExportMs != null ? <span title="Time to first export this session">TTFX {(timeToFirstExportMs / 1000).toFixed(1)}s</span> : null}
          <SubsystemToggles
            graph={hibernateGraph}
            onGraphChange={onHibernateGraphChange}
            watcher={hibernateWatcher}
            onWatcherChange={onHibernateWatcherChange}
            git={hibernateGit}
            onGitChange={onHibernateGitChange}
            spellcheck={hibernateSpellcheck}
            onSpellcheckChange={onHibernateSpellcheckChange}
          />
          {/* Grouped so the whole identity block — branch glyph, vault name, and
              the vault-healthy check — can be dropped as one unit when the strip
              is short on width. The sidebar header already names the vault. */}
          <span className="repo-vault">
            <GitBranch />
            <span>{vault?.name ?? t('statusDock.unopened')}</span>
            <CheckCircle2 />
          </span>
        </div>
          </>
        ) : (
          <div className="status-empty-vault" role="status" aria-label={emptyStatus}>
            <FolderOpen aria-hidden="true" />
            <span>{emptyStatus}</span>
          </div>
        )}
      </div>

      {vault && !chromeCollapsed ? (
        <div
          className="bottom-tabs-wrap"
          id="status-dock-chrome"
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || event.defaultPrevented || !dockExpanded) return
            event.preventDefault()
            event.stopPropagation()
            setDockExpanded(false)
            event.currentTarget.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus()
          }}
        >
          <StatusDockPanel
            activeTab={statusDockTab}
            onTabChange={activateDockTab}
            expanded={dockExpanded}
            problemCount={totalProblemCount}
            issuesPanel={
              dockExpanded && statusDockTab === 'problems' ? (
                <DiagnosticsPanel {...diagnosticsPanelProps} />
              ) : null
            }
            activity={activity}
            searchResults={searchResults}
            searchQuery={searchQuery}
            isSearching={isSearching}
            searchError={searchError}
            onRetrySearch={onRetrySearch}
            exportResult={exportResult}
            exportHistory={exportHistory}
            isExporting={isExporting}
            isIndexing={isIndexing}
            graphProgress={graphProgress}
            onOpenNote={onOpenNote}
            onCancelExport={onCancelExport}
          />
        </div>
      ) : null}
    </footer>
  )
}

export const WorkspaceStatusFooter = memo(WorkspaceStatusFooterImpl)
