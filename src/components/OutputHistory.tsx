import { useState } from 'react'
import { writeClipboardText } from '../lib/clipboardText'
import type { ExportJobRecord } from '../types/vault'

import { usePublicationHistory } from '../lib/publicationHistory'

export function OutputHistory({ vaultId, exports, onReview, reviewFormat }: {
  vaultId: string
  exports: ExportJobRecord[]
  reviewFormat?: (job: ExportJobRecord) => (() => void) | undefined
  onReview?: (folder: string) => void
}) {
  const publications = usePublicationHistory(vaultId)
  const [notice, setNotice] = useState('')
  const entries = [
    ...publications.map(row => ({ ...row, site: true, source: '', error: '', review: undefined })),
    ...exports.map(job => ({
      id: job.id, label: job.profile_label, status: job.status, finished: job.status === 'running' ? Number.MAX_SAFE_INTEGER : Date.parse(job.finished_at),
      review: job.status === 'running' ? undefined : reviewFormat?.(job),
      destination: job.result?.artifact_path, site: false, source: job.note_path, error: job.error,
    })),
  ].sort((a, b) => b.finished - a.finished)
  if (!entries.length) return null
  return <section className="publish-center-section publish-center-history">
    <h3>Recent outputs</h3>
    <ul className="publish-history-list">
      {entries.map(entry => <li key={entry.id}>
        <div><strong>{entry.label}</strong>{entry.source && <small>{entry.source}</small>}</div>
        <span className={'publish-status publish-status-' + entry.status}>
          {({ success: 'Success', running: 'Running…', error: 'Failed', cancelled: 'Cancelled', 'dry-run': 'Dry run' } as Record<string, string>)[entry.status] ?? entry.status}
        </span>
        {entry.destination && <div>
          <code className="publish-artifact">{entry.destination}</code>
          <button type="button" className="toolbar-button" onClick={() => void writeClipboardText(entry.destination!).then(
            () => setNotice('Path copied'), () => setNotice('Copy failed. Select the path to copy it.'),
          )}>Copy path</button>
          {entry.site && onReview && <button type="button" className="toolbar-button" onClick={() => onReview(entry.destination!)}>Review again</button>}
        </div>}
        {entry.review && <button type="button" className="toolbar-button" onClick={entry.review}>Review format</button>}
        {entry.error && <small className="publish-error">{entry.error}</small>}
      </li>)}
    </ul>
    {notice && <p role="status">{notice}</p>}
  </section>
}
