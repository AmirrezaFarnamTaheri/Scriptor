import assert from 'node:assert/strict'
import test from 'node:test'
import { AutoRevisionInbox } from './autoRevisionInbox.ts'

test('historical IDs are not silently applied, but new peer revisions are candidates', () => {
  const inbox = new AutoRevisionInbox()
  assert.deepEqual(inbox.observe(['historical-a', 'historical-b']), [])
  assert.equal(inbox.canPublish, true)
  assert.deepEqual(inbox.observe(['new-peer', 'historical-a']), ['new-peer'])
  inbox.markHandled('new-peer')
  assert.deepEqual(inbox.observe(['new-peer', 'historical-a']), [])
})

test('failed reads remain unhandled and block local upload until addressed', () => {
  const inbox = new AutoRevisionInbox()
  inbox.observe([])
  assert.deepEqual(inbox.observe(['unread']), ['unread'])
  inbox.blockForReview()
  assert.equal(inbox.canPublish, false)
  assert.deepEqual(inbox.observe(['unread']), [])
  inbox.releaseReview()
  assert.deepEqual(inbox.observe(['unread']), ['unread'])
})

test('conflicts block outbound syncing even after their IDs are marked seen', () => {
  const inbox = new AutoRevisionInbox()
  inbox.observe(['existing'])
  inbox.markHandled('incoming')
  inbox.blockForReview()
  assert.deepEqual(inbox.observe(['existing', 'incoming']), [])
  assert.equal(inbox.canPublish, false)
  inbox.releaseReview()
  assert.equal(inbox.canPublish, true)
})

test('each incoming poll processes a bounded batch and leaves later revisions pending', () => {
  const inbox = new AutoRevisionInbox()
  inbox.observe([])
  const ids = Array.from({ length: 17 }, (_, i) => `rev-${i}`)
  assert.deepEqual(inbox.observe(ids, 5), ids.slice(0, 5))
  for (const id of ids.slice(0, 5)) inbox.markHandled(id)
  assert.deepEqual(inbox.observe(ids, 5), ids.slice(5, 10))
  assert.equal(inbox.canPublish, true)
  inbox.reset()
  assert.equal(inbox.canPublish, false)
  assert.deepEqual(inbox.observe(ids), [])
})

test('duplicated provider IDs cannot enqueue the same incoming revision twice', () => {
  const inbox = new AutoRevisionInbox()
  inbox.observe([])
  assert.deepEqual(inbox.observe(['peer-a','peer-a','peer-b','peer-b']), ['peer-a','peer-b'])
  inbox.markHandled('peer-a')
  assert.deepEqual(inbox.observe(['peer-a','peer-a','peer-b']), ['peer-b'])
})

test('paged history only considers revisions above the anchor, oldest first', () => {
  const inbox = new AutoRevisionInbox()
  assert.deepEqual(inbox.observeNewest(['anchor', 'old'], true), [])
  assert.deepEqual(inbox.observeNewest(['latest', 'first', 'anchor', 'older'], true), ['first', 'latest'])
  inbox.markHandled('first')
  assert.deepEqual(inbox.observeNewest(['latest', 'first', 'anchor'], true), ['latest'])
  inbox.markHandled('latest')
  assert.deepEqual(inbox.observeNewest(['latest', 'first', 'anchor'], true), [])
  assert.deepEqual(inbox.observeNewest(['next', 'latest'], true), ['next'])
  assert.equal(inbox.canPublish, true)
})

test('a missing page boundary blocks transfers until a new baseline is established', () => {
  const inbox = new AutoRevisionInbox()
  inbox.observeNewest(['anchor'], false)
  assert.deepEqual(inbox.observeNewest(['unseen'], true), [])
  assert.equal(inbox.missingHistory, true)
  assert.equal(inbox.canPublish, false)
  inbox.releaseReview()
  assert.equal(inbox.canPublish, false)
  inbox.reset()
  assert.deepEqual(inbox.observeNewest(['unseen'], true), [])
  assert.equal(inbox.canPublish, true)
})

test('rows exposed below the anchor after a page shrinks stay historical', () => {
  const inbox = new AutoRevisionInbox()
  inbox.observeNewest(['anchor'], true)
  assert.deepEqual(inbox.observeNewest(['anchor', 'old'], false), [])
  assert.deepEqual(inbox.observeNewest(['anchor', 'old'], false), [])
})

test('continuous arrivals advance the boundary without requiring a quiet poll', () => {
  const inbox = new AutoRevisionInbox()
  inbox.observeNewest(['initial'], true)
  let previous = 'initial'
  for (let i = 1; i <= 200; i++) {
    const next = String(i)
    assert.deepEqual(inbox.observeNewest([next, previous], true), [next])
    inbox.markHandled(next)
    previous = next
  }
  assert.equal(inbox.missingHistory, false)
})
