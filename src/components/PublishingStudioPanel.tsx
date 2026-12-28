import { recordPublication } from '../lib/publicationHistory'
import { OutputHistory } from './OutputHistory'
import type { ExportJobRecord } from '../types/vault'
import { useEffect, useMemo, useRef, useState } from 'react'
import { MarkdownPreview } from '@scriptor/renderer'
import { UnifiedPanelShell } from './chrome/UnifiedPanelShell'
import { PublishDiffView } from './PublishDiffView'
import { vaultFrontmatterSet, vaultListViewNotes, vaultPublishApplyStarlight, vaultPublishPlanStarlight, vaultReadNote } from '../bridge/commands/vault'
import { publishingCancelJob, publishingConfigureDomain, publishingRunJob } from '../bridge/commands/publishing'
import { publicationRows, redactPublishingLog, validateDeploymentTarget } from '../lib/publishingStudio'
import { databaseFilterJson, defaultDatabaseView } from '../lib/databaseStudio'
import { isMarkdownNotePath } from '../lib/knowledge/inbox'
import type { NoteDocument, StarlightPublishPlanOutput, ViewNoteHit } from '../types/vault'
import '../styles/components/research-studio.css'
import '../styles/components/publishing-studio.css'

export interface PublishingStudioPanelProps { exportHistory?: ExportJobRecord[]; vaultId: string; onClose(): void; onOpenNote(path: string): void; runSourceNoteMutation(sourcePath: string, runMutation: () => Promise<void>): Promise<boolean> }
const folderKey = (vaultId: string) => `scriptor:publishing-folder:${vaultId}`
function readRememberedFolder(vaultId: string): string {
  try { return localStorage.getItem(folderKey(vaultId)) ?? '' } catch { return '' }
}
function rememberFolder(vaultId: string, folder: string) {
  try { localStorage.setItem(folderKey(vaultId), folder) } catch { /* storage unavailable */ }
}
export function PublishingStudioPanel({ exportHistory = [], vaultId, onClose, onOpenNote, runSourceNoteMutation }: PublishingStudioPanelProps) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [output, setOutput] = useState(() => readRememberedFolder(vaultId))
  const [review, setReview] = useState<{ vaultId: string; requested: string; site: StarlightPublishPlanOutput; notes: ViewNoteHit[] } | null>(null)
  const [preview, setPreview] = useState<NoteDocument | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [logs, setLogs] = useState('')
  const [accountId, setAccountId] = useState('')
  const [project, setProject] = useState('')
  const [domain, setDomain] = useState('')
  const [apiToken, setApiToken] = useState('')
  const [runningJob, setRunningJob] = useState<string | null>(null)
  const feedback = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!busy && (status || error)) feedback.current?.scrollIntoView({ block: 'center', behavior: 'instant' })
  }, [busy, status, error])
  const currentJob = useRef<string | null>(null)
  const occupied = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; if (currentJob.current) void publishingCancelJob(currentJob.current, vaultId).catch(() => undefined) }
  }, [vaultId])
  const site = review?.vaultId === vaultId && review.requested === output.trim() ? review.site : null
  const rows = useMemo(() => site && review ? publicationRows(review.notes, site.plan) : [], [review, site])
  const filtered = rows.filter(note => `${note.path} ${note.title}`.toLowerCase().includes(query.toLowerCase()))
  const visible = filtered.slice(page * 50, (page + 1) * 50)
  async function action(work: () => Promise<void>) {
    if (occupied.current) return
    occupied.current = true; setBusy(true); setError(''); setStatus('')
    try { await work() }
    catch (reason) { if (mounted.current) setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { occupied.current = false; if (mounted.current) setBusy(false) }
  }
  async function replan() {
    if (!mounted.current) return
    setReview(null)
    const requested = output.trim()
    if (!requested) throw new Error('Choose a local site folder')
    const inventory = await vaultListViewNotes(databaseFilterJson(defaultDatabaseView()), vaultId)
    if (!mounted.current) return
    const next = await vaultPublishPlanStarlight(requested, vaultId)
    if (!mounted.current) return
    rememberFolder(vaultId, requested)
    setPage(0)
    setReview({ vaultId, requested, site: next, notes: inventory.filter(note => isMarkdownNotePath(note.path)) })
  }
  async function read(path: string) {
    const document = await vaultReadNote(path, vaultId)
    if (document.metadata.vault_id !== vaultId) throw new Error('Vault changed; reopen Publishing Studio')
    return document
  }
  async function toggle(path: string, publish: boolean, plannedHash: string | null) {
    const changed = await runSourceNoteMutation(path, async () => {
      const document = await read(path)
      await vaultFrontmatterSet(path, 'publish', publish ? 'true' : 'false', plannedHash ?? document.metadata.content_hash, vaultId)
    })
    if (!changed) throw new Error('The editor could not save its changes. Save the note, refresh the publication plan, and try again.')
    if (!mounted.current) return
    setReview(null)
    setStatus('Publication setting saved. Refresh the plan before building.')
    const saved = await read(path)
    if (mounted.current) setPreview(saved)
    await replan()
    if (mounted.current) setStatus(publish ? 'Publication field updated. Review eligibility and any policy exclusions in the refreshed plan.' : 'Note excluded from the next publication plan. Review removal of any previously published copy.')
  }
  async function runJob(deploy: boolean) {
    if (!site) throw new Error('Review a current publication plan first')
    const target = deploy ? validateDeploymentTarget({ accountId, project, domain }) : undefined
    const id = crypto.randomUUID(); currentJob.current = id; setRunningJob(id)
    const secret = apiToken
    try {
      const result = await publishingRunJob(site.output, id, vaultId, target, secret)
      recordPublication(vaultId, deploy ? 'Deployment' : 'Local build', site.output, result.exitCode === 0 && !result.timedOut)
      if (mounted.current) {
        setLogs(redactPublishingLog(`${result.stdout}\n${result.stderr}`, secret))
        setStatus(result.exitCode === 0 && !result.timedOut ? (deploy ? 'Deployment completed.' : 'Local build completed.') : `Action ended with exit code ${result.exitCode}${result.timedOut ? ' after its time limit' : ''}. Review the output.`)
        if (result.truncated) setStatus(previous => `${previous} Output reached its display limit.`)
      }
    } catch (reason) {
      recordPublication(vaultId, deploy ? 'Deployment' : 'Local build', site.output, false)
      throw reason
    } finally { currentJob.current = null; if (mounted.current) { setRunningJob(null); if (deploy) setApiToken('') } }
  }
  return <UnifiedPanelShell title="Publishing studio" ariaLabel="Publishing studio" helpTopic="export" onClose={onClose} wide className="publishing-studio">
    <p dir="auto">Mark notes with <code>publish: true</code>, then review which ones the site includes.</p>
    <div className="research-controls">
      <label>Local site folder<input dir="ltr" value={output} disabled={busy} maxLength={4096} placeholder="Absolute folder path" onChange={event => {
        setOutput(event.target.value)
        setReview(null)
        setPreview(null)
        setPage(0)
        setError('')
        setStatus('')
        setLogs('')
        setApiToken('')
      }} /></label>
      <button disabled={busy || !output.trim()} onClick={() => void action(replan)}>Review publication plan</button>
    </div>
    {(status || error) && <div ref={feedback}>
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
    </div>}
    {site && <>
      <label>Find a note<input type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(0) }} /></label>
      <table><caption dir="auto">Opt in changes the note’s publish setting. Site filters may still exclude it.</caption><thead><tr><th>Note</th><th>Included in plan</th><th>Review</th></tr></thead><tbody>{visible.map(row => <tr key={row.path}>
        <td><bdi>{row.path}</bdi></td><td><p>{row.eligible ? 'Included in the current plan' : 'Excluded by the current plan'}</p><button aria-label={`Opt in ${row.path}`} disabled={busy} onClick={() => void action(() => toggle(row.path, true, row.contentHash))}>Opt in</button><button aria-label={`Opt out ${row.path}`} disabled={busy} onClick={() => void action(() => toggle(row.path, false, row.contentHash))}>Opt out</button></td>
        <td><button disabled={busy} onClick={() => void action(async () => { const document = await read(row.path); if (mounted.current) setPreview(document) })}>Preview</button><button onClick={() => onOpenNote(row.path)}>Open note</button></td>
      </tr>)}</tbody></table>
      <div className="research-controls">
        <span role="status" dir="auto">{filtered.length} of {rows.length} indexed notes</span>
        {filtered.length > 50 && <>
          <button disabled={page === 0} onClick={() => setPage(value => value - 1)}>Previous</button>
          <span>Page {page + 1} of {Math.ceil(filtered.length / 50)}</span>
          <button disabled={(page + 1) * 50 >= filtered.length} onClick={() => setPage(value => value + 1)}>Next</button>
        </>}
      </div>
      {preview && <details open><summary dir="auto">Local note preview: <bdi>{preview.metadata.path}</bdi></summary><div dir="auto"><MarkdownPreview markdown={preview.markdown} /></div></details>}
      <PublishDiffView plan={site.plan} requireFrontmatterOptIn applying={busy} onReplan={() => void action(replan)} onApply={(paths, orphans) => void action(async () => {
        const candidates = [...site.plan.new_items, ...site.plan.changed, ...site.plan.unchanged].filter(candidate => paths.includes(candidate.rel_path))
        const result = await vaultPublishApplyStarlight(site.output, candidates, orphans, vaultId)
        recordPublication(vaultId, 'Local site', site.output, true)
        if (mounted.current) setStatus(`Local site updated: ${result.written.length} writes, ${result.deleted.length} reviewed removals.`)
        await replan()
      })} />
      <div className="research-controls"><button disabled={busy} onClick={() => void action(() => runJob(false))}>Build local site</button>{busy && runningJob && <button onClick={() => void publishingCancelJob(runningJob, vaultId).catch(reason => setError(String(reason)))}>Cancel build or deployment</button>}</div>
      <details><summary>Cloudflare Pages deployment and custom domain</summary>
        <p dir="auto">Needs an existing Cloudflare Pages project and Wrangler installed. The token is used once and not saved.</p>
        <div className="research-controls">
          <label>Account ID<input dir="ltr" value={accountId} maxLength={32} disabled={busy} onChange={event => setAccountId(event.target.value.trim())} /></label>
          <label>Project name<input dir="ltr" value={project} maxLength={63} disabled={busy} onChange={event => setProject(event.target.value.trim())} /></label>
          <label>Custom domain<input dir="ltr" value={domain} maxLength={253} disabled={busy} onChange={event => setDomain(event.target.value.trim())} /></label>
          <label>API token<input dir="ltr" type="password" value={apiToken} maxLength={512} disabled={busy} autoComplete="off" onChange={event => setApiToken(event.target.value)} /></label>
          <button disabled={busy || !apiToken} onClick={() => void action(() => runJob(true))}>Deploy reviewed build</button>
          <button disabled={busy || !apiToken || !domain} onClick={() => void action(async () => {
            const result = await publishingConfigureDomain({ accountId, project, domain }, apiToken, vaultId)
            if (mounted.current) { setStatus(`Domain ${result.domain}: ${result.status}. For a subdomain, configure its CNAME to ${result.cname_target}; an apex domain requires the provider's zone setup.`); setApiToken('') }
          })}>Attach custom domain</button>
        </div>
      </details>
    </>}
    {logs && <details open><summary>Bounded build or deployment output</summary><pre>{logs}</pre></details>}
    <OutputHistory vaultId={vaultId} exports={exportHistory} onReview={busy ? undefined : folder => {
      setOutput(folder)
      setReview(null)
      setPreview(null)
      setPage(0)
      setApiToken('')
      setLogs('')
      setError('')
      setStatus('Folder selected. Review the plan before running a new action.')
    }} />
  </UnifiedPanelShell>
}
