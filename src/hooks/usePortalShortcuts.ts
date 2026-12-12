import { useEffect } from 'react'

import { parseShortcut, shortcutMatches, type PortalItem } from '@scriptor/portal'

import { writeClipboardText } from '../lib/clipboardText'

interface UsePortalShortcutsOptions {
  items: PortalItem[]
  enabled?: boolean
  onNotice: (message: string) => void
  onInsert?: (body: string) => void
  onOpenNote?: (path: string) => void
}

export function usePortalShortcuts({
  items,
  enabled = true,
  onNotice,
  onInsert,
  onOpenNote,
}: UsePortalShortcutsOptions): void {
  useEffect(() => {
    if (!enabled) return

    const shortcuts = items
      .map((item) => ({ item, parsed: parseShortcut(item.shortcut) }))
      .filter((entry): entry is { item: PortalItem; parsed: NonNullable<ReturnType<typeof parseShortcut>> } =>
        Boolean(entry.parsed),
      )

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || document.querySelector('[aria-modal=true]')) return
      const target = event.target
      if (
        target instanceof HTMLSelectElement ||
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return
      }

      for (const { item, parsed } of shortcuts) {
        if (!shortcutMatches(event, parsed)) continue
        event.preventDefault()
        if (item.action === 'copy') {
          void writeClipboardText(item.body).then(
            () => onNotice('Copied ' + item.title),
            () => onNotice('Copy failed. Check clipboard access and try again.'),
          )
        } else if (item.action === 'insert') {
          onInsert?.(item.body)
        } else if (item.action === 'open-note') {
          onOpenNote?.(item.body.trim())
        }
        return
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, items, onInsert, onOpenNote, onNotice])
}
