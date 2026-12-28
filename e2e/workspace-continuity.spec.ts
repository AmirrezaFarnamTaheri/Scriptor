import { expect, test, type Page } from '@playwright/test'
import { expandInspector, launchApp, openCommandPalette, runCommand, waitForWorkspace } from './helpers'

async function openWorkspace(page: Page) {
  await page.addInitScript(() => localStorage.setItem('scriptor:editor-mode', 'codemirror'))
  await launchApp(page)
  await waitForWorkspace(page)
}

async function capture(page: Page, name: string) {
  await page.screenshot({ path: test.info().outputPath(name + '.png'), animations: 'disabled', caret: 'hide' })
}

test('workspace modes change the layout without opening another tool', async ({ page }) => {
  await openWorkspace(page)
  const strip = page.locator('.workspace-mode-strip')
  for (const mode of ['Review', 'Publish', 'Knowledge', 'Automation', 'Writing']) {
    await strip.getByRole('button', { name: mode, exact: true }).click({ timeout: 5000 })
    await expect(page.locator('.app-shell')).toHaveAttribute('data-workspace-mode', mode.toLowerCase())
    await expect(page.locator('.modal-backdrop:visible, [role=dialog]:visible')).toHaveCount(0, { timeout: 1500 })
    await expect(page.locator('.workspace-writing-leaf')).toBeVisible()
  }
})

test('a constrained center pane gives the active workspace a usable width and a way back', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openWorkspace(page)
  await openCommandPalette(page)
  await runCommand(page, 'Diagram studio')
  const diagram = page.getByRole('region', { name: 'Diagram studio', exact: true })
  await expect(diagram).toBeVisible()
  await diagram.getByLabel('Diagram source', { exact: true }).fill('flowchart LR\n A --> B')
  const dock = page.locator('.workspace-leaf-dock')
  const tool = dock.locator('.workspace-leaf-content.secondary:visible')
  expect((await tool.boundingBox())!.width).toBeGreaterThan((await dock.boundingBox())!.width * 0.9)
  await diagram.getByRole('button', { name: 'Render diagram', exact: true }).click()
  await expect(diagram.locator('.diagram-viewport svg')).toBeVisible()
  await expect(diagram.locator('.diagram-viewport svg g.node')).toHaveCount(2)
  await capture(page, 'focused-diagram')
  await dock.getByRole('button', { name: 'Back to writing' }).click()
  await expect(dock.locator('.workspace-writing-leaf')).toBeVisible()
  await page.getByRole('tab', { name: 'Diagram studio', exact: true }).click()
  await expect(diagram.getByLabel('Diagram source', { exact: true })).toHaveValue(/A --> B/)
})

test('all import errors remain readable without another Obsidian import', async ({ page }) => {
  await openWorkspace(page)
  await page.evaluate(() => {
    const bridge = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string, args?: unknown): Promise<unknown> } }).__TAURI_INTERNALS__
    const original = bridge.invoke.bind(bridge)
    bridge.invoke = async (cmd, args) => {
      if (cmd === 'vault_detect_obsidian') return true
      if (cmd === 'vault_import_obsidian') return { notesImported: 0, attachmentsImported: 0, skippedFiles: 12,
        errors: Array.from({ length: 12 }, (_, i) => 'Unusable path ' + (i + 1)) }
      return original(cmd, args)
    }
  })
  await openCommandPalette(page)
  await runCommand(page, 'Import Obsidian vault')
  const dialog = page.getByRole('dialog', { name: 'Import Obsidian vault' })
  await dialog.getByLabel('Source folder', { exact: true }).fill('C:/fixture')
  await dialog.getByRole('button', { name: 'Import vault' }).click()
  await dialog.getByText('12 import errors').click({timeout:5000})
  await dialog.getByRole('button', { name: 'Next page' }).click({timeout:3000})
  await expect(dialog.getByText('Unusable path 12')).toBeVisible()
})

