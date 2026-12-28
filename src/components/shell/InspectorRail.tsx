import { handleTablistKeys } from '../../lib/tablistKeys'
import type { RefObject } from 'react'
import { Fragment, lazy, memo, Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Archive, BookOpen, ChevronRight, FileText, Pencil, Tags } from 'lucide-react'

import { MarkdownPreview, type MarkdownPreviewHandle, type DqlResultRow, type CodeChunkRunResult } from '@scriptor/renderer'
import type { LoadedPlugin, PluginRuntimePolicy } from '@scriptor/plugin-api'
import type { TemplatePackContribution } from '@scriptor/core/contracts/plugin'
import type { LayoutPreset } from '../../lib/workspace/layoutPresets'
import { WidgetCard } from '../chrome/WorkspaceChrome'
import { EmptyState } from '../EmptyState'
import { ReferencesPreviewPanel } from '../ReferencesPreviewPanel'
import type { FeatureFlagEntry } from '../StorePanel'
import { ErrorBoundary } from '../ErrorBoundary'
import { PanelErrorFallback } from '../PanelErrorFallback'
import { NoteQualityCard } from '../inspector/NoteQualityCard'
import { PreviewQABar } from '../inspector/PreviewQABar'
import { INSPECTOR_PRESETS, type InspectorPreset, type InspectorWidget } from '../../lib/inspectorPresets'
import type { BibliographyEntry, BacklinkHit, ExportJobOutput, VaultHealthDiagnostics, VaultHealthReport } from '../../types/vault'
import { useI18n } from '../../lib/i18n'
import { isVaultHealthClear } from '../../lib/vaultHealth'

const StorePanel = lazy(() =>
  import('../StorePanel').then((module) => ({ default: module.StorePanel })),
)

interface InspectorRailProps {
  railRef?: RefObject<HTMLElement | null>
  activeMode: 'inspector' | 'preview' | 'plugins'
  onModeChange: (mode: 'inspector' | 'preview' | 'plugins') => void
  pinnedDraft?: HTMLElement | null
  splitPreview: boolean
  activePath: string | null
  previewRef: RefObject<MarkdownPreviewHandle | null>
  draftMarkdown: string
  previewProps: {
    fetchNote?: (target: string) => Promise<string | null>
    readVaultText?: (path: string) => Promise<string | null>
    executeDql?: (query: string) => Promise<DqlResultRow[]>
    runCodeChunk?: (language: string, code: string) => Promise<CodeChunkRunResult>
    postProcessHtml?: (html: string) => string
    renderPlantUmlLocal?: (source: string) => Promise<string | null>
  }
  inspectorOutline: Array<{ line: number; label: string; level: number }>
  inspectorLinks: string[]
  backlinks: BacklinkHit[]
  jumpToOutlineHeading: (heading: { line: number; label: string; level: number }) => void
  openWikilinkTarget: (target: string) => void
  openNote: (path: string) => void
  onRenameSection: (label: string) => void
  onRenameBlock?: (blockId: string) => void
  citationRows: string[]
  bibliography: BibliographyEntry[]
  bibliographyKeys: Set<string>
  formatInline: (entry: BibliographyEntry) => string
  formatBibliography: (entry: BibliographyEntry) => string
  insertSnippet: (text: string) => void
  logActivity: (kind: 'success' | 'error', message: string, detail?: string) => void
  setStatusDockToJobs: () => void
  exportProfiles: Array<{ id: string; label: string }>
  exportWithProfile: (profileId: string, dryRun?: boolean) => Promise<void>
  isExporting: boolean
  cancelExport: () => Promise<void>
  exportResult: ExportJobOutput | null
  healthAction: string
  onOpenHealthDashboard: () => void
  healthMetrics: Array<[string, string]>
  health: VaultHealthReport | null
  isNoteDirty: boolean
  inspectorPreset: InspectorPreset
  onInspectorPresetChange: (preset: InspectorPreset) => void
  showInspectorHealth?: boolean
  openingVault?: boolean
  vaultOpen?: boolean
  onOpenKnowledgeWorkbench: () => void
  onOpenPublishCenter: () => void
  onOpenGraph: () => void
  /**
   * Optional store surfaces beyond plugins. When omitted, StorePanel still
   * renders its MCP / Features / Layouts tabs in an empty, read-only state.
   */
  store?: {
    featureFlags?: FeatureFlagEntry[]
    onToggleFeature?: (key: string, enabled: boolean) => void
    activeLayoutPresetId?: string | null
    onApplyLayoutPreset?: (preset: LayoutPreset) => void
  }
  plugins: {
    plugins: LoadedPlugin[]
    templatePacks: TemplatePackContribution[]
    safeMode: boolean
    healthDiagnostics: VaultHealthDiagnostics | null
    marketplaceCatalog: Array<{ id: string; name: string; version: string; description: string }>
    activeVaultId: string | null
    pluginRequest?: { search: string }
    clearPluginRequest?: () => void
    pluginPolicies: Record<string, PluginRuntimePolicy | null>
    onToggleSafeMode: (enabled: boolean) => void
    onTogglePlugin: (pluginId: string, enabled: boolean) => void
    onReviewConsent: (pluginId: string, permissions: PluginRuntimePolicy['grantedPermissions'], vaultIds: string[]) => void
    onRevokeConsent: (pluginId: string) => void
    onInstallMarketplace: (pluginId: string) => void
  }
}

