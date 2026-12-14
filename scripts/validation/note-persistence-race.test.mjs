import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const source = ts.transpileModule(
  readFileSync(new URL('../../src/hooks/useWorkspaceEditor.ts', import.meta.url), 'utf8'),
  {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  },
).outputText

/** Builds an isolated editor-hook harness with controllable disk and timer state. */
function harness() {
  const slots = []
  let cursor = 0
  let effects = []
  const react = {
    useState(initial) {
      const i = cursor++
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial
      return [
        slots[i],
        (next) => {
          if (typeof next === 'function') {
            slots[i] = next(slots[i])
          } else {
            slots[i] = next
          }
        },
      ]
    },
    useRef(initial) {
      const i = cursor++
      return (slots[i] ??= { current: initial })
    },
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useEffect: (fn) => {
      effects.push(fn)
    },
  }

  let nextTimerId = 1
  const timers = new Map()
  const listeners = new Map()
  const windowMock = {
    addEventListener: (type, handler) => listeners.set(type, handler),
    removeEventListener: (type, handler) => { if (listeners.get(type) === handler) listeners.delete(type) },
    setTimeout: (fn, delay = 0) => {
      const id = nextTimerId++
      timers.set(id, { fn, delay })
      return id
    },
    clearTimeout: (id) => {
      timers.delete(id)
    },
  }

  const saveCalls = []
  const indexerCalls = []
  const loggedErrors = []
  let currentError = null

  const diskStorage = new Map()

  const document = (path, markdown = path, vaultId = 'vault-alpha') => ({
    markdown,
    metadata: {
      title: path,
      content_hash: `hash-${markdown}`,
      vault_id: vaultId,
      path,
    },
  })

  const commands = {
    vaultReadNote: async (path) => {
      await new Promise((resolve) => setImmediate(resolve))
      const doc = diskStorage.get(path) ?? document(path, path, 'vault-alpha')
      diskStorage.set(path, doc)
      return doc
    },
    vaultSaveNote: async (path, markdown, expectedHash, dryRun, vaultId) => {
      saveCalls.push({ path, markdown, expectedHash, dryRun, vaultId })
      const doc = {
        markdown,
        metadata: {
          title: path,
          content_hash: `hash-${markdown}`,
          vault_id: vaultId ?? 'vault-alpha',
          path,
        },
      }
      diskStorage.set(path, doc)
      return doc
    },
    indexerUpdateNote: async (path) => {
      indexerCalls.push(path)
    },
  }

  const module = { exports: {} }
  vm.runInNewContext(source, {
    exports: module.exports,
    module,
    require: (id) =>
      id === 'react'
        ? react
        : id.endsWith('/commands')
          ? commands
          : id.includes('vaultErrors')
            ? { isContentHashMismatchError: (msg) => typeof msg === 'string' && (msg.includes('conflict') || msg.includes('mismatch')) }
            : id.endsWith('/platform')
              ? { isNativeBridgeAvailable: () => false, isDesktopWindowRuntime: () => false }
              : id.endsWith('/helpers')
                ? { extractOutline: () => [], extractWikilinks: () => [] }
                : {},
    window: windowMock,
  })

  const refs = Object.fromEntries(
    ['activePath', 'activeNote', 'draftMarkdown', 'isSaving', 'checkExternalChanges'].map((key) => [
      `${key}Ref`,
      { current: null },
    ]),
  )

  const options = {
    openedVaultId: { current: null },
    editorRefs: refs,
    setError: (err) => {
      currentError = err
    },
    logActivity: (kind, message, detail) => {
      if (kind === 'error') loggedErrors.push({ message, detail })
    },
    loadBacklinks: async () => {},
    setBacklinks: () => {},
    refreshVaultCore: async () => {},
    searchQuery: '',
    runSearch: async () => {},
    vaultConfig: { export: {} },
    exportProfilesRef: { current: [] },
  }

  const render = () => {
    cursor = 0
    effects = [];
    const result = module.exports.useWorkspaceEditor(options)
    effects.forEach((fn) => fn())
    return result
  }

  const open = async (path, vaultId = 'vault-alpha') => {
    if (!diskStorage.has(path)) {
      diskStorage.set(path, document(path, path, vaultId))
    }
    const task = render().openNote(path)
    await task
    return render()
  }

  return {
    render,
    saveCalls,
    indexerCalls,
    loggedErrors,
    getError: () => currentError,
    refs,
    document,
    open,
    options,
    commands,
    diskStorage,
    timers,
  }
}

