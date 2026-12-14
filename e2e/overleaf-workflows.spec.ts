import { test, expect, type Page } from '@playwright/test'
import { launchApp, openCommandPalette, runCommand } from './helpers'
import { attachVisualState } from './visual-state-evidence'
async function open(page: Page) {
  await launchApp(page)
  await page.evaluate(() => {
    const api = (window as Window & { __TAURI_INTERNALS__?: { invoke?: (command: string, args?: Record<string, unknown>, options?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__
    if (!api?.invoke) throw new Error('Native fixture unavailable')
    const original = api.invoke.bind(api); let content = '\\section{Local}\r\n'; let hash = 'a'.repeat(64)
    api.invoke = async (command, args = {}, options) => {
      if (command.startsWith('source_file_') || command.startsWith('overleaf_')) {
        const calls = JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]'); calls.push({ command, args }); sessionStorage.setItem('e2e:overleaf-calls', JSON.stringify(calls))
      }
      if (command.startsWith('source_file_')) {
        if (command === 'source_file_read' && sessionStorage.getItem('e2e:external-edit')) {
          content = 'External draft'
          hash = '9'.repeat(64)
        }
        if (command === 'source_file_save') {
          if (args.expectedContentHash !== hash) throw new Error('Source changed on disk')
          content = String(args.content); hash = 'b'.repeat(64)
        }
        return { vault_id: args.expectedVaultId, path: args.path, content, content_hash: hash, language: 'latex' }
      }
      if (command === 'overleaf_read') {
        if (args.knownHead === 'c'.repeat(40) && sessionStorage.getItem('e2e:unchanged-head')) return null
        if (sessionStorage.getItem('e2e:overleaf-delay') === '1') await new Promise(resolve => setTimeout(resolve, 5000))
        // Like the real remote, a read after a successful push returns what was pushed
        // until a co-author update is simulated.
        const pushed = sessionStorage.getItem('e2e:overleaf-pushed')
        if (pushed && !sessionStorage.getItem('e2e:overleaf-live-update')) return JSON.parse(pushed)
        const remoteSource = sessionStorage.getItem('e2e:overleaf-live-update') === '2'
          ? '\\section{Another co-author update}\r\n'
          : sessionStorage.getItem('e2e:overleaf-live-update') === '1'
          ? '\\section{Remote updated by co-author}\r\n'
          : sessionStorage.getItem('e2e:overleaf-remote-unchanged') === '1' ? '\\section{Local}\r\n'
          : sessionStorage.getItem('e2e:overleaf-matching') === '1' ? content
            : sessionStorage.getItem('e2e:overleaf-insert') === '1'
              ? content + '% newly inserted remote line\r\n'
              : sessionStorage.getItem('e2e:overleaf-lf') === '1'
                ? content.replaceAll('\r\n', '\n')
                : '\\section{Remote}\r\n'
        return { author: 'Avery', watch_id: args.watch ? 'overleaf_test' : undefined, head: 'c'.repeat(40), content: remoteSource, content_hash: 'd'.repeat(64) }
      }
      if (command === 'overleaf_push') {
        if (sessionStorage.getItem('e2e:overleaf-stale') === '1') throw new Error('Overleaf changed since review. Fetch a new preview before sharing; no files were pushed.')
        const pushedSnapshot = { head: 'e'.repeat(40), content: args.content, content_hash: 'f'.repeat(64) }
        sessionStorage.setItem('e2e:overleaf-pushed', JSON.stringify(pushedSnapshot))
        return pushedSnapshot
      }
      return original(command, args, options)
    }
  })
  await openCommandPalette(page); await runCommand(page, 'Source file editor')
  const editor = page.getByRole('region', { name: 'Source file editor', exact: true })
  await editor.getByRole('button', { name: 'Plain text', exact: true }).click()
  await editor.getByLabel('File path', { exact: true }).fill('main.tex')
  await editor.getByRole('button', { name: 'Open file', exact: true }).click()
  await editor.getByRole('button', { name: 'Open Overleaf sync', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Overleaf source sync', exact: true })
  await dialog.getByLabel('Overleaf project ID or official URL', { exact: true }).fill('abcdef123456')
  return { editor, dialog }
}
test('Overleaf reviews remote source, shares with remote CAS and applies with local CAS', async ({ page }, testInfo) => {
  const { editor, dialog } = await open(page)
  await dialog.getByLabel(/Public Git byline/).fill('Bob')
  const requirements = dialog.locator('details.overleaf-requirements')
  await expect(requirements).not.toHaveAttribute('open', '')
  await expect(dialog.getByText('1. Choose the remote file')).toBeVisible()
  await dialog.getByRole('button', { name: 'Fetch remote source preview', exact: true }).click()
  const share = dialog.getByRole('button', { name: 'Share reviewed source with Overleaf', exact: true })
  await expect(dialog.getByText(/Latest project commit by Avery/)).toContainText('several writers')
  await expect(dialog.getByText(/Git pushes can move or remove comments/)).toBeVisible()
  await expect(share).toBeDisabled()
  await dialog.getByLabel('Reviewed source to apply locally or share', { exact: true }).fill('\\section{Reviewed merged source}\n')
  await attachVisualState(page, testInfo, 'overleaf-remote-local-merged-review', dialog, dialog.getByLabel('Reviewed source to apply locally or share', { exact: true }))
  const consent = dialog.getByLabel('I compared both copies and reviewed this source for the selected action')
  await consent.check(); await share.click()
  await expect(dialog.getByRole('status')).toContainText('Reviewed source shared with Overleaf')
  await expect(dialog.getByRole('button', { name: 'Close Overleaf sync', exact: true })).toBeInViewport({ ratio: 1 })
  await attachVisualState(page, testInfo, 'overleaf-reviewed-share-success', dialog, dialog.getByRole('status'))
  await consent.check()
  await dialog.getByRole('button', { name: 'Apply reviewed source locally', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(editor.getByLabel('Source file content', { exact: true })).toHaveValue('\\section{Reviewed merged source}\n')
  const calls = await page.evaluate(() => JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command:string;args:Record<string,unknown>}>)
  const push = calls.find(row => row.command === 'overleaf_push')!.args
  expect(push.authorName).toBe('Bob')
  expect(push.expectedHead).toBe('c'.repeat(40)); expect(push.expectedRemoteHash).toBe('d'.repeat(64)); expect(push.expectedVaultId).toBe('screenshot-vault')
  expect(calls.find(row => row.command === 'source_file_save')!.args.expectedContentHash).toBe('a'.repeat(64))
})
test('Overleaf rejects stale sharing, contains nested dialog focus and blocks pending vault switching', async ({ page }, testInfo) => {
  await page.clock.install()
  await page.setViewportSize({ width: 320, height: 720 })
  const { dialog } = await open(page)
  await page.evaluate(() => { document.documentElement.dir = 'rtl'; sessionStorage.setItem('e2e:overleaf-delay', '1') })
  const auto = dialog.getByRole('checkbox', { name: 'Auto-sync with Overleaf' })
  await expect(auto).toHaveCSS('height', '20px')
  await expect(dialog.locator('.overleaf-auto-sync-toggle')).toHaveCSS('display', 'flex')
  await dialog.getByRole('button', { name: 'Fetch remote source preview', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command: string}>).filter(row => row.command === 'overleaf_read').length)).toBe(1)
  const decisions = await page.evaluate(async () => {
    const waits: Promise<boolean>[] = []
    window.dispatchEvent(new CustomEvent('scriptor:vault-change-starting', { detail: { waitUntil: (decision: Promise<boolean>) => waits.push(decision) } }))
    return Promise.all(waits)
  })
  expect(decisions).toContain(false)
  await page.clock.fastForward(5100)
  await expect(dialog.getByLabel('Reviewed source to apply locally or share', { exact: true })).toBeVisible()
  await expect.poll(() => dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await dialog.getByLabel('I compared both copies and reviewed this source for the selected action').check()
  await dialog.getByRole('button', { name: 'Share reviewed source with Overleaf', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: 'Close Overleaf sync', exact: true })).toBeFocused()
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-stale', '1'))
  await dialog.getByLabel('I compared both copies and reviewed this source for the selected action').check()
  await dialog.getByRole('button', { name: 'Share reviewed source with Overleaf', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('Overleaf changed since review')
  await expect(dialog.getByRole('button', { name: 'Close Overleaf sync', exact: true })).toBeInViewport({ ratio: 1 })
  await attachVisualState(page, testInfo, 'overleaf-narrow-rtl-stale-share', dialog, dialog.getByRole('alert'))
})

test('Overleaf insertion aligns surviving lines without suggesting unrelated edits or any write', async ({ page }) => {
  const { dialog } = await open(page)
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-insert', '1'))
  await dialog.getByRole('button', { name: 'Fetch remote source preview', exact: true }).click()
  await expect(dialog.locator('.overleaf-diff-legend')).toContainText('1 added · 0 removed · 0 changed')
  await expect(dialog.locator('[aria-label="Saved local source"] .overleaf-diff-line.is-placeholder')).toHaveCount(1)
  await expect(dialog.locator('[aria-label="Reviewed remote source"] .overleaf-diff-line.is-changed')).toHaveCount(1)
  const calls = await page.evaluate(() => JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command: string}>)
  expect(calls.filter(call => call.command === 'overleaf_push' || call.command === 'source_file_save')).toHaveLength(0)
})

test('Overleaf warns when the same visible lines use different line endings', async ({ page }) => {
  const { dialog } = await open(page)
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-lf', '1'))
  await dialog.getByRole('button', { name: 'Fetch remote source preview', exact: true }).click()
  await expect(dialog.locator('.overleaf-diff-legend').first()).toContainText('0 added · 0 removed · 0 changed')
  await expect(dialog.getByRole('note')).toContainText('saved source uses CRLF, remote source uses LF')
  const calls = await page.evaluate(() => JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command: string}>)
  expect(calls.filter(call => call.command === 'overleaf_push' || call.command === 'source_file_save')).toHaveLength(0)
})

test('Overleaf auto-sync requires opt-in and fast-forwards a clean remote co-author update', async ({ page }) => {
  await page.clock.install()
  const { editor, dialog } = await open(page)
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-matching', '1'))
  const auto = dialog.getByRole('checkbox', { name: 'Auto-sync with Overleaf' })
  await expect(auto).not.toBeChecked()
  await auto.check()
  await page.clock.fastForward(1_100)
  await expect(dialog.locator('.overleaf-current-status')).toContainText('Auto-sync')
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-live-update', '1'))
  await page.clock.fastForward(31_000)
  await expect(dialog).toBeVisible()
  await expect(editor.getByLabel('Source file content', { exact: true })).toHaveValue('\\section{Remote updated by co-author}\n')
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-live-update', '2'))
  await page.clock.fastForward(31_000)
  await expect(dialog).toBeVisible()
  await expect(editor.getByLabel('Source file content', { exact: true })).toHaveValue('\\section{Another co-author update}\n')
  const calls = await page.evaluate(() => JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command: string}>)
  const saved = calls.filter(call => call.command === 'source_file_save') as Array<{ command: string; args: { content: string } }>
  expect(saved).toHaveLength(2)
  // Browser textareas normalize CRLF to LF, but vault writes must retain CRLF.
  expect(saved.map(call => call.args.content)).toEqual(['\\section{Remote updated by co-author}\r\n', '\\section{Another co-author update}\r\n'])
  expect(calls.filter(call => call.command === 'overleaf_push')).toHaveLength(0)
})
test('Leaving Overleaf auto-sync off prevents all automatic provider requests', async ({ page }) => {
  await page.clock.install()
  const { dialog } = await open(page)
  const auto = dialog.getByRole('checkbox', { name: 'Auto-sync with Overleaf' })
  await expect(auto).not.toBeChecked()
  await page.clock.fastForward(61_000)
  const calls = await page.evaluate(() => JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command: string}>)
  expect(calls.filter(call => call.command === 'overleaf_read' || call.command === 'overleaf_push' || call.command === 'source_file_save')).toHaveLength(0)
})

test('A linked Overleaf source keeps watching after the sync dialog closes', async ({ page }) => {
  await page.clock.install()
  const { editor, dialog } = await open(page)
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-matching', '1'))
  await dialog.getByRole('button', { name: 'Fetch remote source preview', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'Auto-sync with Overleaf' }).check()
  await dialog.getByRole('button', { name: 'Close Overleaf sync', exact: true }).click()
  const before = await page.evaluate(() => (JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command:string}>).filter(call => call.command === 'overleaf_read').length)
  await page.clock.fastForward(1_100)
  await expect.poll(async () => page.evaluate(() => (JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command:string}>).filter(call => call.command === 'overleaf_read').length)).toBeGreaterThan(before)
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-live-update', '1'))
  await page.clock.fastForward(31_000)
  await expect(editor.getByLabel('Source file content', { exact: true })).toHaveValue('\\section{Remote updated by co-author}\n')
  const history = await page.evaluate(() => JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command:string; args: {content?: string}}>)
  expect(history.filter(call => call.command === 'source_file_save').map(call => call.args.content)).toEqual(['\\section{Remote updated by co-author}\r\n'])
  expect(history.filter(call => call.command === 'overleaf_push')).toHaveLength(0)
})