const INSPECTOR_HELP_TOPICS = { inspector: 'inspector', preview: 'preview', plugins: 'plugins' } as const

/** Renders the contextual inspector, preview, and plugin rail for the active note. */
function InspectorRailImpl({
  railRef,
  activeMode,
  onModeChange,
  pinnedDraft,
  splitPreview,
  activePath,
  previewRef,
  draftMarkdown,
  previewProps,
  inspectorOutline,
  inspectorLinks,
  backlinks,
  jumpToOutlineHeading,
  openWikilinkTarget,
  openNote,
  onRenameSection,
  onRenameBlock,
  citationRows,
  bibliography,
  bibliographyKeys,
  formatInline,
  formatBibliography,
  insertSnippet,
  logActivity,
  setStatusDockToJobs,
  exportProfiles,
  exportWithProfile,
  isExporting,
  cancelExport,
  exportResult,
  healthAction,
  onOpenHealthDashboard,
  healthMetrics,
  health,
  isNoteDirty,
  inspectorPreset,
  onInspectorPresetChange,
  showInspectorHealth = true,
  openingVault,
  vaultOpen = true,
  onOpenKnowledgeWorkbench,
  onOpenPublishCenter,
  onOpenGraph,
  plugins,
  store,
}: InspectorRailProps) {
  const { t, locale: previewLocale } = useI18n()
  const presetConfig = useMemo(
    () => INSPECTOR_PRESETS.find((entry) => entry.id === inspectorPreset) ?? INSPECTOR_PRESETS[0],
    [inspectorPreset],
  )
  const missingCitations = useMemo(
    () => citationRows.filter((key) => !bibliographyKeys.has(key)).length,
    [citationRows, bibliographyKeys],
  )
  const vaultChecksClear = isVaultHealthClear(health)
  const tabsRef = useRef<HTMLDivElement>(null)
  const [tabsOverflow, setTabsOverflow] = useState(false)
  useLayoutEffect(() => {
    const tabs = tabsRef.current
    if (!tabs) return
    const observer = new ResizeObserver(() => {
      const width = tabs.parentElement?.clientWidth ?? 0
      const style = getComputedStyle(tabs)
      const required = Array.from(tabs.children).reduce((total, tab) => total + (tab as HTMLElement).offsetWidth, 0)
        + (tabs.childElementCount - 1) * parseFloat(style.columnGap)
        + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 2
      setTabsOverflow(width > 0 && required > width)
    })
    observer.observe(tabs)
    for (const tab of tabs.children) observer.observe(tab)
    return () => observer.disconnect()
  }, [])
  const [independentPreview, setIndependentPreview] = useState<WeakRef<HTMLElement> | null>(null)
  const [previewProfileId, setPreviewProfileId] = useState('html-standalone')
  const selectedPreviewProfile = exportProfiles.find((profile) => profile.id === previewProfileId) ?? exportProfiles[0]
  const presetIds = useMemo(
    () => INSPECTOR_PRESETS.map((entry) => `inspector-preset-${entry.id}`),
    [],
  )
  function handlePresetKeys(event: React.KeyboardEvent) {
    const current = INSPECTOR_PRESETS.findIndex((entry) => entry.id === inspectorPreset)
    let next = -1
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % INSPECTOR_PRESETS.length
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current - 1 + INSPECTOR_PRESETS.length) % INSPECTOR_PRESETS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = INSPECTOR_PRESETS.length - 1
    if (next === -1) return
    event.preventDefault()
    const target = INSPECTOR_PRESETS[next]
    if (!target) return
    onInspectorPresetChange(target.id)
    document.getElementById(presetIds[next] ?? '')?.focus()
  }

  function renderWidget(widget: InspectorWidget) {
    if (!activePath && widget !== 'health' && widget !== 'quality') return null
    switch (widget) {
      case 'outline':
        return (
          <WidgetCard title={t('inspector.outline')}>
            <div className="compact-list">
              {inspectorOutline.length === 0 ? (
                <p className="health-subtitle">{t('inspector.noHeadings')}</p>
              ) : (
                inspectorOutline.map((heading) => (
                  <div className="outline-row" key={`${heading.line}:${heading.label}`}>
                    <button type="button" onClick={() => jumpToOutlineHeading(heading)}>
                      <FileText />
                      <span>{heading.label}</span>
                      <small>H{heading.level}</small>
                    </button>
                    {activePath ? (
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={t('inspector.renameSection', { label: heading.label })}
                        onClick={() => onRenameSection(heading.label)}
                      >
                        <Pencil size={14} />
                      </button>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </WidgetCard>
        )
      case 'health':
        if (!showInspectorHealth) return null
        return (
          <WidgetCard title={t('inspector.noteHealth')} action={healthAction} onAction={onOpenHealthDashboard}>
            {inspectorPreset === 'balanced' && vaultChecksClear ? (
              <details className="inspector-health-breakdown">
                <summary>{t('inspector.health.showDetails')}</summary>
                <div className="metric-grid">
                  {healthMetrics.map(([label, value]) => (
                    <div className="metric" key={label}>
                      <span>{label}</span>
                      <strong>{value}</strong>
                    </div>
                  ))}
                </div>
              </details>
            ) : (
              <div className="metric-grid">
                {healthMetrics.map(([label, value]) => (
                  <div className="metric" key={label}>
                    <span>{label}</span>
                    <strong>{value}</strong>
                  </div>
                ))}
              </div>
            )}
          </WidgetCard>
        )
      case 'quality':
        return (
          <NoteQualityCard
            activePath={activePath}
            health={health}
            outboundLinks={inspectorLinks.length}
            backlinkCount={backlinks.length}
            citationKeys={citationRows}
            bibliographyKeys={bibliographyKeys}
            isNoteDirty={isNoteDirty}
            onOpenWorkbench={onOpenKnowledgeWorkbench}
            onOpenPublish={inspectorPreset === 'publishing' ? undefined : onOpenPublishCenter}
            onOpenGraph={onOpenGraph}
          />
        )
      case 'links':
        return (
          <WidgetCard title={t('inspector.outgoingLinks')}>
            <div className="compact-list">
              {inspectorLinks.length === 0 ? (
                <p className="health-subtitle">{t('inspector.noWikilinks')}</p>
              ) : (
                inspectorLinks.map((row) => {
                  const blockMatch = row.match(/#\^([^\]]+)$/)
                  return (
                    <div className="outline-row" key={row}>
                      <button type="button" onClick={() => openWikilinkTarget(row)}>
                        <FileText />
                        <span>{row}</span>
                      </button>
                      {blockMatch && activePath && onRenameBlock ? (
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={t('inspector.renameBlock', { label: blockMatch[1] })}
                          onClick={() => onRenameBlock(blockMatch[1])}
                        >
                          <Pencil size={14} />
                        </button>
                      ) : null}
                    </div>
                  )
                })
              )}
            </div>
          </WidgetCard>
        )
      case 'backlinks':
        return (
          <WidgetCard title={t('inspector.backlinks')}>
            <div className="compact-list">
              {backlinks.length === 0 ? (
                <p className="health-subtitle">{t('inspector.noBacklinks')}</p>
              ) : (
                backlinks.map((hit) => (
                  <button type="button" key={`${hit.from_path}:${hit.line}`} onClick={() => openNote(hit.from_path)}>
                    <FileText />
                    <span>{hit.from_title}</span>
                    <small>L{hit.line}</small>
                  </button>
                ))
              )}
            </div>
          </WidgetCard>
        )
      case 'citations':
        return (
          <WidgetCard title={t('inspector.citations')}>
            <div className="compact-list">
              {citationRows.length === 0 ? (
                <p className="health-subtitle">{t('inspector.noCitations')}</p>
              ) : (
                citationRows.map((key) => {
                  const resolved = bibliographyKeys.has(key)
                  const entry = bibliography.find((row) => row.key === key)
                  return (
                    <button
                      type="button"
                      key={key}
                      className={resolved ? 'resolved' : 'unresolved'}
                      onClick={() => {
                        insertSnippet(`[@${key}] `)
                        logActivity(
                          resolved ? 'success' : 'error',
                          resolved ? t('inspector.citationResolved') : t('inspector.citationUnresolved'),
                          entry?.title ?? key,
                        )
                      }}
                    >
                      <Tags />
                      <span>{key}</span>
                      <small>
                        {resolved
                          ? entry
                            ? `${formatInline(entry)} · ${formatBibliography(entry)}`
                            : t('inspector.inBibliography')
                          : t('inspector.missing')}
                      </small>
                    </button>
                  )
                })
              )}
            </div>
          </WidgetCard>
        )
      case 'publish':
        return (
          <WidgetCard title={t('inspector.publishing')}>
            <button type="button" className="primary-button" onClick={onOpenPublishCenter}>
              {t('inspector.openPublishCenter')}
            </button>
          </WidgetCard>
        )
      case 'formats':
        return (
          <details className="inspector-formats" data-help-topic="export">
            <summary>{t('inspector.exportProfiles')}</summary>
            <div className="export-grid">
              {exportProfiles.map((profile) => (
                <button
                  type="button"
                  key={profile.id}
                  disabled={!activePath || isExporting}
                  onClick={() => {
                    setPreviewProfileId(profile.id)
                    setStatusDockToJobs()
                    void exportWithProfile(profile.id)
                  }}
                >
                  <Archive />
                  {profile.label}
                </button>
              ))}
            </div>
            <label className="export-preview-selection">
              Preview format
              <select value={selectedPreviewProfile?.id ?? ''} disabled={isExporting || !selectedPreviewProfile} onChange={(event) => setPreviewProfileId(event.target.value)}>
                {exportProfiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.label}</option>)}
              </select>
            </label>
            <button
              type="button"
              className="primary-button"
              disabled={!activePath || isExporting || !selectedPreviewProfile}
              onClick={() => {
                setStatusDockToJobs()
                if (!selectedPreviewProfile) return
                void exportWithProfile(selectedPreviewProfile.id, true)
              }}
            >
              {isExporting ? t('inspector.exporting') : t('inspector.previewExportCommand')}
            </button>
            {isExporting ? (
              <button type="button" className="toolbar-button" onClick={() => void cancelExport()}>
                {t('inspector.cancelExport')}
              </button>
            ) : null}
            {exportResult ? (
              <p className="export-result" role="status">
                {exportResult.dry_run
                  ? t('inspector.dryRun', { command: exportResult.command.join(' ') })
                  : t('inspector.exportedTo', { path: exportResult.artifact_path })}
              </p>
            ) : null}
          </details>
        )
    }
  }

  return (
    <aside className="inspector-panel" aria-label={t('inspector.ariaLabel')} ref={railRef} data-help-topic="inspector">
      {/* ── Tab bar ─────────────────────────────────────────────────────────── */}
      <div className="inspector-tabs-shell">
      <div ref={tabsRef} className="inspector-tabs" role="tablist" aria-label={t('inspector.modeAria')} onKeyDown={handleTablistKeys}>
        {(['inspector', 'preview', 'plugins'] as const).map((mode) => (
          <button
            type="button"
            key={mode}
            id={`inspector-tab-${mode}`}
            role="tab"
            tabIndex={activeMode === mode ? 0 : -1}
            aria-selected={activeMode === mode}
            aria-controls={`inspector-panel-${mode}`}
            title={t(`inspector.tabs.${mode}`)}
            data-help-topic={INSPECTOR_HELP_TOPICS[mode]}
            className={activeMode === mode ? 'active' : ''}
            onClick={() => onModeChange(mode)}
          >
            {t(`inspector.tabs.${mode}`)}
          </button>
        ))}
      </div>
      {tabsOverflow && <button type="button" className="inspector-tabs-reveal" aria-label={t('inspector.moreTabs')}
        onClick={() => document.getElementById('inspector-tab-plugins')?.scrollIntoView({ block: 'nearest', inline: 'end', behavior: 'smooth' })}>
        <ChevronRight aria-hidden="true" size={16} />
      </button>}
      </div>

      {/* ── Preset row ──────────────────────────────────────────────────────── */}
      {activeMode === 'inspector' && vaultOpen ? (
        <div className="inspector-preset-control">
          <div className="inspector-preset-row" role="radiogroup" aria-label={t('inspector.presetAria')} onKeyDown={handlePresetKeys}>
            {INSPECTOR_PRESETS.map((entry) => (
              <button
                key={entry.id}
                id={`inspector-preset-${entry.id}`}
                type="button"
                role="radio"
                tabIndex={inspectorPreset === entry.id ? 0 : -1}
                className={inspectorPreset === entry.id ? 'active' : undefined}
                title={t(`inspector.preset.${entry.id}.description`)}
                aria-checked={inspectorPreset === entry.id}
                onClick={() => onInspectorPresetChange(entry.id)}
              >
                {t(`inspector.preset.${entry.id}.label`)}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* ── Panel regions — each gets role="tabpanel" ────────────────────────── */}

      {/* PREVIEW panel */}
      <div
        id="inspector-panel-preview"
        role="tabpanel"
        aria-labelledby="inspector-tab-preview"
        data-help-topic="preview"
        hidden={activeMode !== 'preview'}
      >
        {activeMode === 'preview' ? (
          <>
            <PreviewQABar
              activePath={activePath}
              isNoteDirty={isNoteDirty}
              missingCitations={missingCitations}
              onOpenPublish={onOpenPublishCenter}
            />
            {pinnedDraft && !splitPreview && independentPreview?.deref() !== pinnedDraft ? (
              <div className="preview-sync-hint">
                <button className="toolbar-button" onClick={() => pinnedDraft.focus()}>
                  {{ en: 'Focus pinned preview', de: 'Angeheftete Vorschau fokussieren', fa: 'تمرکز روی پیش‌نمایش سنجاق‌شده' }[previewLocale]}
                </button>
                <button className="toolbar-button" onClick={() => setIndependentPreview(new WeakRef(pinnedDraft))}>
                  {{ en: 'Open separate output', de: 'Separate Ausgabe öffnen', fa: 'باز کردن خروجی جداگانه' }[previewLocale]}
                </button>
              </div>
            ) : splitPreview ? (
              <p className="preview-sync-hint" role="status">
                {t('inspector.previewSyncSplit')}
              </p>
            ) : (
              <>
                <p className="preview-sync-hint" role="status">
                  {t('inspector.previewSyncActive')}
                </p>
                <WidgetCard title={t('inspector.previewCard')}>
                  {activePath ? (
                    <ErrorBoundary
                      name="inspector-markdown-preview"
                      resetKeys={[activePath]}
                      fallback={
                        <PanelErrorFallback
                          variant="inline"
                          title={t('inspector.previewError.title')}
                          detail={t('inspector.previewError.detail')}
                        />
                      }
                    >
                      <MarkdownPreview
                        ref={previewRef}
                        markdown={draftMarkdown}
                        className="markdown-preview"
                        basePath={activePath}
                        fetchNote={previewProps.fetchNote}
                        readVaultText={previewProps.readVaultText}
                        executeDql={previewProps.executeDql}
                        runCodeChunk={previewProps.runCodeChunk}
                        postProcessHtml={previewProps.postProcessHtml}
                        renderPlantUmlLocal={previewProps.renderPlantUmlLocal}
                      />
                    </ErrorBoundary>
                  ) : (
                    <EmptyState
                      icon={<FileText />}
                      title={t('inspector.noNoteOpen')}
                      description={t('inspector.noNoteOpenHint')}
                    />
                  )}
                </WidgetCard>
              </>
            )}
            {presetConfig.widgets.includes('citations') ? (
              <ReferencesPreviewPanel
                citationKeys={citationRows}
                bibliography={bibliography}
                onInsertBlock={(block) => insertSnippet(block)}
              />
            ) : null}
            {showInspectorHealth ? (
              <details className="preview-subordinate-health">
                <summary className="preview-subordinate-summary">
                  <span>{t('inspector.noteHealth')}</span>
                </summary>
                <WidgetCard title={t('inspector.noteHealth')} action={healthAction} onAction={onOpenHealthDashboard}>
                  <div className="metric-grid">
                    {healthMetrics.map(([label, value]) => (
                      <div className="metric" key={label}>
                        <span>{label}</span>
                        <strong>{value}</strong>
                      </div>
                    ))}
                  </div>
                </WidgetCard>
                {presetConfig.widgets.includes('quality') ? (
                  <NoteQualityCard
                    activePath={activePath}
                    health={health}
                    outboundLinks={inspectorLinks.length}
                    backlinkCount={backlinks.length}
                    citationKeys={citationRows}
                    bibliographyKeys={bibliographyKeys}
                    isNoteDirty={isNoteDirty}
                    onOpenWorkbench={onOpenKnowledgeWorkbench}
                    onOpenPublish={onOpenPublishCenter}
                    onOpenGraph={onOpenGraph}
                  />
                ) : null}
              </details>
            ) : null}
          </>
        ) : null}
      </div>

      {/* INSPECTOR panel */}
      <div
        id="inspector-panel-inspector"
        role="tabpanel"
        aria-labelledby="inspector-tab-inspector"
        data-help-topic="inspector"
        hidden={activeMode !== 'inspector'}
      >
        {activeMode === 'inspector' ? (
          openingVault ? null : vaultOpen ? <>
            {inspectorPreset === 'cleanup' && (
              <button type="button" className="toolbar-button" onClick={onOpenKnowledgeWorkbench}>
                {t('noteQuality.repairIssues')}
              </button>
            )}
            {presetConfig.widgets.map(widget => (
              <Fragment key={widget}>{renderWidget(widget)}</Fragment>
            ))}
          </> : <EmptyState icon={<BookOpen />} title={t('inspector.noVaultTitle')} />
        ) : null}
      </div>

      {/* PLUGINS panel */}
      <div
        id="inspector-panel-plugins"
        role="tabpanel"
        aria-labelledby="inspector-tab-plugins"
        data-help-topic="plugins"
        hidden={activeMode !== 'plugins'}
      >
        {activeMode === 'plugins' ? (
          <ErrorBoundary
            name="plugin-panel"
            fallback={
              <PanelErrorFallback
                variant="inline"
                title={t('inspector.pluginsError.title')}
                detail={t('inspector.pluginsError.detail')}
              />
            }
          >
            <Suspense fallback={<div className="panel-loading" role="status">{t('inspector.loadingStore')}</div>}>
              <StorePanel
              pluginRequest={plugins.pluginRequest}
              clearPluginRequest={plugins.clearPluginRequest}
              plugins={plugins.plugins}
              templatePacks={plugins.templatePacks}
              safeMode={plugins.safeMode}
              healthDiagnostics={plugins.healthDiagnostics}
              marketplaceCatalog={plugins.marketplaceCatalog}
              activeVaultId={plugins.activeVaultId}
              pluginPolicies={plugins.pluginPolicies}
              onToggleSafeMode={plugins.onToggleSafeMode}
              onTogglePlugin={plugins.onTogglePlugin}
              onReviewConsent={plugins.onReviewConsent}
              onRevokeConsent={plugins.onRevokeConsent}
              onInstallMarketplace={plugins.onInstallMarketplace}
              featureFlags={store?.featureFlags}
              onToggleFeature={store?.onToggleFeature}
              activeLayoutPresetId={store?.activeLayoutPresetId}
              onApplyLayoutPreset={store?.onApplyLayoutPreset}
              />
            </Suspense>
          </ErrorBoundary>
        ) : null}
      </div>
    </aside>
  )
}

export const InspectorRail = memo(InspectorRailImpl)
