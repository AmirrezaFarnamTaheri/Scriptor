import { useRef } from 'react'
import { X } from 'lucide-react'

import type { RenameNoteDryRunOutput } from '../types/vault'
import { useEscapeToClose } from '../hooks/useEscapeToClose'
import { useFocusTrap } from '../hooks/useFocusTrap'

interface RenameNoteDialogProps {
  currentPath: string
  preview: RenameNoteDryRunOutput | null
  isApplying: boolean
  onInvalidate: () => void
  onClose: () => void
  onPreview: (toPath: string, updateLinks: boolean) => void
  onApply: (toPath: string, updateLinks: boolean) => void
}

export function RenameNoteDialog({
  currentPath,
  preview,
  isApplying,
  onInvalidate,
  onClose,
  onPreview,
  onApply,
}: RenameNoteDialogProps) {
  const dialogRef = useRef<HTMLFormElement>(null)
  useEscapeToClose(true, onClose)
  useFocusTrap(dialogRef, { active: true })

  const folderPrefix = currentPath.includes('/')
    ? `${currentPath.slice(0, currentPath.lastIndexOf('/') + 1)}`
    : ''
  const defaultStem = currentPath.replace(/\.md$/i, '').split('/').pop() ?? 'note'

  const buildTargetPath = (nextName: string) => {
    const filename = /\.md$/i.test(nextName) ? nextName : `${nextName}.md`
    return `${folderPrefix}${filename}`
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <form
        ref={dialogRef}
        className="rename-dialog" data-help-topic="rename"
        role="dialog"
        aria-modal="true"
        aria-label="Rename note"
        onChange={onInvalidate}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          const nextName = String(data.get('name') ?? '').trim()
          const updateLinks = data.get('updateLinks') === 'on'
          if (!nextName) return
          onApply(buildTargetPath(nextName), updateLinks)
        }}
      >
        <header>
          <h2>Rename note</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </header>

        <p className="rename-current-path">
          <span>Current path</span>
          <code>{currentPath}</code>
        </p>

        <label>
          <span>New filename</span>
          <input name="name" defaultValue={defaultStem} required disabled={isApplying} />
        </label>

        <label className="checkbox-row">
          <input name="updateLinks" type="checkbox" defaultChecked disabled={isApplying} />
          <span>Update wikilinks across the vault</span>
        </label>

        <div className="rename-actions">
          <button
            type="button"
            className="toolbar-button"
            disabled={isApplying}
            onClick={(event) => {
              const form = (event.currentTarget.closest('form') as HTMLFormElement | null)
              if (!form) return
              const data = new FormData(form)
              const nextName = String(data.get('name') ?? '').trim()
              const updateLinks = data.get('updateLinks') === 'on'
              if (!nextName) return
              onPreview(buildTargetPath(nextName), updateLinks)
            }}
          >
            Dry run
          </button>
          <button type="submit" className="primary-button" disabled={isApplying}>
            {isApplying ? 'Applying...' : 'Apply rename'}
          </button>
        </div>

        {preview && (
          <div className="rename-preview">
            <strong>
              {preview.link_edits} link edits across {preview.affected_files.length} files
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
        )}
      </form>
    </div>
  )
}
