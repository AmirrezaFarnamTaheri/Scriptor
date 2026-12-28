import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { formatLocalDate } from '@scriptor/core/date'
import { Settings } from 'lucide-react'
import '../styles/components/settings-panel.css'

import { useI18n } from '../lib/i18n'

import { vaultLoadConfig } from '../bridge/commands'
import { mutateVaultConfig } from '../lib/vaultConfigMutation'
import { planDailyNotePreview } from '../lib/knowledge/templates'
import type { AiProviderId } from '../hooks/useAiProvider'
import type { AppTheme, AppearanceMode } from '../hooks/useAppTheme'
import type { JourneySnapshot } from '../hooks/useJourneyMetrics'
import type { PanelPresentation } from '../hooks/usePanelPresentation'
import type { useVaultBackup } from '../hooks/useVaultBackup'
import type { WorkspaceChromePrefs } from '../hooks/useWorkspaceChrome'
import { DEFAULT_WORKSPACE_LAYOUTS, type WorkspaceLayout } from '../hooks/useWorkspaceLayout'
import type { WorkspaceMode } from '../hooks/useWorkspaceMode'
import type { ExternalChangeConflict, VaultConfig } from '../types/vault'
import type { SystemInfoSnapshot } from '../types/system'
import { DEFAULT_VAULT_CONFIG, mergeLoadedVaultConfig } from '../lib/settingsDefaults'
import { VaultConfigSettingsSection } from './VaultConfigSettingsSection'
import { AppearanceSettingsSection } from './AppearanceSettingsSection'
import { GoogleIntegrationSettingsSection } from './GoogleIntegrationSettingsSection'
import { AiProviderSettings } from './AiProviderSettings'
import { KeyboardShortcutsSettingsSection } from './KeyboardShortcutsSettingsSection'
import { UnifiedPanelShell } from './chrome/UnifiedPanelShell'
import { MutationConfirmation } from './chrome/MutationConfirmation'
import { VaultBackupSettings } from './VaultBackupSettings'
import { LayoutPresetGallery } from './LayoutPresetGallery'
import { AdvancedSettingsSection } from './AdvancedSettingsSection'
import { WorkspaceChromeSettingsSection } from './WorkspaceChromeSettingsSection'
import { resolveHunspellLocale, SUPPORTED_LOCALES } from '@scriptor/editor/pure'

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function valuesEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function mergeEditedValue(current: unknown, baseline: unknown, edited: unknown): unknown {
  if (valuesEqual(edited, baseline)) return current
  if (!isPlainRecord(current) || !isPlainRecord(baseline) || !isPlainRecord(edited)) return edited

  const next: Record<string, unknown> = { ...current }
  for (const key of Object.keys(edited)) {
    next[key] = mergeEditedValue(current[key], baseline[key], edited[key])
  }
  return next
}

function mergeEditedVaultConfig(current: VaultConfig, baseline: VaultConfig, edited: VaultConfig): VaultConfig {
  return mergeEditedValue(current, baseline, edited) as VaultConfig
}

