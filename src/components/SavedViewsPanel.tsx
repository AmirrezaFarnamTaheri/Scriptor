import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, Search, X } from 'lucide-react'

import { vaultListViewNotes } from '../bridge/commands'
import { isNativeBridgeAvailable } from '../bridge/platform'
import { useEscapeToClose } from '../hooks/useEscapeToClose'
import { useVaultPresets, VAULT_SAVED_VIEWS_PATH } from '../lib/vaultPresets'
import type { ViewNoteHit } from '../types/vault'
import { expectArray, expectRecord, expectString } from '../lib/runtimeSchema'
import { DatabaseStudioPanel } from './DatabaseStudioPanel'

interface SavedViewsPanelProps {
  embedded?: boolean
  vaultOpen: boolean
  vaultId?: string | null
  onClose: () => void
  onOpenNote: (path: string) => void
  runSourceNoteMutation?: (path:string,mutation:()=>Promise<void>)=>Promise<boolean>
  promptText: (request: {
    title: string
    label: string
    defaultValue: string
    submitLabel?: string
    helpTopic?: string
  }) => Promise<string | null>
}

interface SavedViewPreset {
  id: string
  label: string
  titleContains: string
  tagHas: string
  pathMatches: string
  modifiedWithinDays: string
  inboxOnly?: boolean
}

function validatePresets(value: unknown): SavedViewPreset[] {
  const parsed = expectArray(value, 'saved views').map((item, index) => {
    const context = `saved views[${index}]`
    const record = expectRecord(item, context)
    return {
      id: expectString(record, 'id', context),
      label: expectString(record, 'label', context),
      titleContains: expectString(record, 'titleContains', context),
      tagHas: expectString(record, 'tagHas', context),
      pathMatches: expectString(record, 'pathMatches', context),
      modifiedWithinDays: expectString(record, 'modifiedWithinDays', context),
      ...(typeof record.inboxOnly === 'boolean' ? { inboxOnly: record.inboxOnly } : {}),
    }
  })
  return parsed.length > 0 ? parsed : defaultPresets()
}

function defaultPresets(): SavedViewPreset[] {
  return [
    {
      id: 'recent-week',
      label: 'Modified this week',
      titleContains: '',
      tagHas: '',
      pathMatches: '',
      modifiedWithinDays: '7',
    },
    {
      id: 'inbox',
      label: 'Inbox (unorganized)',
      titleContains: '',
      tagHas: '',
      pathMatches: '',
      modifiedWithinDays: '',
      inboxOnly: true,
    },
  ]
}