test('typing in Note A and immediately clicking Tab B within 100ms guarantees Note A is saved and indexed', async () => {
  const h = harness()
  await h.open('note-a.md')

  // User types in note A
  h.render().updateDraft('# Note A Content Edit')

  // Debounced save timer is scheduled, has not yet fired
  assert.equal(h.saveCalls.length, 0)
  assert.ok(h.timers.size > 0, 'Debounced timer was scheduled')

  // User immediately switches to note B before timer fires
  await h.open('note-b.md')

  // Note A must be saved to disk and indexed immediately upon switching
  const noteASave = h.saveCalls.find((c) => c.path === 'note-a.md')
  assert.ok(noteASave, 'Note A was saved on tab switch')
  assert.equal(noteASave.markdown, '# Note A Content Edit')
  assert.ok(h.indexerCalls.includes('note-a.md'), 'Note A was indexed')
  assert.equal(h.render().activePath, 'note-b.md')
})

test('switching Note A -> Note B -> Note A in rapid succession preserves newest edits without stale read overwrite', async () => {
  const h = harness()
  await h.open('note-a.md')

  // Type edit v1
  h.render().updateDraft('version 2 of note A')

  // Switch to note B (triggers flush of note A)
  await h.open('note-b.md')
  assert.equal(h.render().activePath, 'note-b.md')

  // Switch back to note A
  await h.open('note-a.md')
  assert.equal(h.render().activePath, 'note-a.md')
  assert.equal(h.render().draftMarkdown, 'version 2 of note A')
})

test('closing a dirty tab immediately flushes pending draft before tab removal', async () => {
  const h = harness()
  await h.open('note-a.md')
  await h.open('note-b.md')

  // Edit note B
  h.render().updateDraft('Unsaved draft in Note B')
  assert.equal(h.saveCalls.filter((c) => c.path === 'note-b.md').length, 0)

  // Close note B tab
  await h.render().closeTab('note-b.md')

  const noteBSave = h.saveCalls.find((c) => c.path === 'note-b.md')
  assert.ok(noteBSave, 'Closing dirty tab flushed pending draft')
  assert.equal(noteBSave.markdown, 'Unsaved draft in Note B')

  // Active path fell back to note A
  assert.equal(h.render().activePath, 'note-a.md')
  assert.ok(!h.render().openTabs.some((t) => t.path === 'note-b.md'))
})

test('closing a dirty tab reports error if background save fails', async () => {
  const h = harness()
  await h.open('note-a.md')
  await h.open('note-b.md')

  // Make vaultSaveNote fail for note B
  h.commands.vaultSaveNote = async (path, markdown) => {
    if (path === 'note-b.md') {
      throw new Error('EACCES: permission denied')
    }
    return h.document(path, markdown)
  }

  // Edit note B and close tab
  h.render().updateDraft('Critical text')
  await h.render().closeTab('note-b.md')

  assert.ok(
    h.loggedErrors.some((e) => e.message.includes('note-b.md') || e.detail?.includes('permission denied')) ||
      (h.getError() && (h.getError().includes('permission denied') || h.getError().includes('Failed to save changes'))),
    'Failure to save closing tab was logged',
  )
  // Assert tab and draft are retained when save fails
  assert.ok(h.render().openTabs.some((t) => t.path === 'note-b.md'), 'Tab is retained when save fails')
  assert.equal(h.render().draftMarkdown, 'Critical text', 'Draft is retained in memory when save fails')
})