interface SettingsPanelProps {
  backup: ReturnType<typeof useVaultBackup>
  vaultOpen: boolean
  vaultId: string | null
  systemInfo: SystemInfoSnapshot | null
  diagnosticsOptIn: boolean
  onDiagnosticsOptInChange: (enabled: boolean) => void
  grammarEnabled?: boolean
  agentAccess: string
  aiProvider: AiProviderId
  aiEndpoint: string
  aiModel: string
  aiHasApiKey: boolean
  aiBusy: boolean
  aiLastError: string | null
  aiHttpWarning?: string | null
  onAiProviderChange: (provider: AiProviderId) => void
  onAiEndpointChange: (endpoint: string) => void
  onAiModelChange: (model: string) => void
  onAiSaveApiKey: (secret: string) => void
  onAiClearApiKey: () => void
  nativeReady: boolean
  headlessEngine: boolean
  onHeadlessEngineChange: (enabled: boolean) => void
  daemonVersion: string | null
  daemonError: string | null
  onRefreshDaemon: () => void
  onStartDaemon: () => void
  activePath?: string | null
  activeNoteVaultId?: string | null
  externalChangeConflict?: ExternalChangeConflict | null
  onClose: () => void
  onConfigSaved?: () => void
  hibernateGraph?: boolean
  onHibernateGraphChange?: (enabled: boolean) => void
  hibernateWatcher?: boolean
  onHibernateWatcherChange?: (enabled: boolean) => void
  hibernateGit?: boolean
  onHibernateGitChange?: (enabled: boolean) => void
  hibernateSpellcheck?: boolean
  onHibernateSpellcheckChange?: (enabled: boolean) => void
  workspaceMode?: WorkspaceMode
  workspaceLayouts?: Record<WorkspaceMode, WorkspaceLayout>
  onSaveWorkspaceLayout?: (mode: WorkspaceMode, layout: WorkspaceLayout) => void
  onResetWorkspaceLayout?: (mode: WorkspaceMode) => void
  panelPresentation?: PanelPresentation
  onPanelPresentationChange?: (presentation: PanelPresentation) => void
  journey?: JourneySnapshot
  timeToFirstEditMs?: number | null
  timeToFirstExportMs?: number | null
  onResetJourney?: () => void
  workspaceChrome?: WorkspaceChromePrefs
  onPatchWorkspaceChrome?: (patch: Partial<WorkspaceChromePrefs>) => void
  onOpenSupport?: () => void
  onOpenNoteHistory: () => void
  onOpenCanvas: () => void
  onOpenGitPanel: () => void
  onOpenGoogleWorkspace?: (kind: 'collaboration' | 'planner' | 'gmail') => void
  gmailEnabled?: boolean
  theme?: AppTheme
  appearance?: AppearanceMode
  onThemeChange?: (theme: AppTheme) => void
  onAppearanceChange?: (appearance: AppearanceMode) => void
  onManagePalettes?: () => void
  onReplayOnboarding?: () => void
  spellcheckLocale?: string
  onSpellcheckLocaleChange?: (locale: string) => void
  languageToolEndpoint?: string
  onLanguageToolEndpointChange?: (endpoint: string) => void
}

type SettingsTab = 'general' | 'appearance' | 'workspace' | 'integrations' | 'shortcuts' | 'advanced'

const SETTINGS_TABS: Array<{ id: SettingsTab; labelKey: string; helpTopic: string }> = [
  { id: 'general', labelKey: 'settingsPanel.tabs.general', helpTopic: 'settings' },
  { id: 'appearance', labelKey: 'settingsPanel.tabs.appearance', helpTopic: 'appearance' },
  { id: 'workspace', labelKey: 'settingsPanel.tabs.workspace', helpTopic: 'workspace-chrome' },
  { id: 'integrations', labelKey: 'settingsPanel.tabs.integrations', helpTopic: 'integrations' },
  { id: 'shortcuts', labelKey: 'settingsPanel.tabs.shortcuts', helpTopic: 'shortcuts' },
  { id: 'advanced', labelKey: 'settingsPanel.tabs.advanced', helpTopic: 'advanced' },
]