test('An unsaved source draft blocks background auto-sync without losing edits', async ({ page }) => {
  await page.clock.install()
  const { editor, dialog } = await open(page)
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-matching', '1'))
  await dialog.getByRole('button', { name: 'Fetch remote source preview', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'Auto-sync with Overleaf' }).check()
  await dialog.getByRole('button', { name: 'Close Overleaf sync', exact: true }).click()
  await editor.getByLabel('Source file content', { exact: true }).fill('\\section{Unsaved draft}\n')
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-live-update', '1'))
  const before = await page.evaluate(() => (JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command:string}>).filter(call => call.command === 'overleaf_read').length)
  await page.clock.fastForward(31_000)
  await expect(editor.getByLabel('Source file content', { exact: true })).toHaveValue('\\section{Unsaved draft}\n')
  const history = await page.evaluate(() => JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command:string}>)
  expect(history.filter(call => call.command === 'overleaf_read')).toHaveLength(before)
  expect(history.filter(call => call.command === 'source_file_save' || call.command === 'overleaf_push')).toHaveLength(0)
})

test('A saved local edit reaches Overleaf automatically when the remote baseline is unchanged', async ({ page }) => {
  await page.clock.install()
  const { editor, dialog } = await open(page)
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-remote-unchanged', '1'))
  await dialog.getByRole('button', { name: 'Fetch remote source preview', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'Auto-sync with Overleaf' }).check()
  await dialog.getByRole('button', { name: 'Close Overleaf sync', exact: true }).click()
  // Edit immediately, before the background watch has had a chance to read.
  await editor.getByLabel('Source file content', { exact: true }).fill('\\section{Saved edit}\n')
  await editor.getByRole('button', { name: 'Save file', exact: true }).click()
  await expect(editor.getByText('Saved. The previous version has a recovery copy.')).toBeVisible()
  await page.clock.fastForward(31_000)
  const history = await page.evaluate(() => JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command:string;args:Record<string,unknown>}>)
  const pushes = history.filter(call => call.command === 'overleaf_push')
  expect(pushes).toHaveLength(1)
  expect(pushes[0].args.content).toBe('\\section{Saved edit}\r\n')
  expect(pushes[0].args.expectedHead).toBe('c'.repeat(40))
  expect(history.filter(call => call.command === 'source_file_save')).toHaveLength(1)
})

