import { memo, useState, type Dispatch, type SetStateAction } from 'react'

import { DEFAULT_VAULT_CONFIG } from '../lib/settingsDefaults'
import type { VaultConfig } from '../types/vault'
import { useI18n } from '../lib/i18n'

interface VaultConfigSettingsSectionProps {
  graphText: string
  onGraphText: (raw: string) => void
  config: VaultConfig
  setConfig: Dispatch<SetStateAction<VaultConfig>>
  dailyNotePreview: { path: string; title: string }
  status?: string
  onSave?: () => Promise<void>
}

/** Owns editable vault workflow/export settings; persistence remains in SettingsPanel. */
export const VaultConfigSettingsSection = memo(function VaultConfigSettingsSection({
  config,
  setConfig,
  dailyNotePreview,
  graphText,
  onGraphText,
}: VaultConfigSettingsSectionProps) {
  const { t, locale } = useI18n()
  const searchLabel = { en: 'Find vault settings', de: 'Tresoreinstellungen suchen', fa: 'جستجوی تنظیمات خزانه' }[locale]
  const [query, setQuery] = useState('')
  const filter = query.trim().toLocaleLowerCase()
  const matches = (...labels: string[]) => !filter || labels.some(label => label.toLocaleLowerCase().includes(filter))

  const visible = {
    daily: matches(t('settings.dailyNoteDirectory'), t('settings.filenameFormat'), t('settings.titleFormat'), t('settings.dailyTemplatePath'), t('settings.templatesDirectory')),
    inbox: matches(t('settings.inboxWorkflow'), t('settings.enableInboxTriage'), t('settings.inboxPeriod'), t('settings.inboxPeriods.all'), t('settings.inboxPeriods.week'), t('settings.inboxPeriods.month'), t('settings.inboxPeriods.quarter'), t('settings.newNoteDirectory'), t('settings.autoAdvance'), t('settings.noteTypesDirectory')),
    exports: matches(t('settings.exportDefaults'), t('settings.exportDefaultsDescription'), t('settings.bibliographyPath'), t('settings.cslStylePath'), t('settings.exportOnSave'), t('settings.exportOnSaveProfile')),
    targets: matches(t('settings.writingTargets'), t('settings.dailyWordTarget'), t('settings.statsHistoryPath')),
    graph: matches(t('settings.graphGroups'), t('settings.graphGroupsDescription')),
    canvas: matches(t('settings.canvasCollaboration'), t('settings.enableCrdtSync')),
    roots: matches(t('settings.extraScanRoots'), t('settings.extraScanRootsDescription')),
  }
  const noResults = { en: 'No matching settings', de: 'Keine passenden Einstellungen', fa: 'تنظیماتی یافت نشد' }[locale]

  return (
    <div className="settings-section">
      <h3>{t('settings.vaultConfig')}</h3>
      <input className="vault-setting-search" type="search" aria-label={searchLabel} placeholder={searchLabel} value={query} onChange={event => setQuery(event.target.value)} />
      {!Object.values(visible).some(Boolean) && <p role="status">{noResults}</p>}
      <div hidden={!visible.daily}>
      <label className="settings-field">
        {t('settings.dailyNoteDirectory')}
        <input
          value={config.daily_note.directory}
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              daily_note: { ...current.daily_note, directory: event.target.value },
            }))
          }
        />
      </label>
      <label className="settings-field">
        {t('settings.filenameFormat')}
        <input
          value={config.daily_note.filename_format}
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              daily_note: { ...current.daily_note, filename_format: event.target.value },
            }))
          }
        />
      </label>
      <label className="settings-field">
        {t('settings.titleFormat')}
        <input
          value={config.daily_note.title_format}
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              daily_note: { ...current.daily_note, title_format: event.target.value },
            }))
          }
        />
      </label>
      <p className="settings-preview" role="status">
        {t('settings.dailyNotePreview', { path: dailyNotePreview.path, title: dailyNotePreview.title })}
      </p>
      <label className="settings-field">
        {t('settings.dailyTemplatePath')}
        <input
          value={config.daily_note.template_path ?? ''}
          placeholder=".scriptor/templates/daily.md"
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              daily_note: {
                ...current.daily_note,
                template_path: event.target.value || null,
              },
            }))
          }
        />
      </label>
      <label className="settings-field">
        {t('settings.templatesDirectory')}
        <input
          value={config.templates_directory}
          onChange={(event) =>
            setConfig((current) => ({ ...current, templates_directory: event.target.value }))
          }
        />
      </label>
      </div>
      <details className="vault-setting-group" hidden={!visible.inbox} open={Boolean(filter)}>
        <summary>{t('settings.inboxWorkflow')}</summary>
      <label className="settings-checkbox">
        <input
          type="checkbox"
          checked={config.inbox?.enabled !== false}
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              inbox: { ...DEFAULT_VAULT_CONFIG.inbox!, ...current.inbox, enabled: event.target.checked },
            }))
          }
        />
        {t('settings.enableInboxTriage')}
      </label>
      <label className="settings-field">
        {t('settings.inboxPeriod')}
        <select
          value={config.inbox?.period ?? 'all'}
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              inbox: {
                ...DEFAULT_VAULT_CONFIG.inbox!,
                ...current.inbox,
                period: event.target.value as 'week' | 'month' | 'quarter' | 'all',
              },
            }))
          }
        >
          <option value="all">{t('settings.inboxPeriods.all')}</option>
          <option value="week">{t('settings.inboxPeriods.week')}</option>
          <option value="month">{t('settings.inboxPeriods.month')}</option>
          <option value="quarter">{t('settings.inboxPeriods.quarter')}</option>
        </select>
      </label>
      <label className="settings-field">
        {t('settings.newNoteDirectory')}
        <input
          value={config.inbox?.new_note_directory ?? ''}
          placeholder="inbox"
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              inbox: {
                ...DEFAULT_VAULT_CONFIG.inbox!,
                ...current.inbox,
                new_note_directory: event.target.value || null,
              },
            }))
          }
        />
      </label>
      <label className="settings-checkbox">
        <input
          type="checkbox"
          checked={config.workflow?.auto_advance_inbox_after_organize === true}
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              workflow: {
                ...DEFAULT_VAULT_CONFIG.workflow!,
                ...current.workflow,
                auto_advance_inbox_after_organize: event.target.checked,
              },
            }))
          }
        />
        {t('settings.autoAdvance')}
      </label>
      <label className="settings-field">
        {t('settings.noteTypesDirectory')}
        <input
          value={config.note_types?.directory ?? 'type'}
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              note_types: { directory: event.target.value },
            }))
          }
        />
      </label>
      </details>
      <details className="vault-setting-group" hidden={!visible.exports} open={Boolean(filter)}>
        <summary>{t('settings.exportDefaults')}</summary>
      <p className="health-subtitle">{t('settings.exportDefaultsDescription')}</p>
      <label className="settings-field">
        {t('settings.bibliographyPath')}
        <input
          value={config.export.bibliography_path}
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              export: { ...current.export, bibliography_path: event.target.value },
            }))
          }
        />
      </label>
      <label className="settings-field">
        {t('settings.cslStylePath')}
        <input
          value={config.export.csl_style_path}
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              export: { ...current.export, csl_style_path: event.target.value },
            }))
          }
        />
      </label>
      <label className="diagnostics-opt-in">
        <input
          type="checkbox"
          checked={config.export.export_on_save?.enabled ?? false}
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              export: {
                ...current.export,
                export_on_save: {
                  enabled: event.target.checked,
                  profile_id: current.export.export_on_save?.profile_id ?? 'html',
                },
              },
            }))
          }
        />
        <span>{t('settings.exportOnSave')}</span>
      </label>
      <label className="settings-field">
        {t('settings.exportOnSaveProfile')}
        <input
          value={config.export.export_on_save?.profile_id ?? ''}
          placeholder="html"
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              export: {
                ...current.export,
                export_on_save: {
                  enabled: current.export.export_on_save?.enabled ?? false,
                  profile_id: event.target.value || null,
                },
              },
            }))
          }
        />
      </label>
      </details>
      <details className="vault-setting-group" hidden={!visible.targets} open={Boolean(filter)}>
        <summary>{t('settings.writingTargets')}</summary>
      <label className="settings-field">
        {t('settings.dailyWordTarget')}
        <input
          type="number"
          min={0}
          step={50}
          value={config.writing_targets?.daily_words ?? 500}
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              writing_targets: {
                ...current.writing_targets,
                daily_words: Number(event.target.value),
                history_path: current.writing_targets?.history_path ?? '.scriptor/stats-history.json',
              },
            }))
          }
        />
      </label>
      <label className="settings-field">
        {t('settings.statsHistoryPath')}
        <input
          value={config.writing_targets?.history_path ?? ''}
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              writing_targets: {
                daily_words: current.writing_targets?.daily_words ?? 500,
                history_path: event.target.value || null,
              },
            }))
          }
        />
      </label>
      </details>
      <details className="vault-setting-group" hidden={!visible.graph} open={Boolean(filter)}>
        <summary>{t('settings.graphGroups')}</summary>
      <p className="health-subtitle">{t('settings.graphGroupsDescription')}</p>
      <textarea
        className="settings-textarea"
        rows={4}
        aria-label={t('settings.graphGroups')}
        value={graphText}
        onChange={(event) => onGraphText(event.target.value)}
      />
      </details>
      <details className="vault-setting-group" hidden={!visible.canvas} open={Boolean(filter)}>
        <summary>{t('settings.canvasCollaboration')}</summary>
      <label className="diagnostics-opt-in">
        <input
          type="checkbox"
          checked={config.canvas?.crdt_enabled ?? false}
          onChange={(event) =>
            setConfig((current) => ({
              ...current,
              canvas: { crdt_enabled: event.target.checked },
            }))
          }
        />
        <span>{t('settings.enableCrdtSync')}</span>
      </label>
      </details>
      <details className="vault-setting-group" hidden={!visible.roots} open={Boolean(filter)}>
        <summary>{t('settings.extraScanRoots')}</summary>
      <p className="health-subtitle">{t('settings.extraScanRootsDescription')}</p>
      <textarea
        className="settings-textarea"
        rows={3}
        aria-label={t('settings.extraScanRoots')}
        value={(config.extra_roots ?? []).join('\n')}
        onChange={(event) =>
          setConfig((current) => ({
            ...current,
            extra_roots: event.target.value.split('\n'),
          }))
        }
      />
      </details>
      <small className="health-subtitle">{t('settings.vaultConfigStored')}</small>
    </div>
  )
})
