import assert from 'node:assert/strict'
import test from 'node:test'
import { requestAiDraft } from './aiDraft.ts'

function fixture() {
  const calls: string[] = []
  const input = {
    mode: 'draft', path: 'Notes/review.md', markdown: 'title\nselected\nprivate',
    endpoint: 'https://example.test/v1/chat/completions', model: 'test-model',
    current: () => true,
    prompt: async ({ label }: { label: string }) => {
      assert.match(label, /entire note.*unsaved/i)
      for (const detail of ['Notes/review.md', 'test-model', 'https://example.test']) assert.ok(label.includes(detail))
      calls.push('prompt')
      return 'Revise'
    },
    send: async (prompt: string, text: string) => { calls.push(prompt, text); return 'Proposed' },
    propose: async (text: string) => { calls.push(text); return { ok: true } },
  }
  return { calls, input }
}

test('draft permission is checked before any outbound request', async () => {
  for (const mode of ['off', 'read-only']) {
    const { input, calls } = fixture()
    await assert.rejects(requestAiDraft({ ...input, mode }), /draft/i)
    assert.deepEqual(calls, [])
  }
})

test('AI prompt names the whole payload and cancelling never sends', async () => {
  const { input, calls } = fixture()
  assert.equal(await requestAiDraft({ ...input, prompt: async () => null }), false)
  assert.deepEqual(calls, [])
  assert.equal(await requestAiDraft(input), true)
  assert.deepEqual(calls, ['prompt', 'Revise', input.markdown, 'Proposed'])
})

test('a stale note blocks dispatch and stale results never become proposals', async () => {
  const { input, calls } = fixture()
  await assert.rejects(requestAiDraft({ ...input, current: () => false }), /changed/)
  assert.ok(!calls.includes('Revise'))
  let current = true
  await assert.rejects(requestAiDraft({ ...input, current: () => current, send: async () => {
    current = false
    return 'Late'
  } }), /changed/)
  assert.ok(!calls.includes('Late'))
  await assert.rejects(requestAiDraft({ ...input, propose: async () => ({ ok: false }) }), /proposal/)
})

test('a null response never creates a proposal', async () => {
  const { input, calls } = fixture()
  await assert.rejects(requestAiDraft({ ...input, send: async () => null as unknown as string }), /empty draft/)
  assert.deepEqual(calls, ['prompt'])
})
