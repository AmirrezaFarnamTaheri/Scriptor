import { useMemo, useState } from 'react'
import { Files, BookOpen, FilePlus } from 'lucide-react'
import { annotationDocument, assetLink } from '../lib/researchStudio'
import { mediaKind } from '../lib/assetMedia'
import type { ReaderAnnotation } from './reader/useReaderStore'
import { UnifiedPanelShell } from './chrome/UnifiedPanelShell'
import { EmbeddedPanelShell } from './chrome/EmbeddedPanelShell'
import '../styles/components/research-studio.css'

import { isResearchSource } from '../lib/researchSource'

export interface ResearchAsset { path: string; name?: string; bytes?: number; usedBy: string[] }
export interface AssetDeckPanelProps {
  embedded?: boolean
  assets: ResearchAsset[]
  onClose: () => void
  onOpenAsset: (path: string) => void
  onOpenNote: (path: string) => void
  onCreateNote: (title: string, markdown: string) => Promise<void>
  annotations?: ReaderAnnotation[]
  activeAssetPath?: string
  usageComplete?: boolean
}

export function AssetDeckPanel({ assets, onClose, onOpenAsset, onOpenNote, onCreateNote, annotations = [], activeAssetPath, usageComplete = true, embedded = false }: AssetDeckPanelProps) {
  const [query, setQuery] = useState('')
  const [onlyUnused, setOnlyUnused] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const filtered = useMemo(() => assets.filter((asset) => (!onlyUnused || !usageComplete || (asset.usedBy.length === 0 && !isResearchSource(asset.path))) && asset.path.toLowerCase().includes(query.trim().toLowerCase())), [assets, onlyUnused, query, usageComplete])
  const capture = async (asset: ResearchAsset, annotation?: ReaderAnnotation) => {
    const id = annotation?.id ?? asset.path
    setBusyId(id)
    try {
      const markdown = annotation ? annotationDocument(asset.path, annotation) : `# ${asset.name ?? asset.path.split('/').at(-1)}\n\n[Source](${assetLink(asset.path)})\n\n## Notes\n`
      await onCreateNote(annotation ? `Annotation ${annotation.id.slice(0, 8)}` : `Notes on ${asset.name ?? asset.path.split('/').at(-1)}`, markdown)
      setStatus('Linked research note created.')
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not create linked note') }
    finally { setBusyId(null) }
  }
  const body = <>
    {embedded && <p className="asset-deck-count"><bdi dir="ltr">{assets.length}</bdi> files in this vault</p>}
    <p className="asset-deck-intro">Browse files and see which notes link to them.</p>
    {!usageComplete && <p role="status">Not all files were checked. The unused-only filter is unavailable until the file check finishes.</p>}
    <div className="research-controls"><label>Find a file<input type="search" value={query} placeholder="File name or folder" onChange={(event) => setQuery(event.target.value)} /></label><label className="research-toggle"><input type="checkbox" checked={onlyUnused} disabled={!usageComplete} onChange={(event) => setOnlyUnused(event.target.checked)} /><span>Unused assets only</span></label></div>
    <details className="asset-usage-help">
      <summary>How file usage is counted</summary>
      <p>Only indexed note links are counted. TeX and bibliography dependencies are outside this scan.</p>
    </details>
    <ul className="research-asset-list">
      {filtered.length === 0 && <li>{assets.length === 0
        ? 'No files found. Add a PDF, image, ebook, or audio file to the vault to get started.'
        : 'No files match. Try another name or turn off the unused-only filter.'}</li>}
      {filtered.slice(0, 500).map((asset) => <li key={asset.path}>
        <strong><bdi dir="auto">{asset.name ?? asset.path.split('/').at(-1)}</bdi></strong><p><bdi dir="ltr">{asset.path}</bdi>{asset.bytes !== undefined ? <> · <bdi dir="ltr">{asset.bytes.toLocaleString()}</bdi> bytes</> : null} · {isResearchSource(asset.path) ? "Research source · usage unknown" : <>{asset.usedBy.length} indexed note links</>}</p>
        <div className="research-controls"><button type="button" className="toolbar-button" disabled={mediaKind(asset.path) === null} title={mediaKind(asset.path) ? 'Open vault source preview' : 'Preview supports PDF, EPUB, raster images, MP3, WAV, Ogg and FLAC'} onClick={() => onOpenAsset(asset.path)}><BookOpen size={14} />Open source</button><button type="button" className="toolbar-button" disabled={busyId !== null} onClick={() => void capture(asset)}><FilePlus size={14} />Create linked note</button></div>
        {asset.usedBy.length > 0 && <details><summary>Used in {asset.usedBy.length} notes</summary><ul>{asset.usedBy.map((path) => <li key={path}><button type="button" className="toolbar-button" onClick={() => onOpenNote(path)}>{path}</button></li>)}</ul></details>}
        {activeAssetPath === asset.path && annotations.length > 0 && <details open><summary>Saved annotations</summary><ul>{annotations.map((annotation) => <li key={annotation.id}><blockquote>{annotation.quote}</blockquote>{annotation.body && <p>{annotation.body}</p>}<button type="button" className="toolbar-button" disabled={busyId !== null} onClick={() => void capture(asset, annotation)}>{busyId === annotation.id ? 'Creating…' : 'Create note from annotation'}</button></li>)}</ul></details>}
      </li>)}
    </ul>
    {filtered.length > 500 && <p>Showing the first 500 matches. Narrow the filter to find another source.</p>}
    {status && <p role="status">{status}</p>}
  </>
  return embedded
    ? <EmbeddedPanelShell title="Vault assets" ariaLabel="Vault assets" helpTopic="reader" onClose={onClose} className="research-studio" hideHeader>{body}</EmbeddedPanelShell>
    : <UnifiedPanelShell title="Asset deck" subtitle={`${assets.length} vault assets`} icon={<Files size={18} />} ariaLabel="Asset deck" helpTopic="reader" onClose={onClose} wide className="research-studio">{body}</UnifiedPanelShell>
}
