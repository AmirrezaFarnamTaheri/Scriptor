import { useEffect, useRef, useState } from 'react'
import { vaultReadNote, vaultSaveAsset } from '../bridge/commands'
import { isNativeBridgeAvailable } from '../bridge/platform'
import { readVersionedStorage, writeVersionedStorage } from './versionedStorage'

export const VAULT_GRAPH_PRESETS_PATH = '.scriptor/presets/graph.json'
export const VAULT_SAVED_VIEWS_PATH = '.scriptor/presets/saved-views.json'
export const VAULT_SMART_COLLECTIONS_PATH = '.scriptor/presets/smart-collections.json'

// Panels are keyed by vault. Keep local edits private until explicitly shared.
// A failed read must never turn an existing file into an empty writable list.
export function useVaultPresets<T>(
  path: string,
  vaultId: string | null,
  defaults: () => T[],
  validate: (raw: unknown) => T[],
) {
  const key = JSON.stringify(['scriptor.presets', vaultId, path])
  const native = Boolean(vaultId && isNativeBridgeAvailable())
  const [draft] = useState(() => readVersionedStorage<T[] | null>({ key, schemaVersion: 1, fallback: null, validate }))
  const [items, setItems] = useState(() => draft ?? defaults())
  const [status, setStatus] = useState<'loading' | 'ready' | 'saving' | 'saved' | 'blocked' | 'failed'>(native ? 'loading' : 'ready')
  const busy = useRef(false)
  const original = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!native || !vaultId) return
    let cancelled = false
    void vaultReadNote(path, vaultId).then(document => {
      if (cancelled) return
      original.current = document.markdown
      const stored = validate(JSON.parse(document.markdown))
      if (!draft) setItems(stored)
      setStatus('ready')
    }).catch((error: unknown) => {
      if (cancelled) return
      const missing = String(error).replace(/^Error: /, '') === 'note not found: ' + path
      setStatus(missing ? 'ready' : 'blocked')
    })
    return () => { cancelled = true }
  }, [native, path, vaultId, validate, draft])

  const locked = status === 'loading' || status === 'saving' || status === 'blocked'
  function edit(next: T[]) {
    if (busy.current || locked) return
    setItems(next)
    setStatus('ready')
    writeVersionedStorage(key, 1, next)
  }
  async function save(next = items) {
    if (!native || !vaultId || busy.current || locked) return
    busy.current = true
    setStatus('saving')
    try {
      const text = JSON.stringify(next, null, 2) + '\n'
      const bytes = Array.from(new TextEncoder().encode(text))
      let previous: string | null = null
      try { previous = localStorage.getItem(key) } catch { /* Storage is optional. */ }
      await vaultSaveAsset(path, bytes, original.current === undefined, vaultId, original.current)
      original.current = text
      setItems(next)
      setStatus('saved')
      try {
        if (previous && localStorage.getItem(key) === previous) localStorage.removeItem(key)
      } catch { /* A cache failure must not misreport a committed vault write. */ }
    } catch {
      setStatus('failed')
    } finally {
      busy.current = false
    }
  }
  return { items, edit, save, status, locked, native }
}