test('An author can switch linked-file auto-sync off while keeping an unsaved draft', async ({ page }) => {
  await page.clock.install()
  const { editor, dialog } = await open(page)
  await dialog.getByRole('button', { name: 'Fetch remote source preview', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'Auto-sync with Overleaf' }).check()
  await dialog.getByRole('button', { name: 'Close Overleaf sync', exact: true }).click()
  await editor.getByLabel('Source file content', { exact: true }).fill('\\section{Draft kept}\n')
  const toggle = editor.getByRole('checkbox', { name: 'Auto-sync linked Overleaf file', exact: true })
  await expect(toggle).toBeChecked()
  await toggle.uncheck()
  await expect(toggle).not.toBeChecked()
  const readsBefore = await page.evaluate(() => (JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command:string}>).filter(call => call.command === 'overleaf_read').length)
  await page.clock.fastForward(61_000)
  const history = await page.evaluate(() => JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command:string}>)
  expect(history.filter(call => call.command === 'overleaf_read')).toHaveLength(readsBefore)
  expect(history.filter(call => call.command === 'source_file_save' || call.command === 'overleaf_push')).toHaveLength(0)
  await expect(editor.getByLabel('Source file content', { exact: true })).toHaveValue('\\section{Draft kept}\n')
})

test('Off suppresses background Overleaf reads after closing the dialog', async ({ page }) => {
  await page.clock.install()
  const { dialog } = await open(page)
  await dialog.getByRole('button', { name: 'Fetch remote source preview', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'Auto-sync with Overleaf' }).uncheck()
  await dialog.getByRole('button', { name: 'Close Overleaf sync', exact: true }).click()
  const before = await page.evaluate(() => (JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command:string}>).filter(call => call.command === 'overleaf_read').length)
  await page.clock.fastForward(61_000)
  expect(await page.evaluate(() => (JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command:string}>).filter(call => call.command === 'overleaf_read').length)).toBe(before)
})

