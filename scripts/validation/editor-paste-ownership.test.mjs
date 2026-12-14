import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

function load(file, dependencies) {
  const { outputText } = ts.transpileModule(readFileSync(new URL('../../' + file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  vm.runInNewContext(outputText, { exports, require: id => dependencies[id] })
  return exports
}

function pasteHarness() {
  const { pasteHandlerExtension } = load('packages/editor/src/paste-handler.ts', {
    '@codemirror/view': { EditorView: { domEventHandlers: handlers => handlers } },
  })
  const changes = []
  const view = { state: { doc: {}, selection: { main: { from: 2, to: 4 } } }, dispatch: tr => changes.push(tr.changes) }
  const file = { name: 'image.png', type: 'image/png' }
  const event = { preventDefault() {}, clipboardData: { items: [{ ...file, kind: 'file', getAsFile: () => file }], getData: () => '' } }
  return { pasteHandlerExtension, changes, view, event }
}

test('clipboard saves belong to their editor and original selection', async () => {
  const { pasteHandlerExtension, changes, view, event } = pasteHarness()
  const save = async () => 'assets/first.png'
  const first = pasteHandlerExtension(() => save)
  pasteHandlerExtension(() => async () => 'assets/second.png')
  assert.equal(first.paste(event, view), true)
  view.state.selection.main = { from: 9, to: 9 }
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(changes.length, 1)
  assert.deepEqual({ ...changes[0] }, { from: 2, to: 4, insert: '![image.png](assets/first.png)' })
})

test('an editor without image storage leaves the clipboard fallback available', () => {
  const { pasteHandlerExtension, view, event } = pasteHarness()
  assert.equal(pasteHandlerExtension().paste(event, view), false)
})

test('a late image save cannot replace a changed document or write into a read-only editor', async () => {
  for (const change of [{ doc: {} }, { readOnly: true }]) {
    const { pasteHandlerExtension, changes, view, event } = pasteHarness()
    const save = async () => 'assets/a.png'
    assert.equal(pasteHandlerExtension(() => save).paste(event, view), true)
    Object.assign(view.state, change)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(changes.length, 0)
  }
})

test('file imports request create-only writes in their original vault', async () => {
  const writes = []
  const { importVaultFiles } = load('src/lib/importVaultFiles.ts', {
    '../bridge/platform': { isNativeBridgeAvailable: () => true },
    '../bridge/commands': { vaultSaveAsset: async (...args) => writes.push(args) },
  })
  await importVaultFiles([{ name: 'existing.md', arrayBuffer: async () => new ArrayBuffer(1) }], {}, 'vault-A')
  assert.deepEqual(writes[0].slice(2), [true, 'vault-A'])
})