test('a citation stays at the insertion point across presentation changes and note switches', async ({ page }) => {
  await openWorkspace(page)
  const editor = page.locator('.workspace-writing-leaf .cm-content').first()
  await editor.fill('---\ntitle: Test\n---\n\nReview item')
  await editor.press('Control+End')
  await openCommandPalette(page)
  await runCommand(page, 'Browse bibliography')
  await page.locator('.bibliography-list > li > button[draggable="true"]').click()
  await expect(editor).toContainText('Review item[@smith2024]')
  const lines = () => editor.locator('.cm-line').allTextContents()
  const inserted = await lines()
  for (const mode of ['Preview', 'Split', 'Source']) {
    await page.locator('.editor-toolbar').getByRole('button', { name: mode, exact: true }).click()
    await expect(editor).toBeVisible()
  }
  await capture(page, 'citation')
  expect(await lines()).toEqual(inserted)
  await page.getByRole('button', { name: 'Field Notes.md', exact: true }).click()
  await expect(editor).toContainText('Observations')
  await expect(editor).not.toContainText('[@smith2024]')
  await page.getByRole('tab', { name: 'Research Plan' }).click()
  await expect(editor).toContainText('Review item')
  expect(await lines()).toEqual(inserted)
})

test('Escape dismisses a visible menu without opening a hidden Problems dock', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('e2e:hold-health-diagnostics', '1')
    sessionStorage.setItem('e2e:health-diagnostics-result', 'issues')
  })
  await openWorkspace(page)
  await page.waitForFunction(() => sessionStorage.getItem('e2e:health-diagnostics-pending') === '1')
  await page.evaluate(() => window.dispatchEvent(new Event('e2e:release-health-diagnostics')))
  const summary = page.locator('.jobs-button.has-problems')
  await summary.click()
  await expect(page.locator('#dock-panel-problems')).toBeVisible()
  await page.locator('.dock-chrome-toggle').click()
  const menu = page.locator('.workspace-shortcut-more')
  await menu.click()
  await expect(menu).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await capture(page, 'escape')
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await expect(menu).toBeFocused()
  await expect(page.locator('#status-dock-chrome')).toHaveCount(0)
  await summary.click()
  await expect(page.locator('#dock-panel-problems')).toBeVisible()
  await page.locator('#dock-tab-problems').focus()
  await page.keyboard.press('Escape')
  await expect(page.locator('.dock-panel')).toHaveCount(0)
  await expect(page.locator('#dock-tab-problems')).toBeFocused()
})

test('Inspector presents the selected task first even on a note without headings', async ({ page }) => {
  await openWorkspace(page)
  await expandInspector(page)
  await page.locator('.workspace-writing-leaf .cm-content').first().fill('Review item [@smith2024] and [[Field Notes]]')
  const panel = page.locator('#inspector-panel-inspector')
  await expect(panel.getByText('No headings yet')).toBeVisible()
  for (const [preset, heading] of [['research', 'Citations'], ['publishing', 'Publishing'], ['cleanup', 'Outgoing Links']]) {
    await page.locator('#inspector-preset-' + preset).click()
    await capture(page, preset)
    await expect.soft(panel.locator('.widget-card header h3').first()).toHaveText(heading, { timeout: 1000 })
  }
})

test('the selected document stays visible when the tab strip overflows', async ({ page }) => {
  await openWorkspace(page)
  await expandInspector(page)
  await page.setViewportSize({ width: 1060, height: 720 })
  for (const note of ['Field Notes', 'Methodology', 'Sprint Board']) {
    await page.getByRole('button', { name: note + '.md', exact: true }).click()
    await expect(page.getByRole('tab', { name: note, selected: true })).toBeVisible()
  }
  await capture(page, 'active-tab')
  await expect(page.locator('.tab-item.active .tab-title')).toBeInViewport({ ratio: 0.95 })
})

test('Help gives a direct answer, opens the guide and clears unrelated results', async ({ page }) => {
  await openWorkspace(page)
  await page.locator('header.topbar').getByRole('button', { name: 'Help & guides' }).click()
  const dialog = page.locator('.help-center')
  const search = dialog.getByRole('searchbox')
  await search.fill('Does a layout preset change my note?')
  await capture(page, 'help')
  await expect.soft(dialog.locator('.help-answer-card')).toHaveCount(1, { timeout: 1500 })
  await dialog.getByRole('button', { name: 'Open guide', exact: true }).first().click()
  await expect.soft(dialog.getByRole('button', { name: 'Guide', pressed: true, exact: true })).toBeVisible({ timeout: 1500 })
  await search.fill('zzzzzzzzzzzzzzzz')
  await expect(dialog.getByText(/No matching guides/)).toBeVisible()
  await expect(dialog.locator('.help-topic')).toHaveCount(0, { timeout: 1500 })
})

