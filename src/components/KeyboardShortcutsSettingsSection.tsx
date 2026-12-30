import { memo, useMemo, useState } from 'react'

import { useKeyboardShortcuts, isValidShortcut } from '../hooks/useKeyboardShortcuts'
import { COMMAND_SHORTCUT_REGISTRY } from '../lib/commandShortcutRegistry'
import { writingShortcuts } from '../lib/writingShortcuts'
import { formatShortcut } from '../lib/keyboardShortcuts'

interface DraftShortcut {
  value: string
  error: string | null
}

export const KeyboardShortcutsSettingsSection = memo(function KeyboardShortcutsSettingsSection() {
  const shortcuts = useKeyboardShortcuts()
  const [editing, setEditing] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [drafts, setDrafts] = useState<Record<string, DraftShortcut>>({})

  const visibleEntries = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    if (!normalized) return COMMAND_SHORTCUT_REGISTRY
    return COMMAND_SHORTCUT_REGISTRY.filter((entry) =>
      `${entry.label} ${entry.id}`.toLowerCase().includes(normalized),
    )
  }, [query])

  const search = query.trim().toLowerCase()
  const writingMatches = writingShortcuts.filter(item =>
    (item.label + ' ' + formatShortcut(item.shortcut)).toLowerCase().includes(search),
  )

  const effectiveValue = (commandId: string, defaultShortcut?: string) => {
    const draft = drafts[commandId]
    if (draft) return draft.value
    return shortcuts.getShortcut(commandId, defaultShortcut) ?? ''
  }

  const save = (commandId: string, defaultShortcut?: string) => {
    const raw = effectiveValue(commandId, defaultShortcut).trim()
    if (raw.length === 0) {
      shortcuts.setShortcut(commandId, null)
      setDrafts((current) => ({ ...current, [commandId]: { value: '', error: null } }))
      return
    }
    if (!isValidShortcut(raw)) {
      setDrafts((current) => ({
        ...current,
        [commandId]: { value: raw, error: 'Use a key with supported modifiers, for example Mod+K or Alt+G.' },
      }))
      return
    }
    const normalized = formatShortcut(raw) ?? raw
    const conflict = COMMAND_SHORTCUT_REGISTRY.find((entry) => {
      if (entry.id === commandId) return false
      const other = shortcuts.getShortcut(entry.id, entry.defaultShortcut)?.trim() ?? ''
      return other.length > 0 && (formatShortcut(other) ?? other) === normalized
    })
    if (conflict) {
      setDrafts((current) => ({
        ...current,
        [commandId]: { value: raw, error: `Already assigned to “${conflict.label}”. Choose another shortcut.` },
      }))
      return
    }
    shortcuts.setShortcut(commandId, raw)
    setDrafts((current) => ({ ...current, [commandId]: { value: raw, error: null } }))
  }

  const hasAnyOverride = COMMAND_SHORTCUT_REGISTRY.some((entry) => shortcuts.hasOverride(entry.id))

  const resetAll = () => {
    shortcuts.resetAllShortcuts()
    setDrafts({})
  }

  return (
    <section className="settings-section keyboard-shortcuts-settings" aria-labelledby="keyboard-shortcuts-heading" data-help-topic="shortcuts">
      <div className="settings-section-heading-row">
        <div>
          <h3 id="keyboard-shortcuts-heading">Keyboard shortcuts</h3>
          <p className="health-subtitle">
            Select a key to edit it. Clear it to disable the shortcut.
          </p>
        </div>
        {hasAnyOverride ? (
          <button type="button" className="toolbar-button" onClick={resetAll}>
            Reset all
          </button>
        ) : null}
      </div>

      <label className="settings-field">
        Search commands
        <input
          type="search"
          value={query}
          placeholder="Search commands…"
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>

      {writingMatches.length > 0 && (
        <details key={search ? 'filtered' : 'all'} open={Boolean(search)}>
          <summary>Writing shortcuts</summary>
          {writingMatches.map(item => (
            <div key={item.action} className="settings-section-heading-row">
              <span>{item.label}</span>
              <kbd>{formatShortcut(item.shortcut)}</kbd>
            </div>
          ))}
        </details>
      )}

      <div className={`shortcut-table${hasAnyOverride ? '' : ' shortcut-table--no-actions'}`} role="table" aria-label="Keyboard shortcuts">
        <div className="shortcut-table-header" role="row">
          <span role="columnheader">Command</span>
          <span role="columnheader">Shortcut</span>
          {hasAnyOverride ? <span role="columnheader">Actions</span> : null}
        </div>
        {visibleEntries.map((entry) => {
          const value = effectiveValue(entry.id, entry.defaultShortcut)
          const effectiveDisplay = value ? formatShortcut(value) ?? value : ''
          const draft = drafts[entry.id]
          const hasOverride = shortcuts.hasOverride(entry.id)
          return (
            <div className="shortcut-table-row" role="row" key={entry.id}>
              <div role="cell" className="shortcut-command-copy">
                <strong title={`Command ID: ${entry.id}`}>{entry.label}</strong>
              </div>
              <div role="cell">
                {editing !== entry.id ? (
                  <button type="button" className="toolbar-button" aria-label={`Edit shortcut for ${entry.label}`}
                    onClick={() => setEditing(entry.id)}>
                    {effectiveDisplay || 'Disabled'}
                  </button>
                ) : <>
                <label className="sr-only" htmlFor={`shortcut-${entry.id}`}>Shortcut for {entry.label}</label>
                <input
                  ref={node => { if (node && node.dataset.initialized !== 'yes') { node.dataset.initialized = 'yes'; node.focus() } }}
                  id={`shortcut-${entry.id}`}
                  className={draft?.error ? 'shortcut-input invalid' : 'shortcut-input'}
                  value={value}
                  placeholder={entry.defaultShortcut ?? 'Unassigned'}
                  aria-invalid={Boolean(draft?.error)}
                  aria-describedby={draft?.error ? `shortcut-error-${entry.id}` : undefined}
                  onChange={(event) => {
                    const next = event.target.value
                    setDrafts((current) => ({ ...current, [entry.id]: { value: next, error: null } }))
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return
                    event.preventDefault()
                    save(entry.id, entry.defaultShortcut)
                  }}
                  onBlur={() => {
                    if (!drafts[entry.id]) return
                    save(entry.id, entry.defaultShortcut)
                  }}
                />
                </>}
                {draft?.error ? (
                  <small id={`shortcut-error-${entry.id}`} className="settings-field-error" role="alert">{draft.error}</small>
                ) : editing !== entry.id ? null : !value ? (
                  <small className="shortcut-effective-label">Disabled</small>
                ) : effectiveDisplay !== value ? (
                  // The input already shows the stored shortcut, and most defaults
                  // are stored in the same human-readable form the helper would
                  // print (`Alt+I` under an `Alt+I` input). Only speak up when
                  // normalising actually changes something — `mod+i` becoming
                  // `Ctrl+I`, or a Mac glyph row.
                  <small className="shortcut-effective-label">Displays as {effectiveDisplay}</small>
                ) : null}
              </div>
              {hasAnyOverride ? <div role="cell" className="shortcut-row-actions">
                {hasOverride ? (
                  <button
                    type="button"
                    className="toolbar-button"
                    onClick={() => {
                      shortcuts.resetShortcut(entry.id)
                      setDrafts((current) => {
                        const next = { ...current }
                        delete next[entry.id]
                        return next
                      })
                    }}
                  >
                    Reset
                  </button>
                ) : null}
              </div> : null}
            </div>
          )
        })}
      </div>
      {visibleEntries.length === 0 && writingMatches.length === 0 ? (
        <div className="shortcut-no-results">
          <p className="empty-state">No commands match this search.</p>
          <button type="button" className="toolbar-button" onClick={() => setQuery('')}>Clear search</button>
        </div>
      ) : null}
    </section>
  )
})