test('Explicit Overleaf Auto-sync Off survives panel close and reopen', async ({ page }) => {
  await page.clock.install()
  const { editor, dialog } = await open(page)
  const toggle = dialog.getByRole('checkbox', { name: 'Auto-sync with Overleaf' })
  await toggle.check()
  await toggle.uncheck()
  await dialog.getByRole('button', { name: 'Close Overleaf sync', exact: true }).click()
  await editor.getByRole('button', { name: 'Open Overleaf sync', exact: true }).click()
  const reopened = page.getByRole('dialog', { name: 'Overleaf source sync', exact: true })
  await expect(reopened.getByRole('checkbox', { name: 'Auto-sync with Overleaf' })).not.toBeChecked()
  await page.clock.fastForward(61_000)
  const calls = await page.evaluate(() => JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command: string}>)
  expect(calls.filter(call => call.command === 'overleaf_read' || call.command === 'overleaf_push' || call.command === 'source_file_save')).toHaveLength(0)
})

test('Overleaf remembers a confirmed project link and explicitly forgets it', async ({ page }) => {
  const { editor, dialog } = await open(page)
  await dialog.getByRole('button', { name: 'Fetch remote source preview', exact: true }).click()
  await dialog.getByRole('button', { name: 'Close Overleaf sync', exact: true }).click()
  await editor.getByRole('button', { name: 'Open Overleaf sync', exact: true }).click()
  const linked = page.getByRole('dialog', { name: 'Overleaf source sync', exact: true })
  await expect(linked.getByLabel('Overleaf project ID or official URL', { exact: true })).toHaveValue('abcdef123456')
  await expect(linked.getByRole('checkbox', { name: 'Auto-sync with Overleaf' })).not.toBeChecked()
  await linked.getByRole('button', { name: 'Forget saved Overleaf link', exact: true }).click()
  await expect(linked.getByLabel('Overleaf project ID or official URL', { exact: true })).toHaveValue('')
})

