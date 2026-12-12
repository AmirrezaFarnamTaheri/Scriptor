import { useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

import type { LinkRewritePreview } from '../types/vault'
import { useEscapeToClose } from '../hooks/useEscapeToClose'
import { useFocusTrap } from '../hooks/useFocusTrap'

interface LinkRewriteDialogProps {
  title: string
  subtitle: string
  preview: LinkRewritePreview | null
  isApplying: boolean
  applyLabel?: string
  onInvalidate: () => void
  onClose: () => void
  onPreview: () => void
  onApply: () => void
  children: ReactNode
}

export function LinkRewriteDialog({
  title,
  subtitle,
  preview,
  isApplying,
  applyLabel = 'Apply rewrite',
  onInvalidate,
  onClose,
  onPreview,
  onApply,
  children,
}: LinkRewriteDialogProps) {
  const dialogRef = useRef<HTMLFormElement>(null)
  useEscapeToClose(true, onClose)
  useFocusTrap(dialogRef, { active: true })

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <form
        ref={dialogRef}
        className="rename-dialog"
        role="dialog"
        data-help-topic="rename"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        onChange={onInvalidate}
        onSubmit={(event) => {
          event.preventDefault()
          if (!isApplying) {
            if (preview) onApply()
            else onPreview()
          }
        }}
      >
        <header>
          <h2>{title}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </header>

        <p className="rename-current-path">
          <span>{subtitle}</span>
        </p>

        {children}

        <div className="rename-actions">
          <button type="button" className="toolbar-button" disabled={isApplying} onClick={onPreview}>
            Dry run
          </button>
          <button type="submit" className="primary-button" disabled={isApplying || !preview}>
            {isApplying ? 'Applying…' : applyLabel}
          </button>
        </div>

        {preview ? (
          <div className="rename-preview">
            <strong>
              {preview.edits} edit{preview.edits === 1 ? '' : 's'} across {preview.affected_files.length} file
              {preview.affected_files.length === 1 ? '' : 's'}
            </strong>
            <ul>
              {preview.affected_files.map((file) => (
                <li key={file}>{file}</li>
              ))}
            </ul>
            {preview.warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        ) : null}
      </form>
    </div>
  )
}
