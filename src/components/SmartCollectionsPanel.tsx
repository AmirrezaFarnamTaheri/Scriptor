import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Database, RefreshCw, Plus, Trash2 } from 'lucide-react'

import { indexerExecuteDql } from '../bridge/commands'
import { isNativeBridgeAvailable } from '../bridge/platform'
import {
  useVaultPresets,
  VAULT_SMART_COLLECTIONS_PATH,
} from '../lib/vaultPresets'
import { VirtualKnowledgeNoteList } from './app/VirtualKnowledgeNoteList'
import type { KnowledgeNoteSummary } from '../types/vault'
import { expectArray, expectRecord, expectString } from '../lib/runtimeSchema'
import { useI18n } from '../lib/i18n'
import { MutationConfirmation } from './chrome/MutationConfirmation'

export interface SmartCollection {
  id: string
  label: string
  query: string
}

const DEFAULT_COLLECTIONS: SmartCollection[] = [
  { id: 'recent-research', label: 'Research notes', query: 'path has #research' },
  { id: 'drafts', label: 'Draft tags', query: 'tag has draft' },
  { id: 'inbox', label: 'Inbox folder', query: 'path matches inbox' },
]

function validateCollections(value: unknown): SmartCollection[] {
  const parsed = expectArray(value, 'smart collections').map((item, index) => {
    const context = `smart collections[${index}]`
    const record = expectRecord(item, context)
    return {
      id: expectString(record, 'id', context),
      label: expectString(record, 'label', context),
      query: expectString(record, 'query', context),
    }
  })
  return parsed
}

function defaultCollections() { return DEFAULT_COLLECTIONS }

interface SmartCollectionsPanelProps {
  embedded?: boolean
  vaultOpen: boolean
  vaultId?: string | null
  onOpenNote: (path: string) => void
}