test('Overleaf keeps a review draft after a rejected share but requires fresh consent', async ({ page }) => {
  const { dialog } = await open(page)
  await dialog.getByRole('button', { name: 'Fetch remote source preview' }).click()
  const draft = dialog.getByLabel('Reviewed source to apply locally or share')
  const consent = dialog.getByRole('checkbox', { name: /I compared/ })
  await draft.fill('Local review draft')
  await consent.check()
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-stale', '1'))
  await dialog.getByRole('button', { name: 'Share reviewed source with Overleaf' }).click()
  await dialog.getByRole('button', { name: 'Fetch latest remote preview' }).click()
  await expect(draft).toHaveValue('Local review draft')
  await expect(consent).not.toBeChecked()
  await dialog.getByLabel('Remote project source path').fill('other.tex')
  await expect(draft).toHaveCount(0)
  await expect(dialog.getByRole('status')).toContainText('Fetch a remote preview')
})

test('Overleaf forgets auto-sync consent when a saved link is cleared', async ({ page }) => {
  const { dialog } = await open(page)
  await dialog.getByRole('button', { name: 'Fetch remote source preview' }).click()
  const toggle = dialog.getByRole('checkbox', { name: 'Auto-sync with Overleaf' })
  await toggle.check()
  await dialog.getByRole('button', { name: 'Forget saved Overleaf link' }).click()
  await dialog.getByLabel('Overleaf project ID or official URL').fill('abcdef123456')
  await expect(toggle).not.toBeChecked()
})

