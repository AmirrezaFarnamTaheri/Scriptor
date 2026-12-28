import { test, expect, type Page } from '@playwright/test'
import * as Y from 'yjs'
import { launchApp, openCommandPalette, runCommand } from './helpers'

test('live writing releases a failed start and keeps the invitation available for retry', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('e2e:live-writing', '1'))
  await launchApp(page)
  await page.evaluate(() => {
    const bridge = (window as unknown as { __TAURI_INTERNALS__: {
      invoke(cmd: string, args?: unknown): Promise<unknown>
    } }).__TAURI_INTERNALS__
    const invoke = bridge.invoke.bind(bridge)
    let attempts = 0
    bridge.invoke = async (cmd, args) => {
      if (cmd === 'collaboration_live_start') throw new Error('Room unavailable ' + ++attempts)
      return invoke(cmd, args)
    }
  })
  await openCommandPalette(page)
  await runCommand(page, 'Drive collaboration')
  await page.getByRole('button', { name: 'Write together live' }).click()
  const dialog = page.getByRole('dialog', { name: 'Write together' })
  await dialog.getByRole('button', { name: 'Create room details' }).click()
  await expect(dialog.getByLabel('Room ID')).toHaveValue(/.+/)
  await dialog.getByLabel('Room ID').fill('team')
  await dialog.getByLabel('Document ID').fill('paper')
  await dialog.getByLabel('Your writer ID').fill('writer')
  for (const attempt of [1, 2]) {
    await dialog.getByText('Prepare saved note').click()
    await expect(dialog.getByRole('alert')).toContainText('Room unavailable ' + attempt)
    await expect(dialog.getByLabel('Room ID')).toHaveValue('team', { timeout: 3000 })
  }
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)
})

// Two independent app instances. Native IPC and the transport are simulated here.
// The authenticated TLS path has its own three-client test in yjs-wss.test.mjs.
async function join(page: Page, peer: string, seed: string) {
  await page.addInitScript(() => sessionStorage.setItem('e2e:live-writing', '1'))
  await launchApp(page)
  await page.evaluate(({ peer, seed }) => {
    type Data = Record<string, unknown>
    const bridge = (window as unknown as { __TAURI_INTERNALS__: {
      invoke: (cmd: string, args: Data) => Promise<unknown>
      runCallback: (handler: number, data: Data) => void
    } }).__TAURI_INTERNALS__
    const invoke = bridge.invoke.bind(bridge)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (value: string) => sessionStorage.setItem('copied', value),
    } })
    const channel = new BroadcastChannel('writing-test')
    const sessionId = crypto.randomUUID()
    const scope = { sessionId, roomId: 'team', documentId: 'paper', epoch: 1 }
    let handler = 0
    const tickets = new Map<string, Data>()
    const receive = (data: Data) => {
      const ticket = crypto.randomUUID()
      tickets.set(ticket, { ...scope, ...data })
      bridge.runCallback(handler, { payload: { ...scope, kind: 'remote_available', ticket } })
    }
    let text = 'Shared draft'
    let hash = 'a'.repeat(64)
    bridge.invoke = async (cmd, args) => {
      if (cmd === 'plugin:event|listen' && args.event === 'scriptor:collaboration:relay') {
        handler = Number(args.handler)
        return handler
      }
      if (cmd === 'vault_read_note') {
        const original = await invoke(cmd, args) as { metadata: Data }
        return { ...original, markdown: text, metadata: { ...original.metadata, content_hash: hash } }
      }
      if (cmd === 'collaboration_live_start') return { sessionId, baselineHash: hash, pendingCount: 0, fileDiverged: false }
      if (cmd === 'collaboration_live_public_key') return '-----BEGIN PUBLIC KEY-----\nYQ==\n-----END PUBLIC KEY-----\n'
      if (cmd === 'collaboration_live_pending') return []
      if (cmd === 'collaboration_live_take_remote') {
        const data = tickets.get(String(args.ticket))
        tickets.delete(String(args.ticket))
        return data
      }
      if (cmd === 'collaboration_live_connect') {
        receive({ kind: 'remote_update', peerId: 'owner', messageId: 'seed', clientSeq: 1, payload: seed })
        receive({ kind: 'caught_up', role: 'editor' })
        channel.onmessage = event => receive(event.data)
        window.addEventListener('viewer', () => receive({ kind: 'membership', role: 'viewer' }))
        return { sessionId, role: 'editor' }
      }
      if (cmd === 'collaboration_live_selection') {
        channel.postMessage({ kind: 'awareness', peerId: peer, payload: args.payload })
        return
      }
      if (cmd === 'collaboration_live_append') {
        channel.postMessage({ kind: 'remote_update', peerId: peer, messageId: args.messageId, clientSeq: args.clientSeq, payload: args.payload })
        receive({ kind: 'ack', messageId: args.messageId, clientSeq: args.clientSeq })
        return { locallyDurable: true, duplicate: false }
      }
      if (cmd === 'collaboration_live_project') {
        if (args.expectedContentHash !== hash) throw new Error('Stale projection')
        text = String(args.markdown)
        hash = hash.startsWith('a') ? 'b'.repeat(64) : 'a'.repeat(64)
        sessionStorage.setItem('projected', text)
        return { dry_run: false, previous_content_hash: args.expectedContentHash,
          metadata: { vault_id: args.expectedVaultId, path: 'Research Plan.md', content_hash: hash } }
      }
      if (cmd === 'collaboration_live_stop') { channel.close(); return true }
      return invoke(cmd, args)
    }
  }, { peer, seed })
  await openCommandPalette(page)
  await runCommand(page, 'Drive collaboration')
  await page.getByRole('button', { name: 'Write together live' }).click()
  const room = page.getByRole('dialog', { name: 'Write together' })
  await room.getByLabel('Room ID').fill('team')
  await room.getByLabel('Document ID').fill('paper')
  await room.getByLabel('Your writer ID').fill(peer)
  await room.getByText('Prepare saved note').click()
  await room.getByText('Register this device').click()
  await room.getByRole('button', { name: 'Copy public key' }).click()
  expect(await page.evaluate(() => sessionStorage.getItem('copied'))).toBe(await room.getByLabel('Public registration key').inputValue())
  await room.getByLabel('Trusted relay address').fill('wss://example.invalid/v1/live')
  await room.getByText('Join live room').click()
  const editor = room.locator('.cm-content')
  await expect(editor).toBeVisible()
  return { editor, room }
}