export const SmartCollectionsPanel = memo(function SmartCollectionsPanel({ embedded = false, vaultOpen, vaultId = null, onOpenNote }: SmartCollectionsPanelProps) {
  const { t } = useI18n()
  const canQuery = vaultOpen && Boolean(vaultId) && isNativeBridgeAvailable()
  const store = useVaultPresets(VAULT_SMART_COLLECTIONS_PATH, vaultOpen ? vaultId : null, defaultCollections, validateCollections)
  const collections = store.items
  const [activeId, setActiveId] = useState(collections[0]?.id ?? '')
  const [results, setResults] = useState<KnowledgeNoteSummary[]>([])
  const [queryState, setQueryState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const [status, setStatus] = useState(() => t('collectionsUi.select'))
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null)
  const [draftLabel, setDraftLabel] = useState('')
  const [draftQuery, setDraftQuery] = useState('path has #tag')
  const requestIdRef = useRef(0)

  const activeCollection = useMemo(
    () => collections.find((entry) => entry.id === activeId) ?? collections[0] ?? null,
    [activeId, collections],
  )

  const executeQuery = useCallback(async (collection: SmartCollection, requestId: number) => {
    try {
      const rows = await indexerExecuteDql(collection.query, vaultId)
      if (requestId !== requestIdRef.current) return
      const mapped: KnowledgeNoteSummary[] = rows.map((row) => ({
        path: row.path,
        title: row.title,
        inbound_links: 0,
        outbound_links: 0,
      }))
      setResults(mapped)
      setQueryState('success')
      setStatus(t('collectionsUi.found', { count: mapped.length, name: collection.label }))
    } catch (error) {
      if (requestId !== requestIdRef.current) return
      setResults([])
      setQueryState('error')
      setStatus(error instanceof Error ? `${t('collectionsUi.searchError')} ${error.message}` : t('collectionsUi.searchError'))
    }
  }, [t, vaultId])

  const runQuery = useCallback(
    (collection: SmartCollection) => {
      const requestId = ++requestIdRef.current
      if (!canQuery) {
        setStatus(t('collectionsUi.needsVault'))
        setResults([])
        setQueryState('idle')
        return
      }
      setResults([])
      setQueryState('loading')
      setStatus(t('collectionsUi.running', { name: collection.label }))
      void executeQuery(collection, requestId)
    },
    [canQuery, executeQuery, t],
  )

  useEffect(() => {
    const requestId = ++requestIdRef.current
    if (!canQuery || !activeCollection) {
      setResults([])
      setQueryState('idle')
      setStatus(t('collectionsUi.needsVault'))
      return
    }
    setResults([])
    setQueryState('loading')
    setStatus(t('collectionsUi.running', { name: activeCollection.label }))
    void executeQuery(activeCollection, requestId)
    return () => { requestIdRef.current += 1 }
  }, [activeCollection, canQuery, executeQuery, vaultId, t])

  const addCollection = () => {
    const label = draftLabel.trim()
    const query = draftQuery.trim()
    if (store.locked || !label || !query) return
    const entry: SmartCollection = { id: crypto.randomUUID(), label, query }
    const next = [...collections, entry]
    store.edit(next)
    setActiveId(entry.id)
    setDraftLabel('')
  }

  const removeCollection = (id: string) => {
    const next = collections.filter((entry) => entry.id !== id)
    store.edit(next)
    if (activeId === id) setActiveId(next[0]?.id ?? '')
    setPendingRemoval(null)
  }

  return (
    <div className={`smart-collections-panel${embedded ? ' knowledge-workbench-embed' : ''}`} data-help-topic="collections" aria-busy={queryState === 'loading'}>
      {!embedded ? (
        <header className="smart-collections-header">
          <h3>
            <Database size={16} />
            {t('collectionsUi.title')}
          </h3>
          <p className="health-subtitle">{t('collectionsUi.intro')}</p>
        </header>
      ) : (
        <p className="health-subtitle" role={queryState === 'error' ? 'alert' : 'status'}>{status}</p>
      )}

      <div className="smart-collections-layout">
        <aside className="smart-collections-sidebar" aria-label={t('collectionsUi.list')}>
          {collections.map((collection) => (
            <div key={collection.id} className={`smart-collection${activeCollection?.id === collection.id ? ' active' : ''}${pendingRemoval === collection.id ? ' is-confirming' : ''}`}>
              <button type="button" className="toolbar-button smart-collection-select" onClick={() => setActiveId(collection.id)}>
                {collection.label}
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={t('collectionsUi.remove', { name: collection.label })}
                disabled={store.locked} onClick={() => setPendingRemoval(collection.id)}
              >
                <Trash2 size={14} />
              </button>
              {pendingRemoval === collection.id ? (
                <MutationConfirmation
                  ariaLabel={t('collectionsUi.remove', { name: collection.label })}
                  message={t('collectionsUi.removePrompt', { name: collection.label })}
                  confirmLabel={t('collectionsUi.removeConfirm')}
                  onCancel={() => setPendingRemoval(null)}
                  onConfirm={() => removeCollection(collection.id)}
                />
              ) : null}
            </div>
          ))}
        </aside>

        <div className="smart-collections-main">
          {activeCollection ? (
            <>
              <div className="smart-collections-toolbar">
                <code className="smart-collection-query">{activeCollection.query}</code>
                <button type="button" className="toolbar-button" disabled={!canQuery || queryState === 'loading'} onClick={() => runQuery(activeCollection)}>
                  <RefreshCw size={14} />
                  {t('collectionsUi.refresh')}
                </button>
              </div>
              {embedded ? null : (
                <p className="health-subtitle" role={queryState === 'error' ? 'alert' : 'status'}>
                  {status}
                </p>
              )}
              {queryState === 'success' && results.length === 0 ? (
                <p className="empty-state">{t('collectionsUi.empty')}</p>
              ) : results.length > 0 ? (
                <VirtualKnowledgeNoteList notes={results} onOpenNote={onOpenNote} triageLabel="Open" />
              ) : null}
            </>
          ) : (
            <p className="empty-state">{t('collectionsUi.emptyGroups')}</p>
          )}

          <form
            className="smart-collection-form saved-views-form"
            onSubmit={(event) => {
              event.preventDefault()
              addCollection()
            }}
          >
            <h4>{t('collectionsUi.new')}</h4>
            <label>
              {t('collectionsUi.name')}
              <input value={draftLabel} onChange={(event) => setDraftLabel(event.target.value)} placeholder={t('collectionsUi.placeholder')} />
            </label>
            <label>
              {t('collectionsUi.query')}
              <input value={draftQuery} onChange={(event) => setDraftQuery(event.target.value)} placeholder="path has #review" />
              <small className="health-subtitle">{t('collectionsUi.queryHelp')}</small>
            </label>
            <button type="submit" className="primary-button" disabled={store.locked}>
              <Plus size={14} />
              {t('collectionsUi.add')}
            </button>
            {store.native ? (
              <button type="button" className="toolbar-button" disabled={store.locked} onClick={() => void store.save()}>
                {store.status === 'saved' ? t('collectionsUi.saved') : t('collectionsUi.save')}
              </button>
            ) : null}
            {store.status === 'failed' || store.status === 'blocked' ? <span role="alert">{t('graph.presetError')}</span> : null}
          </form>
        </div>
      </div>
    </div>
  )
})
