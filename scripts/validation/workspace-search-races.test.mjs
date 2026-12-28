import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const source = ts.transpileModule(readFileSync(new URL('../../src/hooks/useSearchStore.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

function harness(semanticEnabled = true) {
  const slots = []
  let cursor = 0
  let timer
  const pending = []
  const pendingRejects = []
  const owners = []
  let semanticCalls = 0
  class SemanticUnavailableError extends Error {}
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], (value) => { slots[i] = value }] },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial } },
    useCallback: (fn) => fn,
    useEffect() {},
  }
  const module = { exports: {} }
  vm.runInNewContext(source, {
    exports: module.exports, module, performance,
    window: { setTimeout: (fn) => { timer = fn; return 1 }, clearTimeout: () => { timer = null } },
    require: (id) => id === 'react' ? react : id.endsWith('/commands')
      ? { indexerSearch: (_query, _limit, owner) => new Promise((resolve, reject) => { owners.push(owner); pending.push(resolve); pendingRejects.push(reject) }) }
      : id.endsWith('semantic.ts') ? { SemanticUnavailableError, semanticSearch: async (_query, _limit, owner) => { owners.push(owner); semanticCalls++; throw new SemanticUnavailableError() } }
        : { fuseKeywordAndSemantic: (hits) => hits },
  })
  return {
    render: () => { cursor = 0; return module.exports.useSearchStore({ vaultId: "vault-A", semanticEnabled }) },
    owners, pending,
    rejectSearch: (error) => pendingRejects.shift()?.(error),
    fireTimer: () => timer?.(),
    semanticCalls: () => semanticCalls,
  }
}

test('editing a query invalidates the previous request before debounce fires', async () => {
  const h = harness()
  const old = h.render().runSearch('old')
  h.render().setVaultSearchQuery('new')
  h.pending.shift()([{ path: 'old.md' }])
  await old
  assert.equal(h.render().searchResults.length, 0)
})

test('ordinary keyword search never invokes an unconfigured embedding provider', async () => {
  const h = harness(false)
  const search = h.render().runSearch('example')
  h.pending.shift()([{ path: 'example.md' }])
  await search
  assert.equal(h.semanticCalls(), 0)
  assert.equal(h.render().searchResults[0].path, 'example.md')
})

test('clearing search rearms the semantic capability for the next vault query', async () => {
  const h = harness()
  const first = h.render().runSearch('first')
  h.pending.shift()([])
  await first
  h.render().clearSearch()
  const second = h.render().runSearch('second')
  h.pending.shift()([])
  await second
  assert.equal(h.semanticCalls(), 2)
})

test('a failed keyword request is explicitly reported and a new query clears its error', async () => {
  const h = harness()
  const failed = h.render().runSearch('unavailable')
  h.rejectSearch(new Error('Indexer unavailable'))
  await failed
  assert.match(h.render().searchError ?? '', /Indexer unavailable/)
  h.render().setVaultSearchQuery('try again')
  assert.equal(h.render().searchError, null)
})

test('keyword and semantic searches retain the same originating vault', async () => {
  const h = harness()
  const run = h.render().runSearch('same title')
  h.pending.shift()([])
  await run
  assert.deepEqual(h.owners, ['vault-A', 'vault-A'])
})
