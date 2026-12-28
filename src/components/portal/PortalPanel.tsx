import { memo, useMemo, useRef, useState } from 'react'
import { Layers, Pin, Plus, Search, Trash2 } from 'lucide-react'

import { parseShortcut, formatShortcutLabel, type PortalAction, type PortalCategory, type PortalItem } from '@scriptor/portal'

import { writeClipboardText } from '../../lib/clipboardText'
import { UnifiedPanelShell } from '../chrome/UnifiedPanelShell'
import type { PanelPresentation } from '../../hooks/usePanelPresentation'

interface PortalPanelProps {
  categories: PortalCategory[]
  itemsByCategory: Map<string, PortalItem[]>
  presentation?: PanelPresentation
  onClose: () => void
  onSaveItem: (item: PortalItem) => void
  onDeleteItem: (id: string) => void
  onInsert?: (body: string) => void
  onOpenNote?: (path: string) => void
}

const actionLabel = { copy: 'Copy', insert: 'Insert', 'open-note': 'Open note' }
const ACTIONS: PortalAction[] = ['copy', 'insert', 'open-note']

function matchesQuery(item: PortalItem, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return (
    item.title.toLowerCase().includes(needle) ||
    item.body.toLowerCase().includes(needle) ||
    (item.shortcut?.toLowerCase().includes(needle) ?? false)
  )
}

