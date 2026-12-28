import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import { extractOutline } from '../../src/hooks/vault/helpers.ts'

test('outline preserves Windows heading locations and ignores code examples', () => {
  const markdown = '# One\r\n~~~md\r\n# example\r\n~~~\r\n## Two\r\n'
  assert.deepEqual(extractOutline(markdown), [
    { level: 1, line: 1, label: 'One' },
    { level: 2, line: 5, label: 'Two' },
  ])
})

function harness() {
  const source = ts.transpileModule(readFileSync(new URL('../../src/hooks/useWorkspaceRename.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const exports = {}
  const applied = []
  const pending = []
  const commands = {
    vaultRenameTagDryRun: () => new Promise(resolve => pending.push(resolve)),
    vaultRenameTagApply: (...args) => { applied.push(args); return { edits: 1 } },
    indexerRebuild() {},
  }
  const react = {
    useMemo: fn => fn(),
    useCallback: fn => fn,
    useRef: current => ({ current }),
    useState: initial => [initial, () => {}],
  }
  vm.runInNewContext(source, { exports, require: name => name === 'react' ? react : commands })
  const hook = exports.useWorkspaceRename({
    vaultId: 'v', activePath: null, flushAllPendingSaves: async () => true,
    setError() {}, logActivity() {}, refreshVault() {},
  })
  return { hook, applied, pending }
}

test('rewrites require the latest matching dry run and consume it once', async () => {
  const { hook, applied, pending } = harness()
  await assert.rejects(hook.applyTagRename('a', 'b'), /preview/i)
  const first = hook.previewTagRename('a', 'b')
  const last = hook.previewTagRename('a', 'c')
  pending[1]({ edits: 1 })
  await last
  pending[0]({ edits: 2 })
  await first
  await assert.rejects(hook.applyTagRename('a', 'b'), /preview/i)
  await hook.applyTagRename('a', 'c')
  await assert.rejects(hook.applyTagRename('a', 'c'), /preview/i)
  assert.deepEqual(applied, [['a', 'c']])
})

test('closing a dialog invalidates outstanding previews', async () => {
  const { hook, pending, applied } = harness()
  const request = hook.previewTagRename('a', 'b')
  hook.clearLinkRewritePreview()
  pending[0]({ edits: 1 })
  await request
  await assert.rejects(hook.applyTagRename('a', 'b'), /preview/i)
  assert.deepEqual(applied, [])
})