/** Renders the tabbed application and vault settings surface. */
function SettingsPanelImpl({
  backup,
  vaultOpen,
  vaultId,
  systemInfo,
  diagnosticsOptIn,
  onDiagnosticsOptInChange,
  grammarEnabled,
  agentAccess,
  aiProvider,
  aiEndpoint,
  aiModel,
  aiHasApiKey,
  aiBusy,
  aiLastError,
  aiHttpWarning = null,
  onAiProviderChange,
  onAiEndpointChange,
  onAiModelChange,
  onAiSaveApiKey,
  onAiClearApiKey,
  nativeReady,
  headlessEngine,
  onHeadlessEngineChange,
  daemonVersion,
  daemonError,
  onRefreshDaemon,
  onStartDaemon,
  activePath = null,
  activeNoteVaultId = null,
  externalChangeConflict = null,
  onClose,
  onConfigSaved,
  workspaceMode = 'writing',
  workspaceLayouts,
  onSaveWorkspaceLayout,
  onResetWorkspaceLayout,
  panelPresentation = 'modal',
  onPanelPresentationChange,
  journey,
  timeToFirstEditMs = null,
  timeToFirstExportMs = null,
  onResetJourney,
  workspaceChrome,
  onPatchWorkspaceChrome,
  onOpenSupport,
  onOpenNoteHistory,
  onOpenCanvas,
  onOpenGitPanel,
  onOpenGoogleWorkspace,
  gmailEnabled,
  theme = 'light',
  appearance = 'system',
  onThemeChange,
  onAppearanceChange,
  onManagePalettes,
  onReplayOnboarding,
  spellcheckLocale = 'en-US',
  onSpellcheckLocaleChange,
  languageToolEndpoint = 'http://localhost:8010/v2/check',
  onLanguageToolEndpointChange,
}: SettingsPanelProps) {
  const { locale, t, changeLocale, supportedLocales, localeLabels } = useI18n()
  const selectedSpellcheckLocale = resolveHunspellLocale(spellcheckLocale)
  const settingsTabs = useMemo(() => SETTINGS_TABS.map((entry) => ({ id: entry.id, label: t(entry.labelKey), helpTopic: entry.helpTopic })), [t])
  const [activeTab, setActiveTab] = useState<SettingsTab>('general')
  const [config, setConfig] = useState<VaultConfig>(DEFAULT_VAULT_CONFIG)
  const [graphDraft, setGraphDraft] = useState<string | null>(null)
  const graphText = (config.graph_groups ?? []).map(group => `${group.tag_prefix},${group.color}`).join('\n')
  const [configBaseline, setConfigBaseline] = useState<VaultConfig>(DEFAULT_VAULT_CONFIG)
  const [configLoadedForVaultId, setConfigLoadedForVaultId] = useState<string | null>(null)
  const [configLoadError, setConfigLoadError] = useState<{ vaultId: string; message: string } | null>(null)
  const [configReloadToken, setConfigReloadToken] = useState(0)
  const [status, setStatus] = useState('')
  const [pendingCloseVaultId, setPendingCloseVaultId] = useState<string | null>(null)
  const configReady = Boolean(vaultOpen && vaultId && configLoadedForVaultId === vaultId)
  const configDirty = configReady && (graphDraft !== null || !valuesEqual(config, configBaseline))
  const discardPromptOpen = Boolean(configDirty && vaultId && pendingCloseVaultId === vaultId)
  const visibleConfigLoadError = configLoadError?.vaultId === vaultId ? configLoadError.message : null

  const dailyNotePreview = useMemo(() => {
    const today = formatLocalDate()
    return planDailyNotePreview(config.daily_note, today)
  }, [config.daily_note])

  useEffect(() => {
    if (!vaultOpen || !vaultId || !nativeReady) return

    let cancelled = false
    void vaultLoadConfig(vaultId)
      .then((loaded) => {
        if (cancelled) return
        const nextConfig = { ...DEFAULT_VAULT_CONFIG, ...mergeLoadedVaultConfig(loaded) }
        setConfigBaseline(nextConfig)
        setConfig(nextConfig)
        setGraphDraft(null)
        setConfigLoadedForVaultId(vaultId)
        setConfigLoadError(null)
        setStatus(t('settingsPanel.configLoaded'))
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setConfigLoadedForVaultId(null)
        setConfigLoadError({
          vaultId,
          message: error instanceof Error ? error.message : t('settingsPanel.configReadFailed'),
        })
        setStatus(t('settingsPanel.configUnchanged'))
      })
    return () => {
      cancelled = true
    }
  }, [configReloadToken, nativeReady, t, vaultId, vaultOpen])

  const retryConfigLoad = () => {
    setConfigBaseline(DEFAULT_VAULT_CONFIG)
    setConfig(DEFAULT_VAULT_CONFIG)
    setConfigLoadedForVaultId(null)
    setConfigLoadError(null)
    setStatus('')
    setConfigReloadToken((value) => value + 1)
  }

  const saveConfig = async () => {
    if (!nativeReady || !configReady) return
    setStatus(t('settingsPanel.saving'))
    try {
      const baseline = configBaseline
      const edited = structuredClone(config)
      if (graphDraft !== null) {
        edited.graph_groups = graphDraft.split('\n').filter(line => line.trim()).map(line => {
          const separator = line.indexOf(',')
          const tag_prefix = line.slice(0, separator).trim()
          const color = line.slice(separator + 1).trim()
          if (separator < 1 || !tag_prefix || !color || !CSS.supports('color', color)) {
            throw new Error(t('settings.graphGroupsDescription'))
          }
          return { tag_prefix, color }
        })
      }
      if (!valuesEqual(edited.extra_roots, baseline.extra_roots)) {
        edited.extra_roots = edited.extra_roots?.map(root => root.trim()).filter(Boolean)
      }
      const optionalPath = (value: string | null | undefined, previous: string | null | undefined) =>
        value === previous ? value ?? null : value?.trim() || null
      edited.daily_note.template_path = optionalPath(edited.daily_note.template_path, baseline.daily_note.template_path)
      if (edited.inbox) edited.inbox.new_note_directory = optionalPath(edited.inbox.new_note_directory, baseline.inbox?.new_note_directory)
      if (edited.export.export_on_save) edited.export.export_on_save.profile_id = optionalPath(edited.export.export_on_save.profile_id, baseline.export.export_on_save?.profile_id)
      if (edited.writing_targets) edited.writing_targets.history_path = optionalPath(edited.writing_targets.history_path, baseline.writing_targets?.history_path)
      const saved = await mutateVaultConfig((current) => mergeEditedVaultConfig(current, baseline, edited), vaultId)
      setConfigBaseline(saved)
      setConfig(current => current === config ? saved : current)
      setGraphDraft(current => current === graphDraft ? null : current)
      setPendingCloseVaultId(null)
      setStatus(t('settingsPanel.configSaved'))
      onConfigSaved?.()
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t('settingsPanel.configSaveFailed'))
    }
  }

  const handleTabChange = useCallback((tab: string) => setActiveTab(tab as SettingsTab), [])
  const requestClose = useCallback(() => {
    if (configDirty && vaultId) {
      setPendingCloseVaultId(vaultId)
      return
    }
    onClose()
  }, [configDirty, onClose, vaultId])

  return (
    <UnifiedPanelShell
      title={t('settings.title')}
      icon={<Settings size={18} />}
      ariaLabel={t('settings.title')}
      helpTopic="settings"
      onClose={requestClose}
      presentation="modal"
      className="settings-panel knowledge-filters-panel"
      wide
      tabs={settingsTabs}
      activeTab={activeTab}
      onTabChange={handleTabChange}
      footer={
        discardPromptOpen ? (
          <MutationConfirmation
            ariaLabel={t('settings.unsavedConfig')}
            message={t('settings.unsavedConfigMessage')}
            confirmLabel={t('settings.discardChanges')}
            onCancel={() => setPendingCloseVaultId(null)}
            onConfirm={() => {
              setPendingCloseVaultId(null)
              onClose()
            }}
            className="settings-unsaved-confirmation"
          />
        ) : (configReady && vaultOpen && nativeReady && configDirty ? (
          <div className="settings-footer-actions" role="group" aria-label={t('settingsPanel.vaultSaveStatusAria')}>
            <div className="settings-save-scope">
              <strong>{t('settingsPanel.vaultManualSave')}</strong>
              <span className="settings-status" role="status">{t('settings.unsavedConfig')}</span>
              {status && status !== t('settingsPanel.configLoaded') && status !== t('settingsPanel.configSaved') ? (
                <span className="settings-save-outcome" role={status === t('settingsPanel.saving') ? 'status' : 'alert'}>
                  {status}
                </span>
              ) : null}
            </div>
            <button type="button" className="primary-button" onClick={() => void saveConfig()}>
              {t('settingsPanel.saveVaultConfig')}
            </button>
          </div>
        ) : configReady && status === t('settingsPanel.configSaved') ? (
          <p className="settings-save-confirmation" role="status">{status}</p>
        ) : null)
      }
    >
      <div
        className="settings-tab-pane"
        hidden={activeTab !== 'general'}
        style={activeTab !== 'general' ? { display: 'none' } : undefined}
      >
        <p className="settings-persistence-note" role="note">
          {t('settingsPanel.persistence')}
        </p>

          {vaultOpen && nativeReady ? (
            visibleConfigLoadError ? (
              <section className="settings-section" aria-labelledby="vault-config-error-heading">
                <h3 id="vault-config-error-heading">{t('settingsPanel.configUnavailable')}</h3>
                <p className="settings-status warn" role="alert">
                  {t('settingsPanel.configNotOverwritten', { error: visibleConfigLoadError })}
                </p>
                <button type="button" className="toolbar-button" onClick={retryConfigLoad}>
                  {t('settingsPanel.retryConfig')}
                </button>
              </section>
            ) : configReady ? (
              <VaultConfigSettingsSection
                graphText={graphDraft ?? graphText}
                onGraphText={raw => setGraphDraft(raw === graphText ? null : raw)}
                config={config}
                setConfig={setConfig}
                dailyNotePreview={dailyNotePreview}
                status={status}
                onSave={saveConfig}
              />
            ) : (
              <p className="empty-state" role="status">{t('settingsPanel.loadingConfig')}</p>
            )
          ) : null}

          {vaultOpen && nativeReady ? <VaultBackupSettings key={vaultId ?? 'closed'} backup={backup} vaultId={vaultId} activePath={activePath} activeNoteVaultId={activeNoteVaultId} externalChangeConflict={externalChangeConflict} settingsDirty={configDirty} onOpenNoteHistory={onOpenNoteHistory} onOpenCanvas={onOpenCanvas} onOpenGitPanel={() => { onClose(); onOpenGitPanel() }} onOpenExternalConflict={onClose} /> : null}

          <div className="settings-section">
            <h3>{t('settingsPanel.spellcheckGrammar')}</h3>
            <label className="settings-field">
              {t('settingsPanel.spellcheckLocale')}
              <select
                value={selectedSpellcheckLocale}
                onChange={(event) => onSpellcheckLocaleChange?.(event.target.value)}
              >
                {SUPPORTED_LOCALES.map((loc) => (
                  <option key={loc} value={loc}>{loc}</option>
                ))}
              </select>
            </label>
            <p className="health-subtitle">
              {t('settingsPanel.spellcheckHelp')}
            </p>
            <label className="settings-field">
              {t('settingsPanel.languageToolEndpoint')}
              <input
                value={languageToolEndpoint}
                placeholder="http://localhost:8010/v2/check"
                onChange={(event) => onLanguageToolEndpointChange?.(event.target.value)}
              />
            </label>
            <p className="health-subtitle">
              {t('settingsPanel.languageToolHelp')}
            </p>
          </div>

          <div className="settings-section">
            <h3>{t('settings.language')}</h3>
            <label className="settings-field">
              <span>{t('settings.displayLanguage')}</span>
              <select value={locale} onChange={(event) => changeLocale(event.target.value as typeof locale)}>
                {supportedLocales.map((entry) => (
                  <option key={entry} value={entry}>{localeLabels[entry] ?? entry}</option>
                ))}
              </select>
            </label>
          </div>

          {onReplayOnboarding ? (
            <div className="settings-section">
              <h3>{t('settingsPanel.productTour')}</h3>
              <p className="health-subtitle">{t('settingsPanel.productTourHelp')}</p>
              <button type="button" className="toolbar-button" onClick={onReplayOnboarding}>
                {t('appearanceSettings.replayTour')}
              </button>
            </div>
          ) : null}

          <div className="settings-section">
            <h3>{t('settingsPanel.support')}</h3>
            <p className="health-subtitle">{t('settingsPanel.supportHelp')}</p>
            {onOpenSupport ? (
              <button type="button" className="toolbar-button" onClick={onOpenSupport}>{t('settingsPanel.openSupport')}</button>
            ) : null}
          </div>
      </div>

      <div
        className="settings-tab-pane"
        hidden={activeTab !== 'appearance'}
        style={activeTab !== 'appearance' ? { display: 'none' } : undefined}
      >
        {workspaceChrome && onPatchWorkspaceChrome ? (
          <AppearanceSettingsSection
            workspaceChrome={workspaceChrome}
            onPatchWorkspaceChrome={onPatchWorkspaceChrome}
            theme={theme}
            appearance={appearance}
            onThemeChange={onThemeChange}
            onAppearanceChange={onAppearanceChange}
            onManagePalettes={onManagePalettes}
          />
        ) : null}
      </div>

      <div
        className="settings-tab-pane"
        data-help-topic="integrations"
        hidden={activeTab !== 'integrations'}
        style={activeTab !== 'integrations' ? { display: 'none' } : undefined}
      >
        {vaultOpen && nativeReady && configReady ? (
          <GoogleIntegrationSettingsSection key={`${vaultId}:${gmailEnabled !== false}`} config={config} setConfig={setConfig} vaultId={vaultId!} onOpenGoogleWorkspace={onOpenGoogleWorkspace} gmailEnabled={gmailEnabled} workspaceLaunchDisabled={configDirty} />
        ) : vaultOpen && nativeReady ? (
          <p className="empty-state" role="status">{t('settingsPanel.integrationsNeedConfig')}</p>
        ) : (
          <p className="empty-state">{t('settingsPanel.integrationsNeedVault')}</p>
        )}
        <AiProviderSettings
          grammarEndpoint={grammarEnabled ? languageToolEndpoint : undefined}
          agentAccess={agentAccess}
          vaultConfig={configReady ? configBaseline : undefined}
          provider={aiProvider}
          endpoint={aiEndpoint}
          model={aiModel}
          hasApiKey={aiHasApiKey}
          busy={aiBusy}
          lastError={aiLastError}
          httpWarning={aiHttpWarning}
          onProviderChange={onAiProviderChange}
          onEndpointChange={onAiEndpointChange}
          onModelChange={onAiModelChange}
          onSaveApiKey={onAiSaveApiKey}
          onClearApiKey={onAiClearApiKey}
        />
      </div>

      <div
        className="settings-tab-pane"
        hidden={activeTab !== 'workspace'}
        style={activeTab !== 'workspace' ? { display: 'none' } : undefined}
      >
          <div className="settings-section">
            <h3>{t('settingsPanel.workspaceLayout')}</h3>
            <label className="settings-field">
              {t('settingsPanel.panelPresentation')}
              <select
                value={panelPresentation}
                onChange={(event) => onPanelPresentationChange?.(event.target.value as PanelPresentation)}
              >
                <option value="modal">{t('settingsPanel.modal')}</option>
                <option value="dock-right">{t('settingsPanel.dockRight')}</option>
              </select>
            </label>
            {workspaceLayouts && onSaveWorkspaceLayout && onResetWorkspaceLayout ? (
              <>
                <p className="health-subtitle">
                  {t('settingsPanel.savedLayout', { mode: workspaceMode })}
                </p>
                <label className="diagnostics-opt-in">
                  <input
                    type="checkbox"
                    checked={workspaceLayouts[workspaceMode]?.splitPreview ?? false}
                    onChange={(event) =>
                      onSaveWorkspaceLayout(workspaceMode, {
                        ...workspaceLayouts[workspaceMode],
                        splitPreview: event.target.checked,
                      })
                    }
                  />
                  <span>{t('settingsPanel.splitPreview')}</span>
                </label>
                <label className="diagnostics-opt-in">
                  <input
                    type="checkbox"
                    checked={workspaceLayouts[workspaceMode]?.showStickies ?? false}
                    onChange={(event) =>
                      onSaveWorkspaceLayout(workspaceMode, {
                        ...workspaceLayouts[workspaceMode],
                        showStickies: event.target.checked,
                      })
                    }
                  />
                  <span>{t('settingsPanel.showStickies')}</span>
                </label>
                <label className="settings-field">
                  {t('settingsPanel.graphDepth')}
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={workspaceLayouts[workspaceMode]?.graphDepth ?? DEFAULT_WORKSPACE_LAYOUTS[workspaceMode].graphDepth}
                    onChange={(event) =>
                      onSaveWorkspaceLayout(workspaceMode, {
                        ...workspaceLayouts[workspaceMode],
                        graphDepth: Number(event.target.value),
                      })
                    }
                  />
                </label>
                <button type="button" className="toolbar-button" onClick={() => onResetWorkspaceLayout(workspaceMode)}>
                  {t('settingsPanel.resetLayout', { mode: workspaceMode })}
                </button>
                <LayoutPresetGallery
                  current={workspaceLayouts[workspaceMode]}
                  onApply={(preset) => onSaveWorkspaceLayout(workspaceMode, preset.layout)}
                />
              </>
            ) : null}
          </div>

          {workspaceChrome && onPatchWorkspaceChrome ? (
            <WorkspaceChromeSettingsSection
              workspaceChrome={workspaceChrome}
              onPatchWorkspaceChrome={onPatchWorkspaceChrome}
            />
          ) : null}

      </div>

      <div
        className="settings-tab-pane"
        hidden={activeTab !== 'shortcuts'}
        style={activeTab !== 'shortcuts' ? { display: 'none' } : undefined}
      >
        <KeyboardShortcutsSettingsSection />
      </div>

      <div
        className="settings-tab-pane"
        hidden={activeTab !== 'advanced'}
        style={activeTab !== 'advanced' ? { display: 'none' } : undefined}
      >
        <AdvancedSettingsSection
          active={activeTab === 'advanced'}
          vaultOpen={vaultOpen}
          nativeReady={nativeReady}
          systemInfo={systemInfo}
          diagnosticsOptIn={diagnosticsOptIn}
          onDiagnosticsOptInChange={onDiagnosticsOptInChange}
          headlessEngine={headlessEngine}
          onHeadlessEngineChange={onHeadlessEngineChange}
          daemonVersion={daemonVersion}
          daemonError={daemonError}
          onRefreshDaemon={onRefreshDaemon}
          onStartDaemon={onStartDaemon}
          activePath={activePath}
          journey={journey}
          timeToFirstEditMs={timeToFirstEditMs}
          timeToFirstExportMs={timeToFirstExportMs}
          onResetJourney={onResetJourney}
        />

      </div>
    </UnifiedPanelShell>
  )
}

export const SettingsPanel = memo(SettingsPanelImpl)
