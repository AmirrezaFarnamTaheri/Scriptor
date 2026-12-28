import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const source = ts.transpileModule(readFileSync(new URL('../../src/hooks/useWorkspaceRename.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

function harness({ saves = true, guarded = true, activePath = 'Linked.md' } = {}) {
  const events = []
  const remaps = []
  const commands = Object.fromEntries(['vaultRenameApply', 'vaultRenameTagApply', 'vaultRenameSectionApply', 'vaultRenameBlockApply', 'indexerRebuild'].map(name => [name, async () => { events.push(name); return { edits: 1 } }]))
  for (const kind of ['Tag', 'Section', 'Block']) commands[`vaultRename${kind}DryRun`] = async () => ({ edits: 1 })
  const module = { exports: {} }
  vm.runInNewContext(source, {
    module, exports: module.exports,
    require: id => id === 'react' ? { useMemo: fn => fn(), useRef: current => ({ current }), useState: value => [value, () => {}], useCallback: fn => fn } : commands,
  })
  commands.vaultRenameApply = async (from_path, to_path) => {
    events.push('vaultRenameApply')
    return { from_path, to_path }
  }
  const hook = module.exports.useWorkspaceRename({
    remapRenamedNote: (...args) => remaps.push(args),
    vaultId: 'v', activePath, setError: message => { if (message) events.push('error') }, logActivity() {},
    flushAllPendingSaves: async () => { events.push('flush'); return saves },
    runNoteMutation: async (path, mutation) => { events.push(`guard:${path}`); if (!guarded) return false; await mutation(); events.push('refresh-active'); return true },
    refreshVault: async () => { events.push('refresh-vault') },
    openNote: async path => { events.push(`open:${path}`) }, loadGraph: async () => {},
  })
  return { hook, events, remaps }
}

const operations = [
  ['note', hook => hook.applyRename('Renamed.md', true, 'Other.md'), 'vaultRenameApply'],
  ['tag', async hook => { await hook.previewTagRename('old', 'new'); await hook.applyTagRename('old', 'new') }, 'vaultRenameTagApply'],
  ['section', async hook => { await hook.previewSectionRename('Other.md', 'Old', 'New', true); await hook.applySectionRename('Other.md', 'Old', 'New', true) }, 'vaultRenameSectionApply'],
  ['block', async hook => { await hook.previewBlockRename('Other.md', 'old', 'new', true); await hook.applyBlockRename('Other.md', 'old', 'new', true) }, 'vaultRenameBlockApply'],
]

for (const [name, apply, command] of operations) {
  test(`${name} rename aborts before disk mutation when a draft save fails`, async () => {
    const { hook, events } = harness({ saves: false })
    await assert.rejects(apply(hook), /Rename cancelled/)
    assert.deepEqual(events, ['flush', 'error'])
  })
  test(`${name} rename flushes and refreshes the active linked buffer`, async () => {
    const { hook, events } = harness()
    await apply(hook)
    assert.deepEqual(events.slice(0, 4), ['flush', 'guard:Linked.md', command, 'refresh-active'])
  })
}

test('a busy editor prevents a link rewrite and propagates failure', async () => {
  const { hook, events } = harness({ guarded: false })
  await hook.previewTagRename('old', 'new')
  await assert.rejects(hook.applyTagRename('old', 'new'), /Retry the rename/)
  assert.deepEqual(events, ['flush', 'guard:Linked.md', 'error'])
})

test('moving the active note opens its destination after persistence and mutation', async () => {
  const { hook, events, remaps } = harness({ activePath: 'Other.md' })
  await hook.applyRename('Renamed.md', true)
  assert.deepEqual(remaps, [['v', 'Other.md', 'Renamed.md']])
  assert.deepEqual(events, ['flush', 'vaultRenameApply', 'indexerRebuild', 'refresh-vault', 'open:Renamed.md'])
})

test('a completed note rename survives a failed index refresh', async () => {
  const events = []
  const errors = []
  const commands = {
    vaultRenameApply: async (from_path, to_path) => { events.push('rename'); return { from_path, to_path } },
    indexerRebuild: async () => { events.push('index'); throw new Error('index offline') },
  }
  const module = { exports: {} }
  vm.runInNewContext(source, {
    module, exports: module.exports,
    require: id => id === 'react' ? { useMemo: fn => fn(), useRef: current => ({ current }), useState: value => [value, () => {}], useCallback: fn => fn } : commands,
  })
  const hook = module.exports.useWorkspaceRename({
    vaultId: 'v', activePath: 'Other.md',
    remapRenamedNote: (owner, from, to) => events.push(`remap:${owner}:${from}:${to}`),
    setError: message => { if (message) errors.push(message) }, logActivity() {},
    flushAllPendingSaves: async () => true, runNoteMutation: async () => true,
    refreshVault: async () => { events.push('refresh') },
    openNote: async path => { events.push(`open:${path}`) },
    loadGraph: async () => { events.push('graph') },
  })
  await hook.applyRename('Renamed.md', true)
  assert.deepEqual(events, ['rename', 'remap:v:Other.md:Renamed.md', 'index', 'refresh', 'open:Renamed.md', 'graph'])
  assert.match(errors[0], /renamed.*index offline/i)
})

for (const [name, apply, command] of operations.slice(1)) {
  test(`${name} rename survives a failed index refresh`, async () => {
    const events = []
    const errors = []
    const kind = name[0].toUpperCase() + name.slice(1)
    const commands = {
      [command]: async () => { events.push('rename'); return { edits: 1 } },
      [`vaultRename${kind}DryRun`]: async () => ({ edits: 1 }),
      indexerRebuild: async () => { events.push('index'); throw new Error('index offline') },
    }
    const module = { exports: {} }
    vm.runInNewContext(source, {
      module, exports: module.exports,
      require: id => id === 'react' ? {
        useMemo: fn => fn(),
        useRef: current => ({ current }),
        useState: value => [value, () => {}],
        useCallback: fn => fn,
      } : commands,
    })
    const hook = module.exports.useWorkspaceRename({
      vaultId: 'v', activePath: 'Linked.md',
      setError: message => { if (message) errors.push(message) }, logActivity() {},
      flushAllPendingSaves: async () => true,
      runNoteMutation: async (_path, mutation) => { await mutation(); return true },
      refreshVault: async () => { events.push('refresh') },
      openNote: async () => {}, loadGraph: async () => {},
    })
    await apply(hook)
    assert.deepEqual(events, ['rename', 'index', 'refresh'])
    assert.match(errors[0], /renamed.*index offline/i)
  })
}
