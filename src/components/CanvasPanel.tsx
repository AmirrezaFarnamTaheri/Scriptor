import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { CanvasBlock } from '@scriptor/core/contracts/canvas'
import type { CanvasToolContribution, TemplatePackContribution } from '@scriptor/core/contracts/plugin'
import { canvasListTemplates } from '../bridge/canvas'
import { isNativeBridgeAvailable } from '../bridge/platform'
import { sceneBounds } from '@scriptor/canvas'

import { useEscapeToClose } from '../hooks/useEscapeToClose'
import { useCanvasBoard } from '../hooks/useCanvasBoard'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { CanvasExportMenu } from './canvas/CanvasExportMenu'
import { CanvasStage } from './canvas/CanvasStage'
import { CanvasRelationEditor } from './canvas/CanvasRelationEditor'
import { EmptyState } from './EmptyState'
import { MutationConfirmation } from './chrome/MutationConfirmation'

interface CanvasPanelProps {
  vaultId: string | null
  vaultOpen: boolean
  crdtEnabled?: boolean
  activePath?: string | null
  templatePacks: TemplatePackContribution[]
  canvasTools: CanvasToolContribution[]
  onClose: () => void
  onOpenNote?: (path: string) => void
}

/** Renders the interactive canvas workspace and flushes pending edits before close. */
export function CanvasPanel({
  vaultId,
  vaultOpen,
  crdtEnabled = false,
  activePath = null,
  templatePacks,
  canvasTools,
  onClose,
  onOpenNote,
}: CanvasPanelProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const [catalog, setCatalog] = useState<{ vault: string; names: Map<string, string> } | null>(null)
  useEffect(() => {
    if (!vaultId || !vaultOpen || !isNativeBridgeAvailable() || !templatePacks.length) return
    let current = true
    void canvasListTemplates().then(entries => {
      if (current) setCatalog({ vault: vaultId, names: new Map(entries.map(entry => [entry.id, entry.name])) })
    }).catch(() => {
      // Plugin contributions still provide labels when the native catalog is unavailable.
      if (current) setCatalog(null)
    })
    return () => { current = false }
  }, [vaultId, vaultOpen, templatePacks.length])
  const {
    document,
    boards,
    activeBoardId,
    status,
    setStatus,
    switchBoard,
    createBoard,
    creatingBoard,
    applyTemplate,
    exportSnapshot,
    updateDocument,
    undo,
    redo,
    canUndo,
    canRedo,
    flushPendingSave,
  } = useCanvasBoard(vaultId, vaultOpen, crdtEnabled)
  // Selection belongs to a board, not to the panel's lifetime. A new board
  // cannot inherit selected block IDs (or enabled actions) from the old one.
  const [selection, setSelection] = useState<{ boardId: string; ids: string[] }>(() => ({
    boardId: document.id,
    ids: [],
  }))
  const selectedBlockIds = useMemo(
    () => selection.boardId === document.id
      ? selection.ids.filter((id) => document.blocks.some((block) => block.id === id))
      : [],
    [document.blocks, document.id, selection],
  )
  const setSelectedBlockIds = (ids: string[]) => setSelection({ boardId: document.id, ids })
  const [activeTool, setActiveTool] = useState(canvasTools[0]?.id ?? 'select')
  const [closeSaveError, setCloseSaveError] = useState<string | null>(null)

  const handleClose = async () => {
    setCloseSaveError(null)
    try {
      const saved = await flushPendingSave()
      if (!saved) {
        setCloseSaveError('Canvas changes could not be saved. Keep the canvas open or explicitly discard the unsaved changes.')
        return
      }
      onClose()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error('Failed to flush canvas save on close:', error)
      setCloseSaveError(`Canvas changes could not be saved: ${message}`)
    }
  }

  useEscapeToClose(true, () => void handleClose())
  useFocusTrap(dialogRef, { active: true })

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return
      const target = event.target
      if (target instanceof HTMLElement && (
        target.isContentEditable ||
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      )) return
      const key = event.key.toLowerCase()
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault()
        undo()
      } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
        event.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [redo, undo])

  const viewport = useMemo(() => sceneBounds(document), [document])
  const blocks = useMemo(
    () => [...document.blocks].sort((left, right) => left.zIndex - right.zIndex),
    [document.blocks],
  )
  const sceneJson = useMemo(() => JSON.stringify(document), [document])
  const defaultLayerId = document.layers[0]?.id ?? 'layer-default'

  const templates = catalog && catalog.vault === vaultId
    ? templatePacks.filter(pack => catalog.names.has(pack.id)).map(pack => ({ id: pack.id, label: catalog.names.get(pack.id) ?? pack.label }))
    : templatePacks

  const addBlock = (block: CanvasBlock) => {
    updateDocument((current) => ({
      ...current,
      blocks: [...current.blocks, block],
      updatedAt: new Date().toISOString(),
    }))
    setSelectedBlockIds([block.id])
    setStatus(
      block.kind === 'table'
        ? 'Placed spreadsheet table.'
        : block.shapeKind === 'freehand'
          ? 'Added ink stroke.'
          : `Added ${block.kind}.`,
    )
  }

  const addStarterCard = () => {
    const maxZ = blocks.reduce((value, block) => Math.max(value, block.zIndex), 0)
    addBlock({
      id: crypto.randomUUID(),
      kind: 'sticky-note',
      layerId: defaultLayerId,
      bounds: { x: -120, y: -70, width: 240, height: 140 },
      zIndex: maxZ + 1,
      contentRef: activePath ?? 'New research card',
    })
  }

  const updateBlock = (blockId: string, updater: (block: CanvasBlock) => CanvasBlock) => {
    updateDocument((current) => ({
      ...current,
      blocks: current.blocks.map((block) => (block.id === blockId ? updater(block) : block)),
      updatedAt: new Date().toISOString(),
    }))
  }

  const addRelationConnector = () => {
    const id = crypto.randomUUID()
    addBlock({ id, kind: 'connector', shapeKind: 'arrow', layerId: defaultLayerId,
      bounds: { x: -120, y: -20, width: 240, height: 40 },
      zIndex: blocks.reduce((max, block) => Math.max(max, block.zIndex), 0) + 1,
      contentRef: 'Note relation' })
    setSelectedBlockIds([id])
    setActiveTool('select')
  }

  const selectedBlock = useMemo(
    () => document.blocks.find((block) => block.id === selectedBlockIds[0]) ?? null,
    [document.blocks, selectedBlockIds],
  )

  const linkSelectedToActiveNote = () => {
    if (!activePath || selectedBlockIds.length === 0) return
    for (const blockId of selectedBlockIds) {
      updateBlock(blockId, (block) => ({
        ...block,
        sourceNoteId: activePath,
        contentRef: block.contentRef ?? activePath,
      }))
    }
    setStatus(`Linked ${selectedBlockIds.length} block(s) to ${activePath}`)
  }

  return (
    <div ref={dialogRef} className={`canvas-overlay${selectedBlock?.kind === 'connector' ? ' canvas-overlay-with-relation' : ''}`} role="dialog" aria-modal="true" aria-label="Canvas board" data-help-topic="canvas">
      <header className="canvas-header">
        <h2 id="canvas-board-title">{document.title}</h2>
        <div className="canvas-board-picker">
          {boards.length > 1 ? (
            <label>
              <span className="sr-only">Active board</span>
              <select
                value={activeBoardId ?? document.id}
                disabled={!vaultOpen}
                onChange={(event) => void switchBoard(event.target.value)}
              >
                {boards.map((board) => (
                  <option key={board.id} value={board.id}>
                    {board.title} ({board.blockCount})
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <button
            type="button"
            className="toolbar-button"
            disabled={!vaultOpen || creatingBoard}
            aria-busy={creatingBoard}
            onClick={() => void createBoard()}
          >
            {creatingBoard ? 'Creating board…' : 'New board'}
          </button>
        </div>
        <span aria-label={`${document.blocks.length} canvas ${document.blocks.length === 1 ? 'block' : 'blocks'}`}>
          {document.blocks.length} block{document.blocks.length === 1 ? '' : 's'}
        </span>
        <div className="canvas-template-row" role="toolbar" aria-label="Canvas tools">
          <button type="button" className="toolbar-button" disabled={!canUndo} onClick={undo}>
            Undo
          </button>
          <button type="button" className="toolbar-button" disabled={!canRedo} onClick={redo}>
            Redo
          </button>
          {canvasTools.map((tool) => (
            <button
              key={tool.id}
              type="button"
              className={activeTool === tool.id ? 'toolbar-button active' : 'toolbar-button'}
              aria-pressed={activeTool === tool.id}
              onClick={() => setActiveTool(tool.id)}
            >
              {tool.label}
            </button>
          ))}
          {templates.map((pack) => (
            <button key={pack.id} type="button" onClick={() => void applyTemplate(pack.id)}>
              {pack.label}
            </button>
          ))}
          <CanvasExportMenu
            disabled={!vaultOpen || blocks.length === 0}
            onExport={(format) => void exportSnapshot(format)}
          />
          <button type="button" className="toolbar-button" disabled={!vaultOpen} onClick={addRelationConnector}>Add note relation</button>
          {activePath ? (
            <button type="button" className="toolbar-button" disabled={selectedBlockIds.length === 0} onClick={linkSelectedToActiveNote}>
              Link to active note
            </button>
          ) : null}
          {selectedBlock?.sourceNoteId && onOpenNote ? (
            <button type="button" className="toolbar-button" onClick={() => onOpenNote(selectedBlock.sourceNoteId!)}>
              Open linked note
            </button>
          ) : null}
        </div>
        <button type="button" className="icon-button" onClick={() => void handleClose()} aria-label="Close canvas">
          <X aria-hidden="true" />
        </button>
      </header>

      {closeSaveError ? (
        <MutationConfirmation
          ariaLabel="Unsaved canvas changes"
          message={closeSaveError}
          confirmLabel="Discard and close"
          onCancel={() => setCloseSaveError(null)}
          onConfirm={() => {
            setCloseSaveError(null)
            onClose()
          }}
          className="canvas-close-confirmation"
        />
      ) : null}

      {selectedBlock?.kind === 'connector' ? (
        <CanvasRelationEditor
          key={`${document.id}:${selectedBlock.id}:${JSON.stringify(document.relations?.find((relation) => relation.connectorBlockId === selectedBlock.id))}`}
          connectorBlockId={selectedBlock.id}
          activePath={activePath}
          relation={document.relations?.find((relation) => relation.connectorBlockId === selectedBlock.id)}
          onSave={(relation) => {
            updateDocument((current) => ({ ...current, relations: [...(current.relations ?? []).filter((entry) => entry.connectorBlockId !== selectedBlock.id), relation], updatedAt: new Date().toISOString() }))
            setStatus('Saved explicit note relation. The graph refreshes after the board is saved.')
          }}
          onRemove={() => {
            updateDocument((current) => ({ ...current, relations: (current.relations ?? []).filter((entry) => entry.connectorBlockId !== selectedBlock.id), updatedAt: new Date().toISOString() }))
            setStatus('Removed note relation.')
          }}
        />
      ) : null}

      <div className="canvas-stage">
        {blocks.length === 0 ? (
          <EmptyState
            className="canvas-empty-state"
            icon={<Plus />}
            title="Start your research board"
            description={templates.length > 0
              ? 'Add a card now, or choose a template above.'
              : 'Add your first card to start arranging ideas.'}
            action={vaultOpen ? { label: 'Add first card', onClick: addStarterCard } : undefined}
          />
        ) : null}
        <CanvasStage
          sceneJson={sceneJson}
          blocks={blocks}
          relations={document.relations ?? []}
          sceneBounds={viewport}
          selectedBlockIds={selectedBlockIds}
          activeTool={activeTool}
          defaultLayerId={defaultLayerId}
          onSelectBlocks={(ids) => {
            setSelectedBlockIds(ids)
            if (ids.length === 0) setStatus('Selection cleared.')
          }}
          onAddBlock={addBlock}
          onUpdateBlock={updateBlock}
        />
      </div>

      <footer className="canvas-footer" role="status" aria-live="polite">
        <span>{status}</span>
        {selectedBlockIds.length > 0 ? (
          <>
            <span>
              Selected {selectedBlockIds.length} block{selectedBlockIds.length === 1 ? '' : 's'}
            </span>
          </>
        ) : null}
      </footer>
    </div>
  )
}
