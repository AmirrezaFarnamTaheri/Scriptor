import assert from 'node:assert/strict'
import test from 'node:test'
import { pollingDelay, MAX_POLL_REQUESTS } from './collaborationPolling.ts'
test('poll retries back off within bounds and stop after the explicit session budget', () => {
  assert.equal(pollingDelay(0), 10_000)
  assert.equal(pollingDelay(1), 20_000)
  assert.equal(pollingDelay(100), 300_000)
  assert.equal(MAX_POLL_REQUESTS, 900)
})

test('custom intervals preserve the native one-second minimum and bounded backoff', () => {
  for (const invalid of [-1, 0, 3, NaN, 999]) assert.equal(pollingDelay(0, invalid), 10_000)
  for (const fast of [1, 2, 5]) {
    assert.equal(pollingDelay(0, fast), fast * 1000)
    assert.equal(pollingDelay(1, fast), 20_000)
  }
  assert.equal(pollingDelay(0, 30), 30_000)
  assert.equal(pollingDelay(1, 60), 120_000)
  assert.equal(pollingDelay(3, 120), 300_000)
})