test('Overleaf changes check interval without losing the approved read watch', async ({ page }) => {
  await page.clock.install()
  const { dialog } = await open(page)
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-matching', '1'))
  await dialog.getByLabel('Auto-sync with Overleaf').check()
  await page.clock.fastForward(1_100)
  await expect(dialog.locator('.overleaf-current-status')).toContainText('Auto-sync')
  await dialog.getByLabel('Check Overleaf every').selectOption('60')
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-live-update', '1'))
  await page.clock.fastForward(31_000)
  const reads = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]').filter((call: {command: string}) => call.command === 'overleaf_read'))
  expect(await reads()).toHaveLength(1)
  await page.clock.fastForward(30_000)
  await expect(dialog.getByText(/Recent activity/)).toBeVisible()
  expect((await reads())[1].args).toMatchObject({ watchId: 'overleaf_test', authorizationToken: null })
  await page.evaluate(() => sessionStorage.setItem('e2e:unchanged-head', '1'))
  await dialog.getByLabel('Check Overleaf every').selectOption('1')
  await page.clock.fastForward(1100)
  await expect.poll(reads).toHaveLength(3)
  expect((await reads())[2].args).toMatchObject({ watchId: 'overleaf_test', knownHead: 'c'.repeat(40) })
  await expect(dialog.locator('.overleaf-current-status')).toContainText('Auto-sync')
})

test('Overleaf dialog never publishes a file changed outside the editor', async ({ page }) => {
  await page.clock.install()
  const { dialog } = await open(page)
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-remote-unchanged', '1'))
  await dialog.getByRole('checkbox', { name: 'Auto-sync with Overleaf' }).check()
  await page.clock.fastForward(1100)
  await expect(dialog.locator('.overleaf-current-status')).toContainText('copies match')
  await page.evaluate(() => sessionStorage.setItem('e2e:external-edit', '1'))
  await page.clock.fastForward(11000)
  const calls = await page.evaluate(() => sessionStorage.getItem('e2e:overleaf-calls'))
  expect(calls).not.toContain('overleaf_push')
  await expect(dialog.getByRole('alert')).toContainText('outside the editor')
})

test('Overleaf shares under the reviewed byline even when preferences change elsewhere', async ({ page }) => {
  const { dialog } = await open(page)
  await dialog.getByLabel(/Public Git byline/).fill('Alice')
  await dialog.getByRole('button', { name: 'Fetch remote source preview' }).click()
  await dialog.getByLabel('I compared both copies and reviewed this source for the selected action').check()
  await page.evaluate(() => localStorage.setItem(Object.keys(localStorage).find(k => k.startsWith('scriptor:overleaf-byline:'))!, 'Bob'))
  await dialog.getByRole('button', { name: 'Share reviewed source with Overleaf' }).click()
  await expect(dialog.getByRole('status')).toContainText('Reviewed source shared')
  const calls = await page.evaluate(() => JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command:string;args:Record<string,unknown>}>)
  expect(calls.find(row => row.command === 'overleaf_push')?.args.authorName).toBe('Alice')
})