function buildFilterJson(input: {
  titleContains: string
  tagHas: string
  pathMatches: string
  modifiedWithinDays: string
  inboxOnly?: boolean
}): string {
  const conditions: Array<{ op: string; value?: string }> = []
  const title = input.titleContains.trim()
  const tag = input.tagHas.trim().replace(/^#/, '')
  const path = input.pathMatches.trim()
  const days = input.modifiedWithinDays.trim()

  if (input.inboxOnly) {
    conditions.push({ op: 'in inbox' })
  }
  if (title.length > 0) {
    conditions.push({ op: 'title contains', value: title })
  }
  if (tag.length > 0) {
    conditions.push({ op: 'tag has', value: tag })
  }
  if (path.length > 0) {
    conditions.push({ op: 'path matches', value: path })
  }
  if (days.length > 0) {
    conditions.push({ op: 'modified within days', value: days })
  }

  if (conditions.length === 0) {
    return '{"any":[{"op":"title contains","value":""}]}'
  }
  return JSON.stringify({ all: conditions })
}

export const SavedViewsPanel = memo(function SavedViewsPanel({
  embedded = false,
  vaultOpen,
  vaultId = null,
  onClose,
  onOpenNote,
  runSourceNoteMutation,
  promptText,
}: SavedViewsPanelProps) {
  const canQuery = vaultOpen && Boolean(vaultId) && isNativeBridgeAvailable()
  const [studioOpen, setStudioOpen] = useState(false)
  const [titleContains, setTitleContains] = useState('')
  const [tagHas, setTagHas] = useState('')
  const [pathMatches, setPathMatches] = useState('')
  const [modifiedWithinDays, setModifiedWithinDays] = useState('')
  const [inboxOnly, setInboxOnly] = useState(false)
  const [queryState, setQueryState] = useState<{ scope: string; results: ViewNoteHit[]; status: string }>({
    scope: '', results: [], status: 'Build a filter and run search.',
  })
  // Both explicit and debounced searches share one ordering authority.
  const queryRequestIdRef = useRef(0)
  const store = useVaultPresets(VAULT_SAVED_VIEWS_PATH, vaultOpen ? vaultId : null, defaultPresets, validatePresets)
  const presets = store.items

  useEscapeToClose(!embedded, onClose)

  const filterJson = useMemo(
    () =>
      buildFilterJson({
        titleContains,
        tagHas,
        pathMatches,
        modifiedWithinDays,
        inboxOnly,
      }),
    [inboxOnly, modifiedWithinDays, pathMatches, tagHas, titleContains],
  )

  // The vault and filters own the visible rows. Mask the previous scope
  // immediately on render, before a new effect can schedule its native read.
  const queryScope = useMemo(
    () => JSON.stringify([vaultId, canQuery, filterJson]),
    [vaultId, canQuery, filterJson],
  )
  const results = queryState.scope === queryScope ? queryState.results : []
  const status = queryState.scope === queryScope ? queryState.status : 'Searching…'

  const readCurrentQuery = useCallback(async (requestId: number, scope: string) => {
    try {
      const hits = await vaultListViewNotes(filterJson, vaultId)
      if (requestId !== queryRequestIdRef.current) return
      setQueryState({
        scope, results: hits,
        status: `${hits.length} note${hits.length === 1 ? '' : 's'} match this view`,
      })
    } catch (error) {
      if (requestId !== queryRequestIdRef.current) return
      setQueryState({
        scope, results: [],
        status: error instanceof Error ? error.message : 'Could not run this saved search',
      })
    }
  }, [filterJson, vaultId])

  const runQuery = useCallback(async () => {
    if (!canQuery) return
    const requestId = ++queryRequestIdRef.current
    setQueryState({ scope: queryScope, results: [], status: 'Searching…' })
    await readCurrentQuery(requestId, queryScope)
  }, [canQuery, queryScope, readCurrentQuery])

  useEffect(() => {
    // Invalidate both earlier manual and automatic reads at a scope change.
    const requestId = ++queryRequestIdRef.current
    if (!canQuery) {
      setQueryState({ scope: queryScope, results: [], status: 'Build a filter and run search.' })
      return
    }
    setQueryState({ scope: queryScope, results: [], status: 'Searching…' })
    let cancelled = false
    const timer = setTimeout(() => {
      // A later manual submission supersedes this debounce as well.
      if (!cancelled && requestId === queryRequestIdRef.current) {
        void readCurrentQuery(requestId, queryScope)
      }
    }, 150)
    return () => {
      cancelled = true
      clearTimeout(timer)
      // Also prevent late manual results from setting state after unmount.
      queryRequestIdRef.current += 1
    }
  }, [canQuery, filterJson, vaultId, queryScope, readCurrentQuery])

  const applyPreset = (preset: SavedViewPreset) => {
    setTitleContains(preset.titleContains)
    setTagHas(preset.tagHas)
    setPathMatches(preset.pathMatches)
    setModifiedWithinDays(preset.modifiedWithinDays)
    setInboxOnly(Boolean(preset.inboxOnly))
  }

  const saveCurrentPreset = () => {
    void promptText({
      title: 'Save view',
      label: 'Name for this saved view',
      defaultValue: 'My view',
      submitLabel: 'Save',
      helpTopic: 'saved-views',
    }).then((label) => {
      if (!label) return
      const next: SavedViewPreset = {
        id: crypto.randomUUID(),
        label,
        titleContains,
        tagHas,
        pathMatches,
        modifiedWithinDays,
        inboxOnly,
      }
      const updated = [...presets, next]
      store.edit(updated)
    })
  }

  const body = (
    <>
      {embedded ? (
        <p className="health-subtitle">{canQuery ? status : 'Open a vault in the desktop app.'}</p>
      ) : null}

      <div className="saved-views-presets">
          {presets.map((preset) => (
            <button key={preset.id} type="button" className="toolbar-button" onClick={() => applyPreset(preset)}>
              {preset.label}
            </button>
          ))}
          <button type="button" className="toolbar-button" disabled={store.locked} onClick={saveCurrentPreset}>
            Save current…
          </button>
          {store.native ? (
            <button type="button" className="toolbar-button" disabled={store.locked} onClick={() => void store.save()}>
              {store.status === 'saved' ? 'Saved to vault' : 'Save presets to vault'}
            </button>
          ) : null}
          {store.status === 'failed' || store.status === 'blocked' ? <span role="alert">Could not {store.status === 'blocked' ? 'read' : 'save'} vault presets.</span> : null}
        </div>

        <form
          className="saved-views-form"
          onSubmit={(event) => {
            event.preventDefault()
            void runQuery()
          }}
        >
          <label>
            Title contains
            <input value={titleContains} onChange={(event) => setTitleContains(event.target.value)} />
          </label>
          <label>
            Tag has
            <input value={tagHas} onChange={(event) => setTagHas(event.target.value)} placeholder="project" />
          </label>
          <label>
            Path matches
            <input value={pathMatches} onChange={(event) => setPathMatches(event.target.value)} placeholder="notes/*" />
          </label>
          <label>
            Modified within days
            <input
              type="number"
              min={1}
              value={modifiedWithinDays}
              onChange={(event) => setModifiedWithinDays(event.target.value)}
              placeholder="7"
            />
          </label>
          <label className="saved-view-inbox">
            <input type="checkbox" checked={inboxOnly} onChange={event => setInboxOnly(event.target.checked)} />
            Inbox only
          </label>
          {(titleContains || tagHas || pathMatches || modifiedWithinDays || inboxOnly) && (
            <button type="button" className="toolbar-button" onClick={() => {
              setTitleContains('')
              setTagHas('')
              setPathMatches('')
              setModifiedWithinDays('')
              setInboxOnly(false)
            }}>Clear filters</button>
          )}
          <button type="submit" className="primary-button" disabled={!canQuery}>
            <Search size={16} />
            Run view
          </button>
        </form>

        <ul className="knowledge-note-list">
          {results.map((note) => (
            <li key={note.path}>
              <button
                type="button"
                onClick={() => {
                  onOpenNote(note.path)
                  if (!embedded) onClose()
                }}
              >
                <span>{note.title}</span>
                <small>{note.path}</small>
              </button>
            </li>
          ))}
        </ul>
    </>
  )

  if (studioOpen) return <DatabaseStudioPanel key={vaultId} vaultOpen={vaultOpen} vaultId={vaultId} onClose={() => setStudioOpen(false)} onOpenNote={onOpenNote} embedded={embedded} runSourceNoteMutation={runSourceNoteMutation} />

  if (embedded) {
    return <div className="knowledge-workbench-embed"><button type="button" className="toolbar-button saved-views-studio-action" onClick={() => setStudioOpen(true)}>Open Database Studio</button>{body}</div>
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="saved-views-panel knowledge-filters-panel" data-help-topic="saved-views"
        role="dialog"
        aria-label="Saved views"
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <h2>
              <Bookmark size={18} />
              Saved views
            </h2>
            <p className="health-subtitle">{canQuery ? status : 'Open a vault in the desktop app.'}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close saved views">
            <X />
          </button>
        </header>
        <button type="button" className="toolbar-button saved-views-studio-action" onClick={() => setStudioOpen(true)}>Open Database Studio</button>
        {body}
      </section>
    </div>
  )
})
