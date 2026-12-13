import { memo, useEffect, useMemo, useState } from 'react'
import { FileOutput, FolderOutput, Globe, History, Loader2 } from 'lucide-react'

import type { ExportProfile } from '@scriptor/core/contracts/export'
import type { DqlResultRow, CodeChunkRunResult } from '@scriptor/renderer'

import { exportTextPack } from '../bridge/commands/export'
import { ExportPreflightPreview } from './ExportPreflightPreview'
import { OfflinePdfNotices } from './OfflinePdfNotices'
import { ExportPrintPreview } from './ExportPrintPreview'
import { UnifiedPanelShell } from './chrome/UnifiedPanelShell'
import { supportsPrintPagePreview } from '@scriptor/export'
import { formatBadgeFor } from '../lib/exportProfileFormat'
import type { ExportJobOutput, ExportJobRecord } from '../types/vault'
import { useLatexCompiler, type LatexCompilerConfig } from '../hooks/useLatexCompiler'

interface PublishCenterProps {
  vaultId?: string
  activePath: string | null
  draftMarkdown: string
  previewProps: {
    fetchNote?: (target: string) => Promise<string | null>
    readVaultText?: (path: string) => Promise<string | null>
    executeDql?: (query: string) => Promise<DqlResultRow[]>
    runCodeChunk?: (language: string, code: string) => Promise<CodeChunkRunResult>
    postProcessHtml?: (html: string) => string
    renderPlantUmlLocal?: (source: string) => Promise<string | null>
  }
  exportProfiles: ExportProfile[]
  exportHistory: ExportJobRecord[]
  exportResult: ExportJobOutput | null
  isExporting: boolean
  nativeReady: boolean
  latexConfig?: LatexCompilerConfig | null
  onClose: () => void
  onExport: (profileId: string, dryRun?: boolean) => void
  onCancelExport: () => void
  onOpenPublishingStudio?: () => void
}

function formatStatus(entry: ExportJobRecord): string {
  if (entry.status === 'running') return 'Running…'
  if (entry.status === 'success') return 'Success'
  if (entry.status === 'dry-run') return 'Dry run'
  if (entry.status === 'cancelled') return 'Cancelled'
  if (entry.status === 'error') return 'Failed'
  return entry.status
}

