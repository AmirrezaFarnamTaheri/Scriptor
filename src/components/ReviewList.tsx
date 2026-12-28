import { useState, type ReactNode } from 'react'

import { useI18n } from '../lib/i18n'

/** Keep large import reports navigable without rendering thousands of rows. */
export function ReviewList<T>({ label, items, render }: {
  label: string
  items: readonly T[]
  render: (item: T) => ReactNode
}) {
  const { t } = useI18n()
  const [offset, setOffset] = useState(0)
  const size = 10
  const start = offset < items.length ? offset : 0
  const end = Math.min(start + size, items.length)
  return <>
    <ul aria-label={label}>
      {items.slice(start, end).map((item, index) => <li key={start + index}>{render(item)}</li>)}
    </ul>
    {items.length > size && <div className="review-pagination" role="group" aria-label={label}>
      <button type="button" className="toolbar-button" disabled={!start} onClick={() => setOffset(start - size)}>{t('actions.previousPage')}</button>
      <span role="status">{t('actions.pageRange', {start:start+1, end, total:items.length})}</span>
      <button type="button" className="toolbar-button" disabled={end === items.length} onClick={() => setOffset(end)}>{t('actions.nextPage')}</button>
    </div>}
  </>
}