test('isSaveRequestCurrent checks document identity rather than global navigation generation', async () => {
  const h = harness()
  await h.open('note-a.md', 'vault-alpha')

  // Edit note-a
  h.render().updateDraft('content 1')
  // Trigger save
  const saveTask = h.render().saveActiveNoteNow()

  // Start openNote for note-b without awaiting it
  const openBTask = h.render().openNote('note-b.md')

  const result = await saveTask
  assert.equal(result, true)
  assert.equal(h.diskStorage.get('note-a.md').markdown, 'content 1')

  await openBTask
  assert.equal(h.render().activePath, 'note-b.md')
})

test('live note ownership fences ordinary autosave and navigation without dropping clean work', async () => {
  const h = harness()
  await h.open('note-a.md')
  const lease = await h.render().claimLiveNoteSaveOwnership()
  assert.equal(lease.path, 'note-a.md')
  assert.equal(lease.vaultId, 'vault-alpha')
  assert.equal(lease.baselineHash, 'hash-note-a.md')
  assert.equal(h.render().liveNoteSaveLocked, true)
  assert.equal(await h.render().saveActiveNoteNow(), false)
  assert.equal(await h.render().openNote('note-b.md'), false)
  assert.equal(await h.render().closeTab('note-a.md'), false)
  assert.equal(await h.render().flushAllPendingSaves(), false)
  assert.equal(h.saveCalls.length, 0)
  assert.throws(() => h.render().updateDraft('unapproved editor mutation'), /collaboration/i)
  assert.equal(h.render().draftMarkdown, 'note-a.md')
  await lease.abortBeforeNativeStart()
  assert.equal(h.render().liveNoteSaveLocked, false)
  h.render().updateDraft('after release')
  await h.render().saveActiveNoteNow()
  assert.equal(h.saveCalls.at(-1).markdown, 'after release')
})

test('an unsaved draft cannot silently transfer persistence ownership to a live session', async () => {
  const h = harness()
  await h.open('note-a.md')
  h.render().updateDraft('still waiting for autosave')
  await assert.rejects(h.render().claimLiveNoteSaveOwnership(), /save|draft|pending/i)
  assert.equal(h.render().liveNoteSaveLocked, false)
  assert.equal(h.render().draftMarkdown, 'still waiting for autosave')
  await h.render().saveActiveNoteNow()
  assert.equal(h.diskStorage.get('note-a.md').markdown, 'still waiting for autosave')
})

test('release requires native stop and byte-identical projected text, retaining remote draft on failure', async () => {
  const h = harness()
  await h.open('note-a.md')
  const lease = await h.render().claimLiveNoteSaveOwnership()
  lease.markNativeStarted()
  lease.receiveCanonicalText('accepted remote author edit')
  assert.equal(h.render().draftMarkdown, 'accepted remote author edit')
  assert.equal(h.saveCalls.length, 0)
  await assert.rejects(lease.releaseAfterNativeStop(async () => {}), /projection|match|disk/i)
  assert.equal(h.render().liveNoteSaveLocked, true)
  assert.equal(h.render().draftMarkdown, 'accepted remote author edit')
  assert.equal(await h.render().flushAllPendingSaves(), false)
  h.diskStorage.set('note-a.md', h.document('note-a.md', 'accepted remote author edit'))
  await lease.releaseAfterNativeStop(async () => {})
  assert.equal(h.render().liveNoteSaveLocked, false)
  assert.equal(h.render().draftMarkdown, 'accepted remote author edit')
  assert.equal(h.render().activeNote.markdown, 'accepted remote author edit')
  assert.equal(h.saveCalls.length, 0)
})

test('live save handoff rejects a file revision replaced during asynchronous disk validation', async () => {
  const h = harness()
  await h.open('note-a.md')
  const claim = h.render().claimLiveNoteSaveOwnership()
  assert.equal(h.render().liveNoteSaveLocked, true)
  h.diskStorage.set('note-a.md', h.document('note-a.md', 'new external content'))
  await assert.rejects(claim, /changed|revision|baseline|projection/i)
  assert.equal(h.render().liveNoteSaveLocked, false)
  assert.equal(h.render().draftMarkdown, 'note-a.md')
})
