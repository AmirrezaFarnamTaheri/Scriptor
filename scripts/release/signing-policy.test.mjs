import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { spawnSync } from 'node:child_process'

import { validateSigningEnvironment } from './signing-policy.mjs'
import {
  assertSigningEvidence,
  collectSigningEvidence,
  createSigningEvidence,
  DEFAULT_RELEASE_TARGETS,
  writeSigningEvidence,
} from './signing-evidence.mjs'

/**
 * `os.tmpdir()` can be a Windows device path (`\\?\C:\...`). Node's ESM
 * main-module resolver cannot handle that prefix: it strips the drive letter
 * and then fails with `EISDIR: illegal operation on a directory`. The fixture
 * scripts are spawned as child entry points, so the fixture root must live
 * under a plain path.
 */
function plainTempDir() {
  const base = os.tmpdir()
  const plain = base.startsWith('\\\\?\\') ? base.slice(4) : base
  fs.mkdirSync(plain, { recursive: true })
  return plain
}

test('preview and production releases have no signing-secret dependency', () => {
  for (const channel of ['preview', 'production']) {
    for (const target of DEFAULT_RELEASE_TARGETS) {
      const result = validateSigningEnvironment({ ...target, channel, env: {} })
      assert.deepEqual(result.requiredInputs, [])
      assert.equal(result.signingMode, 'unsigned')
    }
  }
})

test('runner architecture aliases normalize and mismatches fail before packaging', () => {
  const script = path.resolve(import.meta.dirname, 'verify-runner-architecture.mjs')
  const accepted = spawnSync(process.execPath, [script, '--expected', 'x86_64', '--actual', 'x64'], {
    encoding: 'utf8',
  })
  assert.equal(accepted.status, 0, accepted.stderr)
  assert.match(accepted.stdout, /Runner architecture OK: x86_64/)

  const rejected = spawnSync(process.execPath, [script, '--expected', 'aarch64', '--actual', 'x64'], {
    encoding: 'utf8',
  })
  assert.notEqual(rejected.status, 0)
  assert.match(rejected.stderr, /runner architecture mismatch/)
})

test('unsigned production evidence covers every platform and architecture', () => {
  const records = DEFAULT_RELEASE_TARGETS.map((target) => createSigningEvidence({
    ...target,
    channel: 'production',
    signed: false,
    verifier: 'SHA-256 and GitHub attestation',
  }))
  assert.equal(assertSigningEvidence(records, { channel: 'production' }).length, 4)
  assert.throws(
    () => assertSigningEvidence(records.slice(1), { channel: 'production' }),
    /missing signing evidence/,
  )
})

test('official production evidence rejects signed artifacts', () => {
  const records = DEFAULT_RELEASE_TARGETS.map((target) => createSigningEvidence({
    ...target,
    channel: 'production',
    signed: target.platform === 'macos',
    notarized: target.platform === 'macos',
    verifier: target.platform === 'macos' ? 'codesign and stapler' : 'SHA-256 and GitHub attestation',
  }))
  assert.throws(
    () => assertSigningEvidence(records, { channel: 'production' }),
    /official production artifact must be unsigned/,
  )
})

test('signing evidence collection rejects duplicate targets', () => {
  const root = fs.mkdtempSync(path.join(plainTempDir(), 'scriptor-signing-evidence-'))
  const target = { platform: 'windows', architecture: 'x86_64' }
  writeSigningEvidence(path.join(root, 'a'), {
    ...target,
    channel: 'preview',
    signed: false,
    verifier: 'preview',
  })
  writeSigningEvidence(path.join(root, 'b'), {
    ...target,
    channel: 'preview',
    signed: false,
    verifier: 'preview',
  })
  const records = collectSigningEvidence(root)
  assert.throws(
    () => assertSigningEvidence(records, { channel: 'preview', expectedTargets: [target] }),
    /duplicate signing evidence/,
  )
})

