import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hasPublicPosixBits } from '../src/permissions.mjs'

test('relay checks real POSIX access bits without treating Windows mode as an ACL', () => {
  for (const mode of [0o100600, 0o40700]) assert.equal(hasPublicPosixBits(mode, 'linux'), false)
  for (const mode of [0o100640, 0o40701, 0o40755]) {
    assert.equal(hasPublicPosixBits(mode, 'linux'), true)
    assert.equal(hasPublicPosixBits(mode, 'darwin'), true)
    assert.equal(hasPublicPosixBits(mode, 'win32'), false)
  }
})
