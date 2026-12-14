import { expect, test } from '@playwright/test'
import { launchApp, waitForWorkspace } from './helpers'

test('marketplace finds an already-installed plugin and hides installed-only status', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('scriptor:workspace-chrome', JSON.stringify({ schemaVersion: 1, data: { inspectorCollapsed: false } })))
  await launchApp(page)
  await waitForWorkspace(page)
  await page.getByRole('tab', { name: 'Tools', exact: true }).click()
  const store = page.locator('.store-root')
  await store.getByRole('tab', { name: 'Browse plugins' }).click()
  await store.getByRole('searchbox', { name: 'Search plugins' }).fill('gmail')
  const browse = store.getByRole('tabpanel', { name: 'Browse plugins' })
  await expect(browse).toContainText('Gmail Manager')
  await expect(browse).toContainText('Already installed')
  await expect(store.locator('.store-banner')).toBeHidden()
  await expect(store.locator('.store-lint-summary')).toBeHidden()
})

test('last onboarding step has one primary action and no competing footer links at 200% zoom', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('scriptor:onboarding-complete', 'false'))
  await page.setViewportSize({ width: 375, height: 720 })
  await launchApp(page)
  const tour = page.getByRole('dialog', { name: 'Product tour' })
  await expect(tour).toBeVisible()
  await tour.getByRole('button', { name: 'Next' }).click()
  await tour.getByRole('button', { name: 'Next' }).click()
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  const footer = tour.locator('.onboarding-actions')
  await expect(footer.locator('button')).toHaveCount(3)
  await expect(footer.getByRole('button', { name: 'Finish' })).toBeVisible()
})

test('blocked preferences cannot prevent startup or trap the writer in onboarding', async ({ page }) => {
  await page.addInitScript(() => {
    const blocked = new Set(['scriptor:perf-hud', 'scriptor:onboarding-complete', 'scriptor.diagnostics.optIn', 'scriptor.ai.provider', 'scriptor.ai.endpoint', 'scriptor.ai.model'])
    const { getItem, setItem } = Storage.prototype
    Storage.prototype.getItem = function (key) {
      if (blocked.has(key)) throw new DOMException('Storage denied', 'SecurityError')
      return getItem.call(this, key)
    }
    Storage.prototype.setItem = function (key, value) {
      if (blocked.has(key)) throw new DOMException('No space', 'QuotaExceededError')
      setItem.call(this, key, value)
    }
  })
  await page.goto('/')
  const tour = page.getByRole('dialog', { name: 'Product tour' })
  await expect(tour).toBeVisible({ timeout: 8000 })
  await tour.getByRole('button', { name: 'Skip tour' }).click()
  await expect(tour).toBeHidden()
  await expect(page.getByRole('main', { name: 'Scriptor workspace' })).toBeVisible()
})

test('the workspace opens when the browser denies the storage getter itself', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('Storage denied', 'SecurityError') },
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Skip tour' }).click({ timeout: 8000 })
  await expect(page.getByRole('main', { name: 'Scriptor workspace' })).toBeVisible()
})