/** Renders note export and LaTeX compilation; site publishing lives in the Publishing studio. */
export const PublishCenter = memo(function PublishCenter({
  vaultId,
  activePath,
  draftMarkdown,
  previewProps,
  exportProfiles,
  exportHistory,
  exportResult,
  isExporting,
  nativeReady,
  latexConfig = null,
  onClose,
  onExport,
  onCancelExport,
  onOpenPublishingStudio,
}: PublishCenterProps) {
  const [packing, setPacking] = useState(false)
  const [packMessage, setPackMessage] = useState('')
  const [packError, setPackError] = useState('')
  const pack = async () => {
    if (!activePath || !vaultId || packing) return
    setPacking(true)
    setPackError('')
    setPackMessage('')
    try {
      const count = await exportTextPack(activePath, vaultId)
      if (count !== null) setPackMessage(`Saved a TextPack with ${count} ${count === 1 ? 'image' : 'images'}.`)
    } catch (error) {
      setPackError(error instanceof Error ? error.message : String(error))
    } finally { setPacking(false) }
  }
  const latex = useLatexCompiler({ config: latexConfig ?? undefined })
  const [selectedProfileId, setSelectedProfileId] = useState('pdf-offline')
  const selectedProfile = exportProfiles.find(profile => profile.id === selectedProfileId)
    ?? exportProfiles.find(profile => profile.id === 'pdf-offline')
    ?? exportProfiles[0]
  const orderedProfiles = useMemo(() =>
    [...exportProfiles].sort((a, b) => Number(b.id === 'pdf-offline') - Number(a.id === 'pdf-offline')),
  [exportProfiles])
  const offlineRunning = isExporting && exportHistory.some(entry => entry.status === 'running' && entry.profile_label === 'PDF · Offline')
  const translationRunning = isExporting && exportHistory.some(entry => entry.status === 'running' && exportProfiles.some(profile => profile.id === 'pdf-translate' && profile.label === entry.profile_label))
  const isTexDocument = Boolean(activePath && /\.(tex|ltx)$/i.test(activePath))
  const [latexOptionsOpen, setLatexOptionsOpen] = useState(isTexDocument)
  useEffect(() => { setLatexOptionsOpen(isTexDocument) }, [isTexDocument])

  const subtitle = useMemo(() => {
    if (!activePath) return 'Open a note to export it.'
    if (isExporting) return `Exporting ${activePath}…`
    return `Active note: ${activePath}`
  }, [activePath, isExporting])

  const preflightProfileLabel = useMemo(() => {
    if (!exportResult?.dry_run) return null
    const match = exportHistory.find((entry) => entry.result?.job_id === exportResult.job_id)
    return match?.profile_label ?? exportResult.format
  }, [exportHistory, exportResult])

  const preflightProfile = useMemo(() => {
    if (!preflightProfileLabel) return null
    return exportProfiles.find((profile) => profile.label === preflightProfileLabel) ?? null
  }, [exportProfiles, preflightProfileLabel])

  return (
    <UnifiedPanelShell
      title="Export & publish"
      subtitle={subtitle}
      icon={<FileOutput size={18} />}
      ariaLabel="Export & publish"
      helpTopic="export"
      onClose={onClose}
      className="publish-center-panel knowledge-filters-panel"
      wide
      headerActions={
        isExporting && !offlineRunning && !translationRunning ? (
          <button type="button" className="toolbar-button" onClick={onCancelExport}>
            Cancel export
          </button>
        ) : null
      }
      // No footer: the header subtitle already carries the active note, and it
      // becomes the live `Exporting …` line while a run is in progress. The
      // header's own `headerActions` slot carries Cancel, so a footer would only
      // ever have repeated one of the two.
      footer={null}
    >
      <div className="publish-center-grid">
        <section className="publish-center-section" aria-labelledby="export-files-heading">
          <h3 id="export-files-heading">
            <FileOutput size={16} aria-hidden="true" />
            Export this note
          </h3>
          <p className="health-subtitle">
            Choose a format. Save folders are configured per format; offline PDF needs no internet connection.
          </p>
          <div className="publish-format-workflow">
            <label className="publish-format-picker">
              Export format
              <select aria-label="Export format" value={selectedProfile?.id ?? ''}
                disabled={!selectedProfile || isExporting}
                onChange={event => setSelectedProfileId(event.target.value)}>
                {orderedProfiles.map(profile => <option key={profile.id} value={profile.id}>
                  {profile.label}{formatBadgeFor(profile) ? ` (${formatBadgeFor(profile)})` : ''}
                </option>)}
              </select>
            </label>
            {selectedProfile ? (
              <div className="publish-format-selection" aria-live="polite">
                <div className="publish-format-selection-label">
                  <strong>{selectedProfile.label}</strong>
                  {selectedProfile.id === 'pdf-offline'
                    ? <span className="publish-recommended-chip">Recommended PDF</span>
                    : null}
                </div>
                <p className="health-subtitle">
                  {selectedProfile.id === 'pdf-offline'
                    ? 'Creates a PDF on this device without an external typesetting service.'
                    : selectedProfile.id === 'pdf-print'
                      ? 'Standard PDF via Pandoc; requires a configured PDF engine.'
                      : selectedProfile.id === 'pdf-typst'
                        ? 'PDF via the Typst engine; requires Typst to be installed.'
                        : selectedProfile.id === 'pdf-translate'
                          ? 'Translate a PDF using the configured external translation tool.'
                          : 'Export the active document using this format.'}
                </p>
                <div className="publish-format-destination">
                  <FolderOutput size={14} aria-hidden="true" />
                  <span>Save folder:</span>
                  <code title={selectedProfile.outputDirectory}>{selectedProfile.outputDirectory}</code>
                </div>
                <div className="publish-profile-actions">
                  {selectedProfile.id !== 'pdf-offline' && selectedProfile.id !== 'pdf-translate' ? (
                    <button type="button" className="toolbar-button"
                      disabled={!activePath || isExporting}
                      title="Check export settings without creating a file"
                      onClick={() => onExport(selectedProfile.id, true)}>Preview export</button>
                  ) : null}
                  <button type="button" className="primary-button publish-export-action"
                    disabled={!activePath || isExporting || !nativeReady}
                    onClick={() => onExport(selectedProfile.id, false)}>
                    {isExporting ? <Loader2 className="spin" size={14} aria-hidden="true" /> : null}
                    Export {selectedProfile.format.toUpperCase()}
                  </button>
                </div>
              </div>
            ) : <p role="status">No export formats are available.</p>}
          </div>
          <details>
            <summary>TextBundle with images</summary>
            <p>Package the saved Markdown file and its local images. Save any pending edits first.</p>
            <button type="button" className="toolbar-button" disabled={!nativeReady || !activePath || !vaultId || packing || isExporting} onClick={() => void pack()}>
              {packing ? 'Preparing TextPack…' : 'Save TextPack…'}
            </button>
            {packMessage && <p role="status">{packMessage}</p>}
            {packError && <p role="alert">{packError}</p>}
          </details>
          {exportProfiles.some(profile => profile.id === 'pdf-offline') ? <OfflinePdfNotices /> : null}
          {offlineRunning ? <p role="status">Typesetting offline PDF. The compiler finishes its current document before controls unlock.</p> : null}
          {translationRunning ? <p role="status">Translating PDF. The translation tool finishes its current document before controls unlock.</p> : null}
        </section>

        <section className="publish-center-section" aria-labelledby="latex-compile-heading">
          <h3 id="latex-compile-heading">
            <FileOutput size={16} aria-hidden="true" />
            Compile with LaTeX (Tectonic)
          </h3>
          <details className="publish-latex-options" open={latexOptionsOpen} onToggle={(event) => setLatexOptionsOpen(event.currentTarget.open)}>
            <summary>{isTexDocument ? 'LaTeX compiler options' : 'Show LaTeX compiler options (.tex / .ltx)'}</summary>
            <div className="publish-latex-content">
          <p className="health-subtitle">
            Turn the open LaTeX file into a PDF using the built-in compiler.
          </p>
          <div className="publish-profile-actions">
            <button
              type="button"
              className="toolbar-button"
              onClick={() => void latex.discoverTectonic()}
              title="Check if Tectonic binary is detected"
            >
              {latex.tectonicAvailable === true
                ? 'Tectonic detected'
                : latex.tectonicAvailable === false
                ? 'Tectonic not found'
                : 'Detect Tectonic'}
            </button>
            <button
              type="button"
              className="primary-button publish-export-action"
              disabled={!activePath || !isTexDocument || latex.activeJob?.status === 'compiling' || !nativeReady}
              title={
                !activePath
                  ? 'No active document selected'
                  : !isTexDocument
                  ? 'LaTeX compilation requires an active .tex or .ltx file'
                  : undefined
              }
              onClick={() => {
                if (activePath && isTexDocument) {
                  void latex.compile({ inputPath: activePath })
                }
              }}
            >
              {latex.activeJob?.status === 'compiling' ? <Loader2 className="spin" size={14} aria-hidden="true" /> : null}
              {latex.activeJob?.status === 'compiling' ? 'Compiling…' : 'Compile LaTeX'}
            </button>
            {latex.activeJob?.status === 'compiling' ? (
              <button type="button" className="toolbar-button" onClick={latex.cancelJob}>
                Cancel
              </button>
            ) : null}
          </div>
          {activePath && !isTexDocument ? (
            <p className="health-subtitle" style={{ color: 'var(--color-text-muted)' }}>
              Note: The active file is not a LaTeX document (.tex / .ltx). Select a .tex file to compile.
            </p>
          ) : null}
          {latex.activeJob ? (
            <div className="latex-compile-status">
              <span className={`publish-status publish-status-${latex.activeJob.status}`}>
                {latex.activeJob.status.toUpperCase()}
              </span>
              {latex.activeJob.outputPath ? (
                <code className="publish-artifact">{latex.activeJob.outputPath}</code>
              ) : latex.activeJob.stderr ? (
                <small className="publish-error">{latex.activeJob.stderr}</small>
              ) : null}
            </div>
          ) : null}
            </div>
          </details>
        </section>

        {exportResult?.dry_run && preflightProfileLabel ? (
          <ExportPreflightPreview
            result={exportResult}
            profileLabel={preflightProfileLabel}
            activePath={activePath}
            draftMarkdown={draftMarkdown}
            previewProps={previewProps}
          />
        ) : null}

        {exportResult?.dry_run && preflightProfile && supportsPrintPagePreview(preflightProfile.format) ? (
          <ExportPrintPreview markdown={draftMarkdown} activePath={activePath} previewProps={previewProps} />
        ) : null}

        {onOpenPublishingStudio ? (
          <section className="publish-center-section" aria-labelledby="site-publishing-heading" data-help-topic="publish">
            <h3 id="site-publishing-heading">
              <Globe size={16} aria-hidden="true" />
              Publish a website
            </h3>
            <p className="health-subtitle">Turn notes marked for publishing into a site you can build and deploy.</p>
            <button type="button" className="secondary-button" disabled={!nativeReady} onClick={onOpenPublishingStudio}>
              Open Publishing studio
            </button>
          </section>
        ) : null}

        {exportHistory.length > 0 ? (
          <section className="publish-center-section publish-center-history">
            <h3>
              <History size={16} aria-hidden="true" />
              Recent file exports
            </h3>
            <ul className="publish-history-list">
              {exportHistory.map((entry) => (
                <li key={entry.id}>
                  <div>
                    <strong>{entry.profile_label}</strong>
                    <small>{entry.note_path}</small>
                  </div>
                  <span className={`publish-status publish-status-${entry.status}`}>{formatStatus(entry)}</span>
                  {entry.result?.artifact_path ? (
                    <code className="publish-artifact">{entry.result.artifact_path}</code>
                  ) : entry.error ? (
                    <small className="publish-error">{entry.error}</small>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {exportResult && !exportResult.dry_run ? (
          <section className="publish-center-section">
            <h3>Latest file export</h3>
            <p className="health-subtitle">Exported file saved.</p>
            <code className="publish-artifact">{exportResult.artifact_path}</code>
          </section>
        ) : null}
      </div>
    </UnifiedPanelShell>
  )
})
