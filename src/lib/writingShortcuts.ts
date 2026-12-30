import { formatShortcut } from './keyboardShortcuts'
import type { EditorTransformAction } from '@scriptor/editor'

export const writingShortcuts = [
  { label: 'Bold', action: 'bold', shortcut: 'Mod+B' },
  { label: 'Italic', action: 'italic', shortcut: 'Mod+I' },
  { label: 'Underline', action: 'underline', shortcut: 'Mod+U' },
  { label: 'Strikethrough', action: 'strikethrough', shortcut: 'Mod+Shift+X' },
  { label: 'Inline code', action: 'code', shortcut: 'Mod+Backquote' },
  { label: 'Insert link', action: 'link', shortcut: 'Mod+Shift+K' },
  { label: 'Save note', action: 'save', shortcut: 'Mod+S' },
] as const satisfies readonly { label: string; action: EditorTransformAction | 'save'; shortcut: string }[]

export function writingHint(label: string, action: EditorTransformAction) {
  const entry = writingShortcuts.find(item => item.action === action)
  return entry ? label + ' (' + formatShortcut(entry.shortcut) + ')' : label
}
