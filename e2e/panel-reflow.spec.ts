import { expect, test } from '@playwright/test'
import { launchApp, openCommandPalette, runCommand, settleLayout } from './helpers'

for (const [command, root] of [
  ['Open portal clipboard', '.portal-panel'],
  ['Quick capture (scratchpad & todos)', '.quick-capture-panel'],
  ['Open canvas', '.canvas-header'],
  ['Open graph', '.graph-header'],
  ['Open Git panel', '.git-panel'],
]) {
  test(`${command} keeps controls together at intermediate and narrow widths`, async ({ page }) => {
    await launchApp(page)
    await openCommandPalette(page)
    await runCommand(page, command)
    const panel = page.locator(root)
    await expect(panel).toBeVisible()
    if (await panel.locator('.portal-toolbar').count()) await panel.getByRole('button', { name: 'New item' }).click()
    for (const width of [840, 620, 375]) {
      await page.setViewportSize({ width, height: 810 })
      await settleLayout(page)
      const failures = await panel.evaluate((element) => {
        const bounds = (selector: string) => element.querySelector(selector)!.getBoundingClientRect()
        const issues: string[] = []
        if (element.matches('.portal-panel')) {
          const card = bounds('.portal-body > .portal-item-list .portal-item-row')
          const form = bounds('.portal-form')
          if (card.right > form.left && card.bottom > form.top) issues.push('editor overlaps snippet')
          if (card.height > 260) issues.push('snippet stretches to editor height')
        } else if (element.matches('.quick-capture-panel')) {
          if (bounds('.quick-todo-list .empty-state').height > 54) issues.push('empty text wraps per word')
        } else if (element.matches('.git-panel')) {
          const buttons = element.querySelectorAll('.git-actions > button')
          if (buttons[0].getBoundingClientRect().top !== buttons[1].getBoundingClientRect().top) issues.push('push separated from pull')
        } else if (bounds('.icon-button').top >= bounds('h2').bottom) {
          issues.push('close control lost its title row')
        }
        return issues
      })
      expect.soft(failures, `${width}px`).toEqual([])
    }
  })
}

test('narrow Tools rail fits every plugin section and vault search label', async ({ page }) => {
  await page.setViewportSize({ width: 840, height: 810 })
  await launchApp(page)
  await openCommandPalette(page)
  await runCommand(page, 'Open Gmail Manager')
  const tabs = page.locator('.store-tablist .store-tab')
  await expect(tabs).toHaveCount(3)
  await settleLayout(page)
  for (const selector of ['.command-search-placeholder', '.top-actions']) {
    const overflow = await page.locator(selector).evaluate(el => el.scrollWidth - el.clientWidth)
    expect.soft(overflow, selector).toBeLessThanOrEqual(1)
  }
  expect(await tabs.evaluateAll(items => items.filter(tab => tab.scrollWidth > tab.clientWidth + 1).map(tab => tab.textContent))).toEqual([])
  const search = page.locator('.vault-search input')
  expect(await search.evaluate((el) => {
    if (!(el instanceof HTMLInputElement)) return false
    const ctx = document.createElement('canvas').getContext('2d')!
    const style = getComputedStyle(el)
    ctx.font = style.fontSize + ' ' + style.fontFamily
    return ctx.measureText(el.placeholder).width <= el.clientWidth
  })).toBe(true)
})

test('editing a Portal item takes focus to the form and can be cancelled', async ({ page }) => {
  await launchApp(page)
  await openCommandPalette(page)
  await runCommand(page, 'Open portal clipboard')
  await page.setViewportSize({ width: 375, height: 640 })
  const panel = page.locator('.portal-panel')
  const edit = panel.getByRole('button', { name: 'Edit', exact: true }).first()
  const title = panel.getByRole('textbox', { name: 'Title' })
  await expect(title).toHaveCount(0)
  await panel.getByRole('button', { name: 'New item' }).click()
  await title.fill('Work in progress')
  await edit.click()
  await expect(title).toBeFocused()
  await expect(title).toBeInViewport()
  await title.fill('Unsaved title')
  await panel.getByRole('button', { name: 'Cancel edit' }).click()
  await expect(title).toHaveValue('Work in progress')
  await expect(edit).toBeFocused()
  await expect(panel.getByText('Meeting notes', { exact: true })).toBeVisible()
})
