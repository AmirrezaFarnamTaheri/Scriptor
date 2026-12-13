import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { INSTALLER_PROFILES } from '../../src/context/plugin-defaults.ts'

const receipt = new URL('../../release-output/installer-profile.json', import.meta.url)
const readReceipt = () => (fs.existsSync(receipt) ? fs.readFileSync(receipt) : null)
const receiptBeforeImport = readReceipt()
const { PROFILES, GITHUB_RELEASE_BASE_URL } = await import(
  `./installer-profiles.mjs?side-effect-test=${Date.now()}`
)
const receiptAfterImport = readReceipt()

test('desktop and installer agree on every plugin preset', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(PROFILES).map(([key, profile]) => [key, profile.plugins])), INSTALLER_PROFILES)
})

test('PROFILES contains all 7 preset profiles', () => {
  assert.ok(PROFILES.focused)
  assert.ok(PROFILES.minimal)
  assert.ok(PROFILES.writer)
  assert.ok(PROFILES.scientific)
  assert.ok(PROFILES.researcher)
  assert.ok(PROFILES.developer)
  assert.ok(PROFILES.complete)

  assert.deepEqual(PROFILES.focused.plugins, [])
  assert.deepEqual(PROFILES.minimal.plugins, ['scriptor.export'])
  assert.deepEqual(PROFILES.writer.plugins, ['scriptor.export', 'scriptor.canvas'])
  assert.deepEqual(PROFILES.scientific.plugins, ['scriptor.export', 'scriptor.citations', 'scriptor.graph'])
  assert.deepEqual(PROFILES.researcher.plugins, ['scriptor.export', 'scriptor.graph'])
  assert.deepEqual(PROFILES.developer.plugins, ['scriptor.export', 'scriptor.graph', 'scriptor.canvas'])
  assert.equal(PROFILES.complete.plugins.length, 4)
})

test('lightweight profiles use local download source', () => {
  assert.equal(PROFILES.focused.downloadSource, 'local')
  assert.equal(PROFILES.minimal.downloadSource, 'local')
})

test('all profiles with native plugins use github-release source', () => {
  const ghProfiles = ['writer', 'scientific', 'researcher', 'developer', 'complete']
  for (const key of ghProfiles) {
    assert.equal(
      PROFILES[key].downloadSource,
      'github-release',
      `${key} should use github-release`,
    )
    assert.ok(
      PROFILES[key].githubReleaseUrl?.startsWith('https://github.com/'),
      `${key}.githubReleaseUrl should be a GitHub URL`,
    )
  }
})

test('GITHUB_RELEASE_BASE_URL is exported and non-empty', () => {
  assert.ok(typeof GITHUB_RELEASE_BASE_URL === 'string')
  assert.ok(GITHUB_RELEASE_BASE_URL.length > 0)
})

test('importing installer profiles is side-effect free', () => {
  if (receiptBeforeImport === null || receiptAfterImport === null) {
    assert.equal(receiptAfterImport, receiptBeforeImport)
    return
  }
  assert.deepEqual(receiptAfterImport, receiptBeforeImport)
})