test('MCP scope and failed resource discovery keep the other tabs usable', async ({page}) => {
  await openWorkspace(page)
  await openCommandPalette(page)
  await runCommand(page, 'Open MCP panel')
  const panel = page.locator('.mcp-panel')
  await expect(panel).toContainText('this vault on this device')
  await expect(panel.getByRole('radio', { name: /^Off/ })).toContainText('this vault')
  await panel.getByRole('tab', {name:'Sharing & sync'}).click()
  await expect(panel.getByRole('alert')).toContainText('Could not read the app inventory')
  await expect(panel.getByText('items found')).toHaveCount(0)
  await expect(panel.getByRole('button', {name:'Rescan'})).toBeEnabled()
  await capture(page, 'mcp-unavailable')
  await panel.getByRole('tab', {name:'Recipes'}).click()
  await expect(panel.getByRole('radiogroup')).toBeVisible()
})

test('task search follows a round trip through the active board', async ({page}) => {
  await openWorkspace(page)
  await openCommandPalette(page)
  await runCommand(page, 'Open tasks panel')
  const search = page.getByRole('searchbox', { name: 'Search vault tasks' })
  await search.fill('release')
  await page.getByRole('button', { name: 'Board for active note' }).click()
  const cards = page.getByRole('searchbox', { name: 'Filter board cards' })
  await expect(cards).toHaveValue('release')
  await cards.fill('panel')
  await page.getByRole('button', { name: 'Vault tasks', exact: true }).click()
  await expect(search).toHaveValue('panel')
})

test('disabled Gmail opens plugin management on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 810 })
  await page.addInitScript(() => sessionStorage.setItem('e2e:google-ecosystem', '1'))
  await launchApp(page)
  await openCommandPalette(page)
  await runCommand(page, 'Open Gmail Manager')
  await expect(page.getByText('Manage installed', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('searchbox', { name: 'Search plugins' })).toHaveValue('Gmail')
  await expect(page.locator('.store-section-label:visible').first()).toHaveText('Installed (1)')
  await expect(page.locator('.store-banner')).toBeHidden()
  await expect(page.locator('.inspector-tabs-reveal')).toBeHidden()
  await expect(page.getByRole('region', { name: 'Permissions for Gmail Manager' })).toBeVisible()
})

test('schedule opens the chosen list task without writing a block', async ({ page }) => {
  await openWorkspace(page)
  await openCommandPalette(page)
  await runCommand(page, 'Open tasks panel')
  const row = page.locator('.task-row__title').first()
  await row.click()
  await page.getByRole('button', { name: 'Schedule', exact: true }).click({ timeout: 5000 })
  const selected = page.getByRole('combobox', { name: 'Vault task', exact: true })
  await expect(selected).toBeFocused()
  await expect(row).toContainText(await selected.locator('option:checked').innerText())
})

test('a pinned draft and rendered output share one preview when both panes are visible', async ({page}) => {
  await page.setViewportSize({width:1920,height:960})
  await page.addInitScript(() => localStorage.setItem('scriptor:workspace-chrome', JSON.stringify({schemaVersion:1,data:{inspectorCollapsed:false}})))
  await openWorkspace(page)
  await page.locator('.workspace-activity-bar').getByRole('button',{name:'Workspaces',exact:true}).click()
  await page.getByRole('menuitem',{name:'Note preview',exact:true}).click()
  const draft = page.locator('.workspace-note-preview')
  await expect(draft).toBeVisible()
  await page.locator('#inspector-tab-preview').click()
  await page.getByRole('button',{name:'Focus pinned preview'}).click({timeout:5000})
  await expect(draft).toBeFocused()
  await expect(page.locator('#inspector-panel-preview .markdown-preview')).toHaveCount(0)
})

test('phone formatting stays in Tools and returns to the wide toolbar', async ({page}) => {
  await openWorkspace(page)
  const toolbar = page.locator('.editor-toolbar')
  await page.setViewportSize({width:375,height:810})
  await toolbar.getByRole('button',{name:'Tools',exact:true}).click()
  await expect(page.getByRole('menuitem',{name:/^Bold/}).first()).toBeVisible({timeout:4000})
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:1440,height:900})
  await expect(toolbar.getByRole('button',{name:/^Bold/}).first()).toBeVisible()
})
