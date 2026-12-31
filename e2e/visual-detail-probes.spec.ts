import { expect, test } from '@playwright/test'
import { launchApp, openCommandPalette, runCommand } from './helpers'

test('canvas zoom controls stay together', async ({ page }) => {
  await launchApp(page)
  await openCommandPalette(page)
  await runCommand(page, 'Open canvas')
  const controls = page.getByRole('group', { name: 'Canvas view controls' })
  await expect(controls).toBeVisible()
  const minus = await controls.getByRole('button', { name: 'Zoom out' }).boundingBox()
  const plus = await controls.getByRole('button', { name: 'Zoom in' }).boundingBox()
  expect(minus).not.toBeNull()
  expect(plus).not.toBeNull()
  expect(plus!.x - (minus!.x + minus!.width)).toBeLessThan(100)
})

test('graph view select matches toolbar sizing', async ({ page }) => {
  await launchApp(page)
  await openCommandPalette(page)
  await runCommand(page, 'Open graph')
  const select = page.getByRole('dialog', { name: 'Knowledge graph' }).getByRole('combobox', { name: 'View' })
  await expect(select).toBeVisible()
  // Gate on computed layout metrics, not getBoundingClientRect: the docked panel
  // runs an open animation that leaves a transient transform scale on
  // .unified-panel-shell, so the rendered box can read ~0.95x-1.0x of its real
  // size if it is measured mid-flight. min-height and border-radius are
  // scale-invariant, and they are exactly what separate a themed 32px control
  // from the unstyled native chrome this control used to be (min-height
  // "auto", no radius).
  const themed = await select.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      borderRadius: Number.parseFloat(style.borderRadius),
      minHeight: Number.parseFloat(style.minHeight),
    }
  })
  expect(themed.borderRadius).toBeGreaterThan(0)
  expect(themed.minHeight).toBeGreaterThanOrEqual(32)
})

test('Git pull strategy is a sized themed control', async ({ page }) => {
  await launchApp(page)
  await openCommandPalette(page)
  await runCommand(page, 'Open Git panel')
  const select = page.locator('.git-panel').getByRole('combobox', { name: 'Pull strategy', exact: true })
  await expect(select).toBeVisible()
  const themed = await select.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      borderRadius: Number.parseFloat(style.borderRadius),
      minHeight: Number.parseFloat(style.minHeight),
    }
  })
  expect(themed.borderRadius).toBeGreaterThan(0)
  expect(themed.minHeight).toBeGreaterThanOrEqual(32)
})

test('settings AI provider select matches the other settings fields', async ({ page }) => {
  await launchApp(page)
  await page.locator('header.topbar').getByRole('button', { name: 'Settings' }).click()
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await expect(dialog).toBeVisible()
  await expect(page.locator('.panel-loading:visible')).toHaveCount(0, { timeout: 30_000 })
  // Every settings select resolves to a themed control (min-height + radius)
  // rather than native chrome. This covers the AI provider dropdown, which
  // previously sat in a bare label while its neighbours used .settings-field.
  const metrics = await dialog.getByRole('combobox').evaluateAll((elements) =>
    elements.map((element) => {
      const style = getComputedStyle(element)
      return {
        borderRadius: Number.parseFloat(style.borderRadius),
        minHeight: Number.parseFloat(style.minHeight),
      }
    }),
  )
  expect(metrics.length, 'settings dialog exposes at least one select').toBeGreaterThan(0)
  for (const metric of metrics) {
    expect(metric.borderRadius).toBeGreaterThan(0)
    expect(metric.minHeight).toBeGreaterThanOrEqual(32)
  }
})

test('conflict close button stays beside the heading', async ({ page }) => {
  await page.addInitScript(() => window.sessionStorage.setItem('e2e:git-conflicts', '1'))
  await launchApp(page)
  await openCommandPalette(page)
  await runCommand(page, 'Open Git panel')
  await page.locator('.git-panel').getByRole('button', { name: /resolve/i }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Resolve merge conflicts' })
  await expect(dialog).toBeVisible()
  const heading = await dialog.getByRole('heading', { name: 'Choose which changes to keep' }).boundingBox()
  const close = await dialog.getByRole('button', { name: 'Close', exact: true }).boundingBox()
  expect(heading).not.toBeNull()
  expect(close).not.toBeNull()
  expect(close!.x).toBeGreaterThan(heading!.x + heading!.width)
  expect(Math.abs(close!.y - heading!.y)).toBeLessThan(32)
})
