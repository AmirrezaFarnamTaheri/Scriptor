import { parseGoogleAccountEmail } from '../../src/lib/googleResourceContracts.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const source = ts.transpileModule(readFileSync(new URL('../../src/hooks/useGoogleIntegrationAccounts.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

function harness() {
  const slots = []
  const effects = []
  const calls = []
  const events = []
  let cursor = 0
  const react = {
    useState(initial) {
      const index = cursor++
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
      return [slots[index], (next) => { slots[index] = typeof next === 'function' ? next(slots[index]) : next }]
    },
    useRef(initial) { return slots[cursor++] ??= { current: initial } },
    useCallback: (fn) => fn,
    useEffect: (fn) => effects.push(fn),
  }
  const bridge = {
    collaborationGetAccount: async () => null,
    collaborationConnect: async () => { calls.push('drive:connect'); return 'drive@example.invalid' },
    collaborationDisconnect: async () => { calls.push('drive:disconnect') },
    googleGmailGetAuthedEmail: async () => { throw 'GOOGLE_AUTH_REQUIRED: disconnected' },
    googleGmailStartAuth: async () => { calls.push('gmail:connect'); return 'gmail@example.invalid' },
    googleGmailDisconnect: async () => { calls.push('gmail:disconnect') },
  }
  let persisted = 0
  const options = { vaultId: 'vault-a', clientId: 'client', persistClientId: async () => { persisted++ } }
  const module = { exports: {} }
  vm.runInNewContext(source, {
    module, exports: module.exports,
    window: { addEventListener() {}, removeEventListener() {}, dispatchEvent(event) { events.push(event) } },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail } },
    require: (id) => id === 'react' ? react : id.includes('/commands/') ? bridge
      : { parseGoogleAccountEmail, googleAuthErrorMessage: String, isGoogleAuthRequiredError: (error) => String(error).startsWith('GOOGLE_AUTH_REQUIRED:'),
        isGoogleAccountNotConnectedError: (error) => ['GOOGLE_AUTH_REQUIRED: disconnected', 'GOOGLE_AUTH_REQUIRED: Google account is not connected.', 'GOOGLE_AUTH_REQUIRED: Gmail is not connected'].includes(String(error)) },
  })
  const render = () => { cursor = 0; return module.exports.useGoogleIntegrationAccounts(options) }
  return { render, bridge, calls, events, options, persisted: () => persisted, unmount: () => effects.map((effect) => effect()).filter(Boolean).forEach((cleanup) => cleanup()) }
}

test('Drive and Gmail connect and disconnect use independent credential lanes', async () => {
  const h = harness()
  await h.render().connect('drive')
  await h.render().connect('gmail')
  assert.equal(h.render().drive.email, 'drive@example.invalid')
  assert.equal(h.render().gmail.email, 'gmail@example.invalid')
  await h.render().disconnect('drive')
  assert.equal(h.render().drive.email, null)
  assert.equal(h.render().gmail.email, 'gmail@example.invalid')
  assert.deepEqual(h.calls, ['drive:connect', 'gmail:connect', 'drive:disconnect'])
  assert.equal(h.persisted(), 2)
})

test('cancelled OAuth does not persist configuration or disconnect another account', async () => {
  const h = harness()
  h.bridge.collaborationConnect = async () => { throw 'Cancelled by user' }
  await h.render().connect('drive')
  assert.equal(h.persisted(), 0)
  assert.equal(h.render().drive.status, 'error')
  assert.equal(h.render().gmail.email, null)
  assert.deepEqual(h.calls, [])
})

test('a disabled Gmail capability cannot read, connect or disconnect Gmail', async () => {
  const h = harness()
  h.options.gmailEnabled = false
  h.bridge.googleGmailGetAuthedEmail = async () => { h.calls.push('gmail:read'); return 'unexpected' }
  await h.render().check('gmail')
  await h.render().connect('gmail')
  await h.render().disconnect('gmail')
  assert.deepEqual(h.calls, [])
  assert.equal(h.persisted(), 0)
  assert.equal(h.render().gmail.status, 'disconnected')
  await h.render().connect('drive')
  assert.equal(h.render().drive.email, 'drive@example.invalid')
})

test('persistence failure remains visible without deleting a connected credential', async () => {
  const h = harness()
  h.options.persistClientId = async () => { throw 'Config write failed' }
  await h.render().connect('gmail')
  assert.equal(h.render().gmail.email, 'gmail@example.invalid')
  assert.equal(h.render().gmail.error, 'Config write failed')
  assert.deepEqual(h.calls, ['gmail:connect'])
})

