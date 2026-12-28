import { test, expect } from '@playwright/test'
import { launchApp, openCommandPalette, runCommand } from './helpers'

test('publication review refreshes its Markdown inventory and never labels a failed load as zero notes', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('e2e:research', '1')
    sessionStorage.setItem('e2e:publishing-audit', '1')
  })
  await launchApp(page)
  await page.evaluate(() => {
    const bridge = (window as unknown as { __TAURI_INTERNALS__: {
      invoke(cmd: string, args: Record<string, unknown>): Promise<unknown>
    } }).__TAURI_INTERNALS__
    const invoke = bridge.invoke.bind(bridge)
    let revision = 0
    bridge.invoke = async (cmd, args) => {
      if (cmd !== 'vault_list_view_notes') return invoke(cmd, args)
      const filter = JSON.parse(String(args.filterJson))
      if (filter.all?.[0]?.op !== 'title contains' || filter.all[0].value !== '') throw new Error('Invalid view filter')
      if (++revision === 2) throw new Error('Note index unavailable')
      return [
        { path: 'Research Plan.md', title: 'Research Plan' },
        { path: 'references.bib', title: 'Bibliography' },
        { path: revision === 1 ? 'Earlier.md' : 'Latest.md', title: 'Draft' },
      ]
    }
  })
  await openCommandPalette(page)
  await runCommand(page, 'Publishing studio')
  const panel = page.getByRole('region', { name: 'Publishing studio', exact: true })
  await panel.getByLabel('Local site folder').fill('C:/reviewed-site')
  const review = panel.getByRole('button', { name: 'Review publication plan' })
  await review.click()
  await expect(panel.getByText('Earlier.md', { exact: true })).toBeVisible({ timeout: 5000 })
  await expect(panel.getByText('references.bib')).toHaveCount(0)
  const search = panel.getByLabel('Find a note')
  await search.fill('Research')
  await expect(panel.getByText('1 of 2 indexed notes')).toBeVisible()
  await search.clear()
  await review.click()
  await expect(panel.getByRole('alert')).toContainText('Note index unavailable')
  await expect(panel.getByRole('table')).toHaveCount(0)
  await review.click()
  await expect(panel.getByText('Latest.md', { exact: true })).toBeVisible()
  await expect(panel.getByText('Earlier.md', { exact: true })).toHaveCount(0)
})

test('a policy-excluded opted-in note can explicitly opt out without confusing eligibility with its field', async ({ page }) => {
  await page.addInitScript(() => { sessionStorage.setItem('e2e:research', '1'); sessionStorage.setItem('e2e:publishing-audit', '1') })
  await launchApp(page); await openCommandPalette(page); await runCommand(page, 'Publishing studio')
  const panel = page.getByRole('region', { name: 'Publishing studio', exact: true })
  await panel.getByLabel('Local site folder', { exact: true }).fill('C:/reviewed-site')
  await panel.getByRole('button', { name: 'Review publication plan', exact: true }).click()
  const row = panel.locator('tbody tr').filter({ hasText: 'Research Plan.md' })
  await expect(row).toContainText('Excluded by the current plan')
  await row.getByRole('button', { name: 'Opt out Research Plan.md', exact: true }).click()
  await expect(panel.getByRole('status').filter({ hasText: 'Note excluded from the next publication plan' })).toBeVisible()
  const mutations = await page.evaluate(() => (JSON.parse(sessionStorage.getItem('e2e:research-calls') ?? '[]') as Array<{cmd: string; payload: Record<string, unknown>}>).filter(call => call.cmd === 'vault_frontmatter_set'))
  expect(mutations).toHaveLength(1)
  expect(mutations[0].payload.field).toBe('publish')
  expect(mutations[0].payload.value).toBe('false')
  expect(mutations[0].payload.expectedVaultId).toBe('screenshot-vault')
  expect(mutations[0].payload.expectedContentHash).toBeTruthy()
})