function stagingFixture(platform, architecture, files) {
  const fixtureRoot = fs.mkdtempSync(path.join(plainTempDir(), 'scriptor-stage-'))
  fs.writeFileSync(path.join(fixtureRoot, 'VERSION'), '1.0.0\n')
  const scripts = path.join(fixtureRoot, 'scripts/release')
  fs.mkdirSync(scripts, { recursive: true })
  for (const name of [
    'stage-release-assets.mjs',
    'signing-policy.mjs',
    'signing-evidence.mjs',
    'write-signing-evidence.mjs',
  ]) {
    fs.copyFileSync(path.resolve(import.meta.dirname, name), path.join(scripts, name))
  }
  const bundle = path.join(fixtureRoot, 'target/release/bundle')
  for (const [relative, contents = relative] of files) {
    const target = path.join(bundle, relative)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, contents)
  }
  const evidence = spawnSync(process.execPath, [
    path.join(scripts, 'write-signing-evidence.mjs'),
    '--output-dir', bundle,
    '--platform', platform,
    '--architecture', architecture,
    '--channel', 'production',
    '--signed', 'false',
    '--verifier', 'test',
  ], { cwd: fixtureRoot, encoding: 'utf8' })
  assert.equal(evidence.status, 0, evidence.stderr)
  return fixtureRoot
}

test('release staging excludes unpacked bundle internals and gives assets unique target names', () => {
  const fixtureRoot = stagingFixture('linux', 'x86_64', [
    ['deb/scriptor.deb'],
    ['appimage/scriptor.AppImage'],
    ['appimage/tools/linuxdeploy-x86_64.AppImage'],
    ['appimage/tools/linuxdeploy-plugin-appimage.AppImage'],
    ['appimage/scriptor.AppDir/usr/bin/scriptor', 'not a release asset'],
  ])
  const result = spawnSync(process.execPath, [
    path.join(fixtureRoot, 'scripts/release/stage-release-assets.mjs'),
    '--platform', 'linux',
    '--architecture', 'x86_64',
  ], { cwd: fixtureRoot, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  const staged = fs.readdirSync(path.join(fixtureRoot, 'release-output')).sort()
  assert.deepEqual(staged, [
    'scriptor-1.0.0-linux-x86_64.AppImage',
    'scriptor-1.0.0-linux-x86_64.deb',
    'signing-evidence-linux-x86_64.json',
  ])
})

test('release staging fails when a target kind is ambiguous', () => {
  const fixtureRoot = stagingFixture('windows', 'x86_64', [
    ['msi/a.msi'],
    ['msi/b.msi'],
    ['nsis/scriptor.exe'],
  ])
  const result = spawnSync(process.execPath, [
    path.join(fixtureRoot, 'scripts/release/stage-release-assets.mjs'),
    '--platform', 'windows',
    '--architecture', 'x86_64',
  ], { cwd: fixtureRoot, encoding: 'utf8' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /expected exactly one \.msi/)
})

test('release staging rejects tools without a product and preserves prior output', () => {
  const root = stagingFixture('linux', 'aarch64', [
    ['deb/scriptor.deb'],
    ['appimage/tools/linuxdeploy.AppImage'],
  ])
  const output = path.join(root, 'release-output')
  const stage = () => spawnSync(process.execPath, [
    path.join(root, 'scripts/release/stage-release-assets.mjs'),
    '--platform', 'linux', '--architecture', 'aarch64',
  ], { cwd: root, encoding: 'utf8' })
  try {
    assert.match(stage().stderr, /expected exactly one \.AppImage.*found 0/)
    assert.equal(fs.existsSync(output), false)
    fs.writeFileSync(path.join(root, 'target/release/bundle/appimage/scriptor.AppImage'), 'product')
    fs.mkdirSync(output)
    const previous = path.join(output, 'keep')
    fs.writeFileSync(previous, 'previous')
    assert.match(stage().stderr, /non-empty/)
    assert.equal(fs.readFileSync(previous, 'utf8'), 'previous')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
