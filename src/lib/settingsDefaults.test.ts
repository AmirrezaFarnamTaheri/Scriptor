import assert from 'node:assert/strict'
import test from 'node:test'
import { BASE_VAULT_CONFIG, mergeLoadedVaultConfig } from './settingsDefaults.ts'

test('legacy vaults get consistent nested defaults without enabling optional integrations', () => {
  const config = mergeLoadedVaultConfig({ ...BASE_VAULT_CONFIG, mcp: { mode: 'off' }, inbox: undefined })
  assert.deepEqual(config.mcp, { mode: 'off', disabled: false })
  assert.equal(config.inbox?.period, 'all')
  assert.equal(config.calendar_sync, undefined)
})

test('an explicit null history path and zero writing goal survive a settings round trip', () => {
  const writing_targets = { daily_words: 0, history_path: null }
  assert.deepEqual(mergeLoadedVaultConfig({ ...BASE_VAULT_CONFIG, writing_targets }).writing_targets, writing_targets)
})
