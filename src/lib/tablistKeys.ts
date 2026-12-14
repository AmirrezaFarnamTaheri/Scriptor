import type { KeyboardEvent } from 'react'

/** Follow the rendered tab order, scoped to this horizontal tablist. */
export function handleTablistKeys(event: KeyboardEvent<HTMLElement>) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
  const { key, currentTarget } = event
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return
  const tabs = Array.from(currentTarget.querySelectorAll<HTMLButtonElement>(
    ':scope > button[role="tab"]:not(:disabled, [hidden], [aria-disabled="true"])',
  ))
  const current = tabs.findIndex(tab => tab === event.target)
  if (current < 0) return
  event.preventDefault()
  const forward = getComputedStyle(currentTarget).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight'
  const step = key === forward ? 1 : -1
  const next = key === 'Home' ? 0 : key === 'End' ? tabs.length - 1 : (current + step + tabs.length) % tabs.length
  const target = tabs[next]
  target.focus()
  // The dock also uses a click on its selected tab to collapse the panel.
  if (target.getAttribute('aria-selected') !== 'true') target.click()
}