test('unmount invalidates late OAuth before configuration persistence', async () => {
  const h = harness()
  let resolve
  h.bridge.collaborationConnect = () => new Promise((done) => { resolve = done })
  const pending = h.render().connect('drive')
  h.unmount()
  resolve('late@example.invalid')
  await pending
  assert.equal(h.persisted(), 0)
  assert.equal(h.render().drive.email, null)
  assert.equal(h.events.at(-1).detail.service, 'drive')
})

test('credential changes notify other panels before a delayed config write completes', async () => {
  const h = harness()
  let resolve
  let started
  const configStarted = new Promise(done => { started = done })
  h.options.persistClientId = () => new Promise(done => { resolve = done; started() })
  const pending = h.render().connect('gmail')
  await configStarted
  assert.equal(h.events.length, 1)
  assert.equal(h.events[0].detail.service, 'gmail')
  resolve(); await pending
})

test('successful disconnect after settings unmount still invalidates other panels', async () => {
  const h = harness()
  let resolve
  h.bridge.collaborationDisconnect = () => new Promise(done => { resolve = done })
  const pending = h.render().disconnect('drive')
  h.unmount(); resolve(); await pending
  assert.equal(h.events.length, 1)
  assert.equal(h.events[0].detail.service, 'drive')
})

test('MAT-015: expired Gmail authorization exposes a reconnect-required state and its recovery reason', async () => {
  const h = harness()
  h.bridge.googleGmailGetAuthedEmail = async () => { throw 'GOOGLE_AUTH_REQUIRED: Google authorization expired. Reconnect the account.' }
  await h.render().check('gmail')
  assert.equal(h.render().gmail.status, 'reconnect-required')
  assert.equal(h.render().gmail.email, null)
  assert.match(h.render().gmail.error ?? '', /expired/)
  assert.equal(h.render().drive.status, 'disconnected')
})

test('MAT-015: expired authorization during reconnect cannot keep stale credential ownership', async () => {
  const h = harness()
  await h.render().connect('gmail')
  assert.equal(h.render().gmail.email, 'gmail@example.invalid')
  h.bridge.googleGmailStartAuth = async () => { throw 'GOOGLE_AUTH_REQUIRED: session expired; reconnect' }
  await h.render().connect('gmail')
  assert.equal(h.render().gmail.status, 'reconnect-required')
  assert.equal(h.render().gmail.email, null)
  assert.match(h.render().gmail.error ?? '', /session expired/)
  assert.equal(h.persisted(), 1)
})

test('MAT-015: Google connection UI names reconnect-required state without reporting a successful sync', () => {
  const ui = readFileSync(new URL('../../src/components/GoogleIntegrationSettingsSection.tsx', import.meta.url), 'utf8')
  assert.match(ui, /account\.status === 'reconnect-required'/)
  assert.match(ui, /integrations\.google\.reconnect/)
})

test('MAT-015: first-time Gmail account stays disconnected when native credentials are absent', async () => {
  const h = harness()
  await h.render().check('gmail')
  assert.equal(h.render().gmail.status, 'disconnected')
  assert.equal(h.render().gmail.email, null)
  assert.equal(h.render().gmail.error, null)
})

test('MAT-015: malformed provider account identity is not advertised as a verified connection', async () => {
  for (const invalid of ['   ', 'not-an-email', 'account@example.invalid\\nInjected', { email: 'account@example.invalid' }]) {
    const h = harness()
    h.bridge.collaborationGetAccount = async () => invalid
    await h.render().check('drive')
    assert.equal(h.render().drive.status, 'error', String(invalid))
    assert.equal(h.render().drive.email, null, String(invalid))
    assert.match(h.render().drive.error ?? '', /account identity/i)
  }
})

test('MAT-015/017: malformed Google OAuth reply cannot persist a stale client or claim connection', async () => {
  for (const invalid of ['   ', 'no-at-sign', { email: 'gmail@example.invalid' }]) {
    const h = harness()
    h.bridge.googleGmailStartAuth = async () => invalid
    await h.render().connect('gmail')
    assert.equal(h.persisted(), 0, 'unverified OAuth reply cannot save a client ID')
    assert.equal(h.render().gmail.status, 'error')
    assert.equal(h.render().gmail.email, null)
    assert.match(h.render().gmail.error ?? '', /account identity/i)
    assert.equal(h.events.length, 1, 'native credential changes still invalidate other consumers')
  }
})

test('MAT-015: validated Google account identity is normalized without pretending transfer succeeded', async () => {
  const h = harness()
  h.bridge.collaborationGetAccount = async () => '  person@example.invalid  '
  await h.render().check('drive')
  assert.equal(h.render().drive.status, 'connected')
  assert.equal(h.render().drive.email, 'person@example.invalid')
  assert.equal(h.persisted(), 0, 'read-only credential check never saves configuration')
})
