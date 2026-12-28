import { useId, useLayoutEffect, useRef, useState } from 'react'
import { vaultReadNote } from '../bridge/commands'
import { collaborationCreateDocs } from '../bridge/commands/collaboration'
import { docsPlainTextExport } from '../lib/collaborationDocs'
import { useI18n } from '../lib/i18n'

interface Props {
  account: string
  vaultId: string
  path: string
  folderId: string
  busy: boolean
  run(action: (generation: number) => Promise<void>): Promise<void>
  current(generation: number): boolean
  onCreated(name: string): void
}

/** Mount only outside import review. Consent belongs to one displayed saved copy. */
export function DocsExport({ account, vaultId, path, folderId, busy, run, current, onCreated }: Props) {
  const { t } = useI18n()
  const previewId = useId()
  const preview = useRef<HTMLTextAreaElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const focusPending = useRef(false)
  const [copy, setCopy] = useState<{ text: string; hash: string; accepted: boolean } | null>(null)

  useLayoutEffect(() => {
    if (!focusPending.current || busy) return
    const target = copy ? preview.current : trigger.current
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'center', inline: 'nearest' })
    focusPending.current = false
  }, [busy, copy])

  async function review(generation: number) {
    const local = await vaultReadNote(path, vaultId)
    if (!current(generation)) return
    if (local.metadata.vault_id !== vaultId || local.metadata.path !== path) throw new Error(t('collaborationUi.copyChanged'))
    const text = docsPlainTextExport(local.markdown)
    focusPending.current = true
    setCopy({ text, hash: local.metadata.content_hash, accepted: false })
  }

  async function create(generation: number) {
    if (!copy?.accepted) return
    const local = await vaultReadNote(path, vaultId)
    if (!current(generation)) return
    if (local.metadata.vault_id !== vaultId || local.metadata.path !== path ||
        local.metadata.content_hash !== copy.hash || local.markdown !== copy.text) {
      setCopy(null)
      throw new Error(t('collaborationUi.copyChanged'))
    }
    const result = await collaborationCreateDocs(vaultId, folderId, `${path} — text copy`, copy.text)
    if (!current(generation)) return
    setCopy(null)
    onCreated(result.name)
  }

  if (!copy) return (
    <button type="button" disabled={busy} ref={trigger} onClick={() => void run(review)}>{t('collaborationUi.previewCopy')}</button>
  )
  return (
    <fieldset disabled={busy} className="collaboration-resources">
      <legend>{t('collaborationUi.docsCreate')}</legend>
      <p><bdi>{path}</bdi> → <bdi>{account}</bdi> / <bdi>{folderId}</bdi></p>
      <label htmlFor={previewId}>{t('collaborationUi.copyText')}</label>
      <textarea ref={preview} id={previewId} readOnly rows={8} dir="auto" value={copy.text} />
      <label>
        <input type="checkbox" checked={copy.accepted} onChange={event => setCopy({ ...copy, accepted: event.target.checked })} />
        {t('collaborationUi.docsConsent')}
      </label>
      <div className="collaboration-actions">
        <button type="button" onClick={() => { focusPending.current = true; setCopy(null) }}>{t('collaborationUi.cancelCopy')}</button>
        <button type="button" disabled={!copy.accepted} onClick={() => void run(create)}>{t('collaborationUi.docsCreate')}</button>
      </div>
    </fieldset>
  )
}