test('two live writers converge, attribute changes, follow role changes and release both notes', async ({ page, context }, testInfo) => {
  const doc = new Y.Doc()
  doc.getText('markdown').insert(0, 'Shared draft')
  const seed = Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64')
  const other = await context.newPage()
  const a = await join(page, 'Alice', seed)
  const b = await join(other, 'Bob', seed)
  await a.editor.click()
  await a.editor.press('Control+Home')
  await b.editor.click()
  await b.editor.press('Control+End')
  await a.editor.evaluate(element => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'ع'.repeat(62000))
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await expect(a.room.getByRole('alert')).toContainText('Paste smaller sections')
  await expect(a.editor).not.toContainText('ع')
  const start = Date.now()
  await Promise.all([a.editor.pressSequentially('Hello '), b.editor.pressSequentially(' world')])
  for (const p of [page, other]) await expect.poll(() => p.evaluate(() => sessionStorage.getItem('projected')), { timeout: 8000 }).toBe('Hello Shared draft world')
  const end = Date.now()
  await expect(a.room.getByRole('alert')).toHaveCount(0)
  await b.editor.press('Shift+ArrowLeft')
  await expect(a.editor.locator('.live-peer-caret')).toHaveText('Bob')
  await expect(b.editor.locator('.live-peer-caret')).toHaveText('Alice')
  await expect(a.editor.locator('.live-peer-range')).toHaveText('d')
  console.log('Simulated IPC, two typing bursts to matching projections ms', end - start, 'selection observed ms', Date.now() - end)
  for (const [client, author] of [[a, 'Bob'], [b, 'Alice']] as const) {
    await client.room.getByText(/Recent activity/).click()
    const row = client.room.locator('li').filter({ hasText: author + ' typed' }).first()
    await expect(row).toBeVisible()
    const at = Date.parse(await row.locator('time').getAttribute('datetime') ?? '')
    expect(at).toBeGreaterThanOrEqual(start)
    expect(at).toBeLessThanOrEqual(end)
    await expect(client.room.locator('li').filter({ hasText: 'owner typed' })).toHaveCount(0)
  }
  await testInfo.attach('live-writing', { body: await a.room.screenshot(), contentType: 'image/png' })
  await other.evaluate(() => window.dispatchEvent(new Event('viewer')))
  await expect(b.room.getByRole('status')).toContainText('viewer')
  await b.editor.press('x')
  expect(await other.evaluate(() => sessionStorage.getItem('projected'))).toBe('Hello Shared draft world')
  for (const { room } of [a, b]) {
    if (room === a.room) await room.getByText('Save and leave').press('Escape')
    else await room.getByText('Save and leave').click()
    await expect(room).toHaveCount(0)
  }
})