export const PortalPanel = memo(function PortalPanel({
  categories,
  itemsByCategory,
  presentation = 'dock-right',
  onClose,
  onSaveItem,
  onDeleteItem,
  onInsert,
  onOpenNote,
}: PortalPanelProps) {
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [activeCategory, setActiveCategory] = useState(categories[0]?.id ?? 'custom')
  const [searchQuery, setSearchQuery] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)
  const titleField = useRef<HTMLInputElement>(null)
  const editTrigger = useRef<HTMLButtonElement>(null)
  const newItemDraft = useRef<Partial<PortalItem>>({})
  const [draft, setDraft] = useState<Partial<PortalItem>>({
    categoryId: activeCategory,
    action: 'copy',
    shortcut: '',
  })

  const allItems = useMemo(() => {
    const items: PortalItem[] = []
    for (const category of categories) {
      items.push(...(itemsByCategory.get(category.id) ?? []))
    }
    return items
  }, [categories, itemsByCategory])

  const pinnedItems = useMemo(
    () => allItems.filter((item) => item.pinned && matchesQuery(item, searchQuery)),
    [allItems, searchQuery],
  )

  const visibleItems = useMemo(() => {
    const categoryItems = itemsByCategory.get(activeCategory) ?? []
    return categoryItems.filter((item) => matchesQuery(item, searchQuery))
  }, [activeCategory, itemsByCategory, searchQuery])

  const invokeItem = async (item: PortalItem) => {
    setError('')
    setNotice('')
    try {
      if (item.action === 'copy') {
        await writeClipboardText(item.body)
        setNotice('Copied ' + item.title)
      } else if (item.action === 'insert') onInsert?.(item.body)
      else onOpenNote?.(item.body.trim())
    } catch {
      setError(item.action === 'copy' ? 'Copy failed. Check clipboard access and try again.' : 'Could not run ' + item.title)
    }
  }

  const pinnedCopies = pinnedItems.filter(item => item.action === 'copy')
  const copyPinned = async () => {
    setError('')
    setNotice('')
    try {
      await writeClipboardText(pinnedCopies.map(item => item.body).join('\n'))
      setNotice('Copied ' + pinnedCopies.length + ' pinned items')
    } catch {
      setError('Copy failed. Check clipboard access and try again.')
    }
  }

  const saveDraft = () => {
    if (!draft.title?.trim() || !draft.body?.trim()) return
    setNotice('')
    const shortcut = parseShortcut(draft.shortcut)
    if (draft.shortcut?.trim() && !shortcut) return setError('Enter one key with optional modifiers, such as Mod+Shift+1.')
    if (shortcut && allItems.some(item => item.id !== draft.id && JSON.stringify(parseShortcut(item.shortcut)) === JSON.stringify(shortcut))) {
      return setError('This shortcut is already in use. Choose another one.')
    }
    setError('')
    const now = new Date().toISOString()
    onSaveItem({
      id: draft.id ?? crypto.randomUUID(),
      categoryId: draft.id ? draft.categoryId ?? activeCategory : activeCategory,
      title: draft.title.trim(),
      body: draft.body,
      action: draft.action ?? 'copy',
      shortcut: draft.shortcut?.trim() || null,
      pinned: draft.pinned ?? false,
      createdAt: draft.createdAt ?? now,
      updatedAt: now,
    })
    if (!draft.id || !newItemDraft.current.title && !newItemDraft.current.body) setEditorOpen(false)
    setDraft(draft.id ? newItemDraft.current : { categoryId: activeCategory, action: 'copy', shortcut: '' })
  }

  return (
    <UnifiedPanelShell
      title="Portal"
      icon={<Layers size={18} />}
      ariaLabel="Portal"
      helpTopic="portal"
      onClose={onClose}
      presentation={presentation}
      className="portal-panel knowledge-filters-panel"
      wide
      tabs={categories.map((category) => ({ id: category.id, label: category.label }))}
      activeTab={activeCategory}
      onTabChange={setActiveCategory}
    >
      <div className="portal-body knowledge-filter-body">
        <div className="portal-toolbar">
          <label className="portal-search">
            <Search size={14} />
            <input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Filter portal items…"
              aria-label="Filter portal items"
            />
          </label>
          {!editorOpen && <button className="toolbar-button" type="button" onClick={() => {
            setEditorOpen(true)
            requestAnimationFrame(() => titleField.current?.focus())
          }}>New item</button>}
          {pinnedCopies.length > 1 ? (
            <button type="button" className="toolbar-button" onClick={() => void copyPinned()}>
              Copy pinned ({pinnedCopies.length})
            </button>
          ) : null}
        </div>

        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert" className="error-state">{error}</p>}
        {pinnedItems.length > 0 ? (
          <section className="portal-pinned-section" aria-label="Pinned portal items">
            <h3>
              <Pin size={14} />
              Pinned
            </h3>
            <ul className="portal-item-list portal-pinned-list">
              {pinnedItems.map((item) => (
                <li key={`pinned-${item.id}`} className="portal-item-row is-pinned">
                  <div className="portal-item-content">
                    <div className="portal-item-heading">
                      <strong>{item.title}</strong>
                      {item.shortcut ? <small>{formatShortcutLabel(item.shortcut)}</small> : null}
                    </div>
                  </div>
                  <button type="button" className="toolbar-button" onClick={() => void invokeItem(item)} aria-label={actionLabel[item.action] + ' ' + item.title}>
                    {actionLabel[item.action]}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <ul className="portal-item-list">
          {visibleItems.length === 0 ? (
            <li className="empty-state">
              {searchQuery.trim() ? 'No items match your filter.' : 'No items in this category yet.'}
            </li>
          ) : (
            visibleItems.map((item) => (
              <li key={item.id} className={`portal-item-row${item.pinned ? ' is-pinned' : ''}`}>
                <div className="portal-item-content">
                  <div className="portal-item-heading">
                    <strong>
                      {item.pinned ? <Pin size={12} /> : null}
                      {item.title}
                    </strong>
                    {item.shortcut ? <small>{formatShortcutLabel(item.shortcut)}</small> : null}
                  </div>
                  <p>
                    {item.body.slice(0, 120)}
                    {item.body.length > 120 ? '…' : ''}
                  </p>
                </div>
                <div className="portal-item-actions">
                  <button type="button" className="toolbar-button" onClick={() => void invokeItem(item)} aria-label={actionLabel[item.action] + ' ' + item.title}>
                    {actionLabel[item.action]}
                  </button>
                    <button type="button" className="toolbar-button" onClick={(event) => {
                      if (!draft.id) newItemDraft.current = draft
                      editTrigger.current = event.currentTarget
                      setError('')
                      setNotice('')
                      setEditorOpen(true)
                      setDraft(item)
                      requestAnimationFrame(() => titleField.current?.focus())
                    }} title="Edit">
                    Edit
                  </button>
                  <button type="button" className="icon-button" onClick={() => {
                    if (draft.id === item.id) setDraft(newItemDraft.current)
                    onDeleteItem(item.id)
                  }} aria-label={'Delete ' + item.title}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            ))
          )}
        </ul>

        {editorOpen && <form
          className="portal-form saved-views-form"
          onSubmit={(event) => {
            event.preventDefault()
            saveDraft()
          }}
        >
          <h3>{draft.id ? 'Edit item' : 'New item'}</h3>
          <label>
            Title
            <input ref={titleField} value={draft.title ?? ''} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} />
          </label>
          <label>
            Body
            <textarea rows={4} value={draft.body ?? ''} onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))} />
          </label>
          <label>
            Action
            <select
              value={draft.action ?? 'copy'}
              onChange={(e) => setDraft((d) => ({ ...d, action: e.target.value as PortalAction }))}
            >
              {ACTIONS.map((action) => (
                <option key={action} value={action}>
                  {actionLabel[action]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Shortcut (e.g. mod+shift+1)
            <input
              value={draft.shortcut ?? ''}
              onChange={(e) => setDraft((d) => ({ ...d, shortcut: e.target.value }))}
              placeholder="mod+shift+1"
            />
          </label>
          <label className="diagnostics-opt-in">
            <input
              type="checkbox"
              checked={draft.pinned ?? false}
              onChange={(event) => setDraft((d) => ({ ...d, pinned: event.target.checked }))}
            />
            <span>Pin for quick invoke bar and shortcut palette</span>
          </label>
          <button type="submit" className="primary-button" disabled={!draft.title?.trim() || !draft.body?.trim()}>
            {!draft.id && <Plus size={14} />}
            {draft.id ? 'Update item' : 'Add item'}
          </button>
          {draft.id && (
            <button type="button" className="toolbar-button" onClick={() => {
              setDraft(newItemDraft.current)
              setError('')
              if (editTrigger.current?.isConnected) editTrigger.current.focus()
              else titleField.current?.focus()
            }}>Cancel edit</button>
          )}
          {!draft.id && <button type="button" className="toolbar-button" onClick={() => setEditorOpen(false)}>Hide editor</button>}
        </form>}
      </div>
    </UnifiedPanelShell>
  )
})