test('free Overleaf workflow opens only official projects and returns an unsaved draft without Git', async ({ page }) => {
  const { editor, dialog } = await open(page)
  await dialog.getByText('Write together on Overleaf Free', { exact: true }).click({ timeout: 3000 })
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    writeText: async (value: string) => sessionStorage.setItem('test:source-copy', value),
  } }))
  await dialog.getByRole('button', { name: 'Copy saved source' }).click()
  await expect(dialog.getByText('Saved source copied.')).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('test:source-copy'))).toBe('\\section{Local}\r\n')
  const link = dialog.getByRole('link', { name: 'Open live project' })
  await expect(link).toHaveAttribute('href', 'https://www.overleaf.com/project/abcdef123456')
  const project = dialog.getByLabel('Overleaf project ID or official URL')
  await project.fill('https://www.overleaf.com.example.org/project/abcdef123456')
  await expect(link).toHaveCount(0)
  await project.fill('abcdef123456')
  await dialog.getByLabel('Paste the complete Overleaf source').fill('% سلام 📝\nNew team draft')
  await dialog.getByRole('button', { name: 'Review in local editor' }).click()
  await expect(editor.getByLabel('Source file content', { exact: true })).toHaveValue('% سلام 📝\nNew team draft')
  await expect(editor.getByText(/Overleaf draft is unsaved/)).toBeVisible()
  const commands = await page.evaluate(() => (JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]') as Array<{command: string}>).map(row => row.command))
  expect(commands.filter(command => command.startsWith('overleaf_') || command === 'source_file_save')).toEqual([])
})

test('changing the project cannot route a free draft into an existing Git watch', async ({ page }) => {
  await page.clock.install()
  const { dialog } = await open(page)
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-matching', '1'))
  await dialog.getByRole('button', { name: 'Fetch remote source preview' }).click()
  const auto = dialog.getByRole('checkbox', { name: 'Auto-sync with Overleaf' })
  await auto.check()
  const project = dialog.getByLabel('Overleaf project ID or official URL')
  await project.fill('second-project')
  await dialog.getByText('Write together on Overleaf Free', { exact: true }).click()
  await dialog.getByLabel('Paste the complete Overleaf source').fill('Private second project')
  const review = dialog.getByRole('button', { name: 'Review in local editor' })
  await expect(review).toBeDisabled({ timeout: 2000 })
  await dialog.getByRole('button', { name: /Stop auto-sync for.*abcdef123456/ }).click()
  await expect(review).toBeEnabled()
  await expect(dialog.getByLabel('Paste the complete Overleaf source')).toHaveValue('Private second project')
  await project.fill('abcdef123456')
  await expect(auto).not.toBeChecked()
})

test('another window can shorten an active watch without restarting its authorization', async ({ page, context }) => {
  await page.clock.install()
  const { dialog } = await open(page)
  const other = await context.newPage()
  await other.goto('/favicon.svg')
  await page.bringToFront()
  const interval = dialog.getByLabel('Check Overleaf every')
  await page.evaluate(() => sessionStorage.setItem('e2e:overleaf-matching', '1'))
  await dialog.getByLabel('Auto-sync with Overleaf').check()
  await page.clock.fastForward(1100)
  await expect(dialog.locator('.overleaf-current-status')).toContainText('Auto-sync')
  await interval.selectOption('60')
  await page.clock.fastForward(5000)
  await page.clock.setSystemTime(new Date('2020-01-01T00:00:00Z'))
  await other.evaluate(() => localStorage.setItem('scriptor:sync-interval:Overleaf', '1'))
  await expect(interval).toHaveValue('1', { timeout: 5000 })
  await page.clock.fastForward(100)
  const reads = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('e2e:overleaf-calls') ?? '[]')
    .filter((call: { command: string }) => call.command === 'overleaf_read'))
  await expect.poll(reads).toHaveLength(2)
  expect((await reads())[1].args).toMatchObject({ watchId: 'overleaf_test', authorizationToken: null })
  await other.evaluate(() => localStorage.removeItem('scriptor:sync-interval:Overleaf'))
  await expect(interval).toHaveValue('10')
})
