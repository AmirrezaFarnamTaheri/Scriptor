import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { coordinateNoteMutation } from '../../src/lib/workspace/coordinateNoteMutation.ts'

const taskPanel = readFileSync(new URL('../../src/components/TaskPanel.tsx', import.meta.url), 'utf8')
const kanbanPanel = readFileSync(new URL('../../src/components/KanbanPanel.tsx', import.meta.url), 'utf8')
const workspaceEditor = readFileSync(new URL('../../src/hooks/useWorkspaceEditor.ts', import.meta.url), 'utf8')
const vaultWorkspace = readFileSync(new URL('../../src/hooks/useVaultWorkspace.ts', import.meta.url), 'utf8')
const taskStatusGlyph = readFileSync(new URL('../../src/components/taskStatusGlyph.tsx', import.meta.url), 'utf8')
const annotationPopover = readFileSync(new URL('../../src/components/reader/AnnotationPopover.tsx', import.meta.url), 'utf8')
const readerStyles = readFileSync(new URL('../../src/styles/components/reader-panel.css', import.meta.url), 'utf8')
const pdfViewer = readFileSync(new URL('../../public/reader/pdf-viewer.js', import.meta.url), 'utf8')
const dockStyles = readFileSync(new URL('../../src/styles/app/dock-settings.css', import.meta.url), 'utf8')
const corePackage = JSON.parse(
  readFileSync(new URL('../../packages/core/package.json', import.meta.url), 'utf8'),
)

test('task and kanban panels use declared task exports and unified modal shell', () => {
  assert.match(taskPanel, /from '@scriptor\/core\/task'/)
  assert.doesNotMatch(taskPanel, /packages\/core\/src\/task/)
  assert.doesNotMatch(kanbanPanel, /packages\/core\/src\/task/)
  assert.match(taskStatusGlyph, /from '@scriptor\/core\/task'/)
  assert.match(taskPanel, /<UnifiedPanelShell/)
  assert.match(kanbanPanel, /<UnifiedPanelShell/)
  assert.match(taskPanel, /runSourceNoteMutation/)
  assert.match(kanbanPanel, /runSourceNoteMutation/)
  assert.equal(corePackage.exports['./task'], './src/task/index.ts')
})

test('task event handlers consume rejected mutations after surfacing their error state', () => {
  assert.match(taskPanel, /void store\.patchStatus\(taskId, status\)\.catch\(\(\) => undefined\)/)
  assert.match(taskPanel, /void store\.patchDue\(taskId, dueAt\)\.catch\(\(\) => undefined\)/)
})

