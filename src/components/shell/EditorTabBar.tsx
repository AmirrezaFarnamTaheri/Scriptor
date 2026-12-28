import { memo, useContext, useId, useLayoutEffect, useRef } from 'react'
import { RotateCcw, FileText, Pin, X } from 'lucide-react'

import { useI18n } from '../../lib/i18n'
import { WorkspaceHeaderActionsContext } from './WorkspaceHeaderActionsContext'

export interface OpenTab {
  path: string
  title: string
  contentHash: string
  pinned?: boolean
}

export interface EditorTabBarProps {
  activePath: string | null
  openTabs: OpenTab[]
  isNoteDirty?: boolean
  inboxPaths?: Set<string>
  canReopenClosedTab?: boolean
  onReopenClosedTab?: () => void
  onTogglePinTab?: (path: string) => void
  onOpenTab: (path: string) => void
  onCloseTab: (path: string) => void
}

export const EditorTabBar = memo(function EditorTabBar({
  activePath,
  openTabs,
  isNoteDirty,
  inboxPaths,
  canReopenClosedTab,
  onReopenClosedTab,
  onTogglePinTab,
  onOpenTab,
  onCloseTab,
}: EditorTabBarProps) {
  const { t } = useI18n()
  const tabListId = useId()
  const workspaceHeaderActions = useContext(WorkspaceHeaderActionsContext)
  const stripRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const strip = stripRef.current
    const selected = strip?.querySelector<HTMLElement>('.tab-item.active')
    if (!strip || !selected) return
    const reveal = () => {
      const bounds = strip.getBoundingClientRect()
      const target = selected.offsetWidth <= strip.clientWidth ? selected : selected.querySelector('.tab-title')
      if (!target || !bounds.width) return
      const rect = target.getBoundingClientRect()
      if (rect.left < bounds.left) strip.scrollLeft += rect.left - bounds.left
      else if (rect.right > bounds.right) strip.scrollLeft += rect.right - bounds.right
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(strip)
    observer.observe(selected)
    return () => observer.disconnect()
  }, [activePath, openTabs, canReopenClosedTab])

  return (
    <div
      className="tabs-row"
      data-help-topic="tabs"
      role="group"
      aria-label={t('editor.tabBar.editorTabs')}
    >
      <div ref={stripRef} className="tabs-note-scroll">
      {openTabs.length > 0 ? (
        <span
          className="tab-list-semantic"
          role="tablist"
          aria-label={t('editor.tabBar.openNotes')}
          aria-owns={openTabs.map((_, index) => `${tabListId}-${index}`).join(' ')}
        />
      ) : null}
      {canReopenClosedTab && onReopenClosedTab ? (
        <span role="presentation">
          <button
            type="button"
            className="tab-reopen"
            onClick={onReopenClosedTab}
            aria-label={t('editor.tabBar.reopen')}
            title={t('editor.tabBar.reopen')}
          >
            <RotateCcw aria-hidden="true" />
          </button>
        </span>
      ) : null}
      {openTabs.length === 0 ? (
        <span className="empty-tab" role="presentation">{t('editor.tabBar.noNote')}</span>
      ) : (
        openTabs.map((tab, tabIndex) => (
          <div
            className={`tab-item${tab.path === activePath ? ' active' : ''}${tab.path === activePath && isNoteDirty ? ' tab-dirty' : ''}${tab.pinned ? ' tab-pinned' : ''}`}
            key={tab.path}
            role="presentation"
          >
            <button
              id={`${tabListId}-${tabIndex}`}
              type="button"
              className="tab tab-main"
              role="tab"
              aria-selected={tab.path === activePath}
              tabIndex={tab.path === activePath ? 0 : -1}
              onClick={() => onOpenTab(tab.path)}
              onKeyDown={(event) => {
                let targetIndex = tabIndex
                const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
                if (event.key === 'ArrowLeft') targetIndex = (tabIndex + (rtl ? 1 : -1) + openTabs.length) % openTabs.length
                else if (event.key === 'ArrowRight') targetIndex = (tabIndex + (rtl ? -1 : 1) + openTabs.length) % openTabs.length
                else if (event.key === 'Home') targetIndex = 0
                else if (event.key === 'End') targetIndex = openTabs.length - 1
                else return
                event.preventDefault()
                const target = openTabs[targetIndex]
                const tabRow = event.currentTarget.closest('.tabs-row')
                onOpenTab(target.path)
                requestAnimationFrame(() => {
                  const tabButtons = tabRow?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                  tabButtons?.[targetIndex]?.focus()
                })
              }}
            >
              <FileText aria-hidden="true" />
              <span className="tab-title">{tab.title}</span>
              {inboxPaths?.has(tab.path) ? (
                <span className="tab-lifecycle inbox" title={t('editor.tabBar.inbox')}>
                  {t('editor.tabBar.inboxShort')}
                </span>
              ) : null}
              {tab.path === activePath && isNoteDirty ? (
                <span className="tab-dirty-dot" aria-label={t('editor.tabBar.unsaved')} title={t('editor.tabBar.unsaved')} />
              ) : null}
            </button>
            {onTogglePinTab ? (
              <button
                type="button"
                className={`tab-icon-button tab-pin${tab.pinned ? ' active' : ''}`}
                aria-label={tab.pinned ? t('editor.tabBar.unpin', { title: tab.title }) : t('editor.tabBar.pin', { title: tab.title })}
                title={tab.pinned ? t('editor.tabBar.unpinTab') : t('editor.tabBar.pinTab')}
                onClick={() => onTogglePinTab(tab.path)}
              >
                <Pin aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              className="tab-icon-button tab-close"
              aria-label={t('editor.tabBar.close', { title: tab.title })}
              title={t('editor.tabBar.closeTab')}
              onClick={() => onCloseTab(tab.path)}
            >
              <X aria-hidden="true" />
            </button>
          </div>
        ))
      )}
      </div>
      {workspaceHeaderActions}
    </div>
  )
})
