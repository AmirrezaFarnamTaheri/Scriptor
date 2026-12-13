import { useRef, useState } from 'react'
import { collaborationAddDocsText, collaborationReadDocs } from '../bridge/commands/collaboration'
import { docsContributionTarget } from '../lib/collaborationDocs'

import { SyncMonitor } from './SyncMonitor'
import { useCollaborationPolling } from '../hooks/useCollaborationPolling'

interface Props {
  account: string
  vaultId: string
  folderId: string
  fileId: string
  busy: boolean
  run: (action: (generation: number) => Promise<void>) => Promise<void>
  current: (generation: number) => boolean
}

export function DocsContribution({ account, vaultId, folderId, fileId, busy, run, current }: Props) {
  const [target, setTarget] = useState<ReturnType<typeof docsContributionTarget> | null>(null)
  const [selected, setSelected] = useState('')
  const [draft, setDraft] = useState('')
  const [notice, setNotice] = useState('')
  const [watching, setWatching] = useState(false)
  const [needsReview, setNeedsReview] = useState(false)
  const [changed, setChanged] = useState(false)
  const reviewVersion = useRef(0)
  const manual = useRef(false)
  const poll = useCollaborationPolling(folderId, vaultId, fileId, 'google_docs', () => {}, watching, account, {
    id: fileId,
    version: () => manual.current ? null : reviewVersion.current,
    receive: value => {
      if (manual.current || busy) return
      const next = docsContributionTarget(value, fileId)
      if (next.revision === target?.revision) return
      if (target) {
        setChanged(true)
        poll.monitor.record(next.editor ? `Document changed · last Drive editor: ${next.editor}` : 'New revision in Google Docs')
      }
      setTarget(next)
      if (!next.tabs.some(item => item.id === selected)) setSelected(next.tabs.length === 1 && !selected ? next.tabs[0].id : '')
    },
  })
  const tab = target?.tabs.find(item => item.id === selected)
  const tooLarge = new TextEncoder().encode(draft).length > 65_536

  const refresh = () => run(async generation => {
    setTarget(null)
    setNotice('')
    reviewVersion.current++
    manual.current = true
    const document = await collaborationReadDocs(vaultId, folderId, fileId).finally(() => { manual.current = false })
    if (!current(generation)) return
    const next = docsContributionTarget(document, fileId)
    setChanged(false)
    setNeedsReview(false)
    poll.monitor.record()
    setTarget(next)
    if (!next.tabs.some(item => item.id === selected)) setSelected(next.tabs.length === 1 && !selected ? next.tabs[0].id : '')
  })

  const submit = () => run(async generation => {
    if (!tab || !target || !draft.trim() || tooLarge || changed || needsReview) return
    // A lost response can follow a committed write. Require a new read before retrying.
    setTarget(null)
    setNeedsReview(true)
    reviewVersion.current++
    manual.current = true
    try {
      await collaborationAddDocsText(vaultId, folderId, fileId, tab.id, target.revision, draft)
    } catch (error) {
      if (current(generation)) { poll.stop(); setWatching(false) }
      throw error
    } finally { manual.current = false }
    if (!current(generation)) return
    poll.monitor.record('You added a paragraph to ' + tab.title)
    setNeedsReview(false)
    setDraft('')
    setNotice('Added text to ' + target.title + ' · ' + tab.title + '. Your local note is unchanged.')
  })

  return <details>
    <summary>Add text to a shared Google Doc</summary>
    <p>Write a new paragraph at the end of a tab. Everyone with access can see it. Existing text stays in place.</p>
    <button type="button" disabled={busy} onClick={() => void refresh()}>Review latest document</button>
    <label><input type="checkbox" checked={watching} onChange={event => {
      if (!event.target.checked) poll.stop()
      setWatching(event.target.checked)
    }} />Watch this Google Doc</label>
    {watching && <SyncMonitor monitor={poll.monitor} />}
    {watching && poll.error && <p role="alert">{poll.error}</p>}
    {watching && poll.status && <p role="status">{poll.status}</p>}
    {needsReview && !busy && <p role="status">Check whether your paragraph was added before retrying. Choose Review latest document. Your draft is preserved.</p>}
    {notice && !busy && <p role="status">{notice}</p>}
    {target && <>
      <h4 dir="auto">{target.title}</h4>
      {target.editor && <p>Last Drive editor <bdi>{target.editor}</bdi></p>}
      <label>Destination tab<select value={selected} disabled={busy} onChange={event => setSelected(event.target.value)}>
        <option value="" disabled>Choose a tab</option>
        {target.tabs.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>
      {tab && <blockquote className="docs-ending" dir="auto">{tab.ending.trim() ? tab.ending : 'This tab is empty.'}</blockquote>}
    </>}
    {changed && !needsReview && tab && <p role="status">A newer revision arrived. Check the latest ending before sending.
      <button type="button" disabled={busy} onClick={() => setChanged(false)}>I reviewed this revision</button>
    </p>}
    {(tab || draft) && <>
      <label>New paragraph<textarea rows={4} dir="auto" value={draft} disabled={busy} onChange={event => setDraft(event.target.value)} /></label>
      {tooLarge && <p role="alert">Shorten the paragraph to 64 KiB or less.</p>}
      <button type="button" disabled={!tab || changed || needsReview || busy || !draft.trim() || tooLarge} onClick={() => void submit()}>Add paragraph to Google Docs</button>
    </>}
  </details>
}
