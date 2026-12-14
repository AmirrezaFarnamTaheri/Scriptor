export interface ParsedShortcut {
  mod: boolean
  shift: boolean
  alt: boolean
  key: string
}

/** Parse `mod+shift+1` style shortcut strings. */
export function parseShortcut(raw: string | null | undefined): ParsedShortcut | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const parts = raw.toLowerCase().split('+').map((part) => part.trim())
  if (parts.some(part => !part)) return null

  const parsed: ParsedShortcut = { mod: false, shift: false, alt: false, key: '' }
  for (const part of parts) {
    if (part === 'mod' || part === 'ctrl' || part === 'control' || part === 'cmd' || part === 'meta') {
      parsed.mod = true
      continue
    }
    if (part === 'shift') {
      parsed.shift = true
      continue
    }
    if (part === 'alt' || part === 'option') {
      parsed.alt = true
      continue
    }
    if (parsed.key) return null
    parsed.key = part
  }
  if (!parsed.key) return null
  return parsed
}

function matchesModifiers(event: KeyboardEvent, mod: boolean): boolean {
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
  return isMac ? !event.ctrlKey && event.metaKey === mod : !event.metaKey && event.ctrlKey === mod
}

export function shortcutMatches(event: KeyboardEvent, shortcut: ParsedShortcut): boolean {
  if (!matchesModifiers(event, shortcut.mod)) return false
  if (event.shiftKey !== shortcut.shift) return false
  if (event.altKey !== shortcut.alt) return false
  // Shift changes the printed character on the number row (e.g. 1 → !).
  return event.key.toLowerCase() === shortcut.key ||
    (shortcut.shift && /^[0-9]$/.test(shortcut.key) && event.code === 'Digit' + shortcut.key)
}

export function formatShortcutLabel(raw: string | null | undefined): string {
  const parsed = parseShortcut(raw)
  if (!parsed) return ''
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
  const parts: string[] = []
  if (parsed.mod) parts.push(isMac ? '⌘' : 'Ctrl')
  if (parsed.shift) parts.push(isMac ? '⇧' : 'Shift')
  if (parsed.alt) parts.push(isMac ? '⌥' : 'Alt')
  parts.push(parsed.key.toUpperCase())
  return parts.join(isMac ? '' : '+')
}
