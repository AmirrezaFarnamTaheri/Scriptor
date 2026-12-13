import { type OverleafBaseline } from '../lib/overleaf'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useSyncMonitor } from '../hooks/useSyncMonitor'
import { SyncMonitor } from './SyncMonitor'
import { watchOverleafFile, overleafPush } from '../bridge/commands/overleaf'
import { sourceFileRead, sourceFileSave } from '../bridge/commands/source_files'
import { autoSyncPreferenceKey, decideAutoSync, browserAutoSyncEnabled } from '../lib/autoSyncPreference'
import { overleafBindingKey, readOverleafBinding } from '../lib/overleafBinding'
import type { SourceDocument } from '../lib/sourceFile'

import { projectRevision } from '../lib/overleaf'

interface Props {
  baseline: OverleafBaseline
  enabled: boolean
  document: SourceDocument
  canTransfer: () => boolean
  onApplied: (document: SourceDocument) => void
  onStatus: (status: string) => void
}

/** File-scoped background watch while the Source editor is open.
 * This is bounded Git snapshot synchronization, not character-level editing.
 * Never apply an unknown or concurrent history without an explicit review. */
export function OverleafBackgroundSync({ baseline, enabled, document, canTransfer, onApplied, onStatus }: Props) {
  const callbacks = useRef({ canTransfer, onApplied, onStatus })
  useLayoutEffect(() => { callbacks.current = { canTransfer, onApplied, onStatus } }, [canTransfer, onApplied, onStatus])
  const currentDocument = useRef(document)
  useLayoutEffect(() => { currentDocument.current = document }, [document])
  const lastNotice = useRef('')
  const scope = useMemo(() => {
    try {
      const binding = readOverleafBinding(localStorage, overleafBindingKey(document.vault_id, document.path))
      if (!binding) return null
      return {
        ...binding,
        key: autoSyncPreferenceKey('overleaf', document.vault_id, binding.projectId, binding.remotePath, document.path),
      }
    } catch { return null }
  }, [document.vault_id, document.path])

  const monitor = useSyncMonitor('Overleaf', scope?.key ?? '')
  const { schedule, cancel, record } = monitor
  useEffect(() => {
    if (!enabled || !scope || !browserAutoSyncEnabled(scope.key)) return
    const watch = watchOverleafFile(document.vault_id, scope.projectId, scope.remotePath)
    let live = true
    let reading = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const allowed = () => live && callbacks.current.canTransfer()
      && browserAutoSyncEnabled(scope.key)
    const note = (message: string) => {
      if (live && lastNotice.current !== message) {
        lastNotice.current = message
        callbacks.current.onStatus(message)
      }
    }
    const again = () => {
      if (live && browserAutoSyncEnabled(scope.key)) schedule(() => { void tick() })
    }
    const tick = async () => {
      if (!live || !browserAutoSyncEnabled(scope.key)) return
      if (window.document.hidden || !callbacks.current.canTransfer()) { again(); return }
      try {
        reading = true
        const local = await sourceFileRead(document.vault_id, document.path)
        if (!allowed()) return
        if (local.content_hash !== currentDocument.current.content_hash) {
          note('The saved local source changed outside the editor. Reload it before Overleaf auto-sync resumes.')
          return
        }
        const remote = await watch.read()
        if (!allowed()) return
        record()
        const previous = baseline.read(scope.key)
        const direction = decideAutoSync(previous, local.content, remote.content)
        if (direction === 'equal') {
          baseline.set(scope.key, local.content)
        } else if (direction === 'pull' && remote.content !== null) {
          if (!allowed()) return
          const saved = await sourceFileSave(local, remote.content)
          if (!live) return
          baseline.set(scope.key, remote.content)
          record('Imported changes from ' + projectRevision(remote))
          if (callbacks.current.canTransfer()) callbacks.current.onApplied(saved)
          else note('Overleaf updated the saved source while an editor draft was created. Your draft is preserved; review a reload before saving.')
          if (callbacks.current.canTransfer()) note('Auto-sync imported a co-author update from Overleaf. Local save was checked for conflicts.')
        } else if (direction === 'push' && remote.content !== null) {
          if (!allowed()) return
          await overleafPush(document.vault_id, scope.projectId, scope.remotePath, local.content, remote)
          if (!live) return
          baseline.set(scope.key, local.content)
          record('Shared a saved change with Overleaf')
          note('Auto-sync shared a saved source change with Overleaf.')
        } else {
          note('Overleaf and the saved local file differ without a known shared base. Open Overleaf sync to review; nothing was overwritten.')
        }
      } catch (caught) {
        if (!live) return
        note(`Overleaf auto-sync paused after an error: ${caught instanceof Error ? caught.message : String(caught)}. Open Overleaf sync to review and retry.`)
        live = false
      } finally {
        reading = false
        if (live) again()
      }
    }
    const resumed = () => {
      if (live && !window.document.hidden) {
        if (timer) clearTimeout(timer)
        if (!reading) again()
      }
    }
    window.document.addEventListener('visibilitychange', resumed)
    timer = setTimeout(() => { void tick() }, 1_000)
    return () => {
      live = false
      watch.stop()
      cancel()
      if (timer) clearTimeout(timer)
      window.document.removeEventListener('visibilitychange', resumed)
    }
  }, [baseline, enabled, scope, document.vault_id, document.path, record, schedule, cancel])
  return enabled && scope ? <SyncMonitor monitor={monitor} /> : null
}