test('kanban loads ignore stale responses and stale note mutation refreshes', () => {
  assert.match(kanbanPanel, /const requestIdRef = useRef\(0\)/)
  assert.match(kanbanPanel, /const activeNotePathRef = useRef\(notePath\)/)
  assert.match(
    kanbanPanel,
    /if \(requestId !== requestIdRef\.current \|\| activeNotePathRef\.current !== path\) return/,
  )
  assert.match(
    kanbanPanel,
    /if \(activeNotePathRef\.current === sourcePath\) \{\s*load\(sourcePath\)\s*\}/,
  )
  assert.match(
    kanbanPanel,
    /if \(activeNotePathRef\.current !== sourcePath\) return\s*dispatch\(\{\s*type: 'error'/,
  )
})

test('dirty source notes save successfully before task or kanban native mutations run', async () => {
  const events = []
  const result = await coordinateNoteMutation({
    sourcePath: 'projects/roadmap.md',
    activePath: 'projects/roadmap.md',
    isDirty: true,
    saveActiveNote: async () => {
      events.push('save')
      return true
    },
    runMutation: async () => {
      events.push('native-write')
    },
  })

  assert.equal(result, true)
  assert.deepEqual(events, ['save', 'native-write'])
})

test('a failed dirty-note save prevents the native mutation', async () => {
  const events = []
  const result = await coordinateNoteMutation({
    sourcePath: 'projects/roadmap.md',
    activePath: 'projects/roadmap.md',
    isDirty: true,
    saveActiveNote: async () => {
      events.push('save')
      return false
    },
    runMutation: async () => {
      events.push('native-write')
    },
  })

  assert.equal(result, false)
  assert.deepEqual(events, ['save'])
})

test('successful task and kanban mutations reconcile the active editor from disk', () => {
  assert.match(
    workspaceEditor,
    /if \(didMutate && sourcePath === activePathRef\.current\) \{[\s\S]{0,500}?await syncActiveNoteContent\(sourcePath, \{ navigationGeneration, draftRevision \}\)/,
  )
  assert.match(workspaceEditor, /activeNoteRef\.current = doc/)
  assert.match(workspaceEditor, /draftMarkdownRef\.current = doc\.markdown/)
  assert.match(workspaceEditor, /contentHash: doc\.metadata\.content_hash/)
  assert.match(workspaceEditor, /const navigationGenerationRef = useRef\(0\)/)
  assert.match(workspaceEditor, /const draftRevisionRef = useRef\(0\)/)
  assert.match(
    workspaceEditor,
    /const doc = await vaultReadNote\(path, activeNote\.metadata\.vault_id\)[\s\S]{0,300}?activePathRef\.current !== path[\s\S]{0,300}?draftRevision !== draftRevisionRef\.current/,
  )
  assert.match(workspaceEditor, /draftRevisionRef\.current \+= 1\s+setDraftMarkdown\(markdown\)/)
})

test('overlapping vault opens cannot publish stale state or errors', () => {
  assert.match(vaultWorkspace, /const vaultOpenRequestIdRef = useRef\(0\)/)
  assert.match(vaultWorkspace, /const requestId = \+\+vaultOpenRequestIdRef\.current/)
  assert.match(vaultWorkspace, /const isCurrent = \(\) => requestId === vaultOpenRequestIdRef\.current/)
  assert.match(vaultWorkspace, /const cancelled = \{ status: 'cancelled' as const, isCurrent \}/)
  assert.match(
    vaultWorkspace,
    /const opened = await vaultOpen\(rootPath\)\s+if \(!isCurrent\(\)\) return cancelled/,
  )
  assert.match(
    vaultWorkspace,
    /catch \(caught\) \{\s+if \(!isCurrent\(\)\) return cancelled/,
  )
  assert.match(
    vaultWorkspace,
    /indexerListNoteSummaries\(opened\.vault\.id\)[\s\S]{0,200}?if \(requestId !== vaultOpenRequestIdRef\.current\) return/,
  )
  assert.match(
    vaultWorkspace,
    /const persisted = await vaultReadActivityLog\(100\)\s+if \(!isCurrent\(\)\) return cancelled/,
  )
  assert.match(
    vaultWorkspace,
    /if \(savedSession\?\.open_tabs\?\.length\) \{\s+if \(!isCurrent\(\)\) return cancelled/,
  )
  assert.match(
    vaultWorkspace,
    /await restoreEditorSession\([\s\S]{0,350}?\(\) => requestId === vaultOpenRequestIdRef\.current/,
  )
  assert.match(
    vaultWorkspace,
    /await openNote\(firstNote\.path, \(\) => requestId === vaultOpenRequestIdRef\.current\)/,
  )
  assert.match(workspaceEditor, /async \(path: string, isCurrent: \(\) => boolean = \(\) => true\)/)
  assert.match(workspaceEditor, /if \(!isCurrent\(\) \|\| navigationGeneration !== navigationGenerationRef\.current\) return false/)
})

test('annotation popover keeps modal focus semantics inside the reader panel', () => {
  assert.match(annotationPopover, /useFocusTrap\(dialogRef,\s*\{\s*active:\s*true\s*\}\)/)
  assert.match(annotationPopover, /useEscapeToClose\(true,\s*onDismiss\)/)
  assert.match(annotationPopover, /aria-modal="true"/)
  assert.match(annotationPopover, /aria-labelledby=\{titleId\}/)
  assert.match(annotationPopover, /aria-describedby=\{descriptionId\}/)
})

test('PDF reader fits the current page to its viewport and reflows on resize', () => {
  assert.match(pdfViewer, /availableWidth/)
  assert.match(pdfViewer, /fitScale/)
  assert.match(pdfViewer, /zoomFactor/)
  assert.match(pdfViewer, /new ResizeObserver/)
})

test('reader and kanban styles cover reduced motion, 44px targets, and compact paging', () => {
  assert.match(readerStyles, /@media\s*\(prefers-reduced-motion: reduce\)/)
  assert.match(readerStyles, /width:\s*44px;/)
  assert.match(readerStyles, /height:\s*44px;/)
  assert.match(dockStyles, /\.kanban-board--paged/)
  assert.match(dockStyles, /\.kanban-board__pager/)
  assert.match(dockStyles, /\.kanban-card__move/)
})

test('the offline PDF engine and worker match the installed browser-compatible build', () => {
  for (const asset of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
    const shipped = readFileSync(new URL('../../public/reader/vendor/' + asset, import.meta.url))
    const installed = readFileSync(new URL(import.meta.resolve('pdfjs-dist/legacy/build/' + asset)))
    assert.ok(shipped.equals(installed), 'Refresh the offline reader asset ' + asset)
  }
})

test('every desktop index command requires an originating vault and validates it before use', () => {
  const source = readFileSync(new URL('../../apps/desktop/src-tauri/src/commands/indexer.rs', import.meta.url), 'utf8')
  const commands = [...source.matchAll(/pub fn (indexer_\w+)\(([\s\S]*?)\n\}/g)]
  assert.ok(commands.length > 20)
  for (const [, name, body] of commands) {
    assert.match(body, /expected_vault_id: String,/, name)
    const guard = body.search(/index_session\(&state, &expected_vault_id\)|validate_expected_vault\(/)
    const use = body.search(/open_cache_for_session\(|bridge_\w+\(&state|read_note\(/)
    assert.ok(guard >= 0 && (use === -1 || guard < use), name)
  }
})
