import { expect, test } from '@playwright/test'

import {
  appendEditorLine,
  E2E_SEARCH_MARKER,
  launchApp,
  openCommandPalette,
  runCommand,
  settleLayout,
  waitForSavedMarker,
  waitForWorkspace,
  WORKSPACE_CHROME_PREFS,
} from './helpers.ts'

test.describe('workspace flows', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((chromePrefs) => {
      window.localStorage.setItem('scriptor:app-theme', 'light')
      window.localStorage.setItem('scriptor:onboarding-complete', 'true')
      window.localStorage.setItem('scriptor:editor-mode', 'monaco')
      window.localStorage.setItem('scriptor:editor-theme', 'light')
      window.localStorage.setItem('scriptor:headless-engine', 'false')
      window.localStorage.setItem('scriptor:workspace-mode', 'writing')
      window.localStorage.setItem('scriptor:inspector-preset', 'balanced')
      window.localStorage.setItem('scriptor:split-preview', 'false')
      if (!window.localStorage.getItem('scriptor:workspace-chrome')) {
        window.localStorage.setItem('scriptor:workspace-chrome', JSON.stringify(chromePrefs))
      }
    }, WORKSPACE_CHROME_PREFS)
  })

  test('a note search with no matches can be cleared in one step', async ({ page }) => {
    await launchApp(page)
    const sidebar = page.locator('.vault-panel')
    const input = sidebar.getByRole('searchbox', { name: 'Search notes' })
    await input.fill('scriptor_nonexistent_note_query_8d68e493')
    await expect(sidebar.getByRole('button', { name: 'Clear search' })).toBeVisible()
    await expect(sidebar.locator('.vault-search-feedback .search-hint')).toContainText('No matching notes', { timeout: 15_000 })
    await sidebar.getByRole('button', { name: 'Clear search' }).click()
    await expect(input).toHaveValue('')
    await expect(sidebar.locator('.vault-search-feedback')).toHaveCount(0)
  })

  test('vault open shows skeleton rows while indexing', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:slow-vault', '1')
      // Keep the loading state observable until the test releases the native-open fixture.
      window.sessionStorage.setItem('e2e:hold-vault-open', '1')
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await expect(page.locator('.vault-skeleton-row').first()).toBeVisible({ timeout: 5_000 })
    await page.evaluate(() => {
      window.sessionStorage.removeItem('e2e:hold-vault-open')
      window.dispatchEvent(new Event('e2e:release-vault-open'))
    })
    await waitForWorkspace(page)
  })

  test('first-run onboarding can be skipped', async ({ page }) => {
    await page.addInitScript(() => {
      if (window.sessionStorage.getItem('e2e:onboarding-cleared') !== '1') {
        window.localStorage.removeItem('scriptor:onboarding-complete')
        window.sessionStorage.setItem('e2e:onboarding-cleared', '1')
      }
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    const tour = page.getByRole('dialog', { name: 'Product tour' })
    await expect(tour).toBeVisible()
    await expect(tour.getByRole('button', { name: 'Next' })).toBeFocused()
    await expect(tour.getByRole('progressbar')).toHaveAttribute('max', '3')
    await expect(tour.getByRole('button', { name: 'Close Your vault' })).toBeVisible()
    await tour.getByRole('button', { name: 'Skip tour' }).click()
    await expect(tour).toBeHidden()
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('dialog', { name: 'Product tour' })).toBeHidden()
  })

  test('first-run tour yields to Escape and does not reopen after dismissal', async ({ page }) => {
    await page.addInitScript(() => {
      // Init scripts run again on reload: clear completion only on first visit,
      // otherwise the test would falsely re-trigger onboarding every time.
      if (sessionStorage.getItem('e2e:onboarding-escape-cleared') !== '1') {
        localStorage.removeItem('scriptor:onboarding-complete')
        sessionStorage.setItem('e2e:onboarding-escape-cleared', '1')
      }
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    const tour = page.getByRole('dialog', { name: 'Product tour' })
    await expect(tour).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(tour).toBeHidden()
    await expect.poll(() => page.evaluate(() => localStorage.getItem('scriptor:onboarding-complete'))).toBe('true')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(tour).toBeHidden()
  })

  test('mobile command navigation remains usable without a duplicate search row', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await launchApp(page)
    await settleLayout(page)
    await expect(page.locator('header.topbar .command-search')).toBeHidden()
    const navigation = page.getByRole('navigation', { name: 'Mobile workspace navigation' })
    const command = navigation.getByRole('button', { name: 'Command', exact: true })
    await expect(command).toBeVisible()
    await navigation.getByRole('button', { name: 'More', exact: true }).click()
    await expect(page.getByRole('group', { name: 'More destinations' }).getByRole('button', { name: 'Command', exact: true })).toHaveCount(0)
    await command.click()
    await expect(page.locator('.command-palette-overlay')).toBeVisible()
  })

  test('mobile Vault and Inspector panes ignore collapsed desktop rail preferences', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await launchApp(page)
    await page.evaluate(() => {
      const raw = localStorage.getItem('scriptor:workspace-chrome')
      if (!raw) throw new Error('Expected workspace chrome preferences')
      const chrome = JSON.parse(raw)
      chrome.data.vaultSidebarCollapsed = true
      chrome.data.inspectorCollapsed = true
      localStorage.setItem('scriptor:workspace-chrome', JSON.stringify(chrome))
    })
    await page.reload({ waitUntil: 'domcontentloaded' })
    const workspace = page.locator('.workspace-grid')
    await expect(workspace).toHaveAttribute('data-vault-collapsed', 'true')
    await expect(workspace).toHaveAttribute('data-inspector-collapsed', 'true')
    const nav = page.getByRole('navigation', { name: 'Mobile workspace navigation' })
    await nav.getByRole('button', { name: 'Vault', exact: true }).click()
    const vault = page.getByRole('complementary', { name: 'Vault', exact: true })
    await expect(vault).toBeVisible()
    await expect(vault).toHaveCSS('opacity', '1')
    await expect(vault).toHaveCSS('pointer-events', 'auto')
    await nav.getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('group', { name: 'More destinations' })
      .getByRole('button', { name: 'Inspector', exact: true }).click()
    const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
    await expect(inspector).toBeVisible()
    await expect(inspector).toHaveCSS('opacity', '1')
    await expect(inspector).toHaveCSS('visibility', 'visible')
    await expect(inspector).toHaveCSS('pointer-events', 'auto')
    await expect(inspector.getByRole('tab', { name: 'Inspector', exact: true })).toBeVisible()
  })

  for (const locale of ['de', 'fa'] as const) {
    test(`mobile navigation is localized and accessible in ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 })
      await page.addInitScript(value => localStorage.setItem('scriptor:locale', value), locale)
      await launchApp(page)
      const navigation = page.getByRole('navigation', {
        name: locale === 'de' ? 'Mobile-Arbeitsbereich-Navigation' : 'پیمایش محیط کاری موبایل',
      })
      await expect(navigation).toBeVisible()
      const moreName = locale === 'de' ? 'Mehr' : 'بیشتر'
      const moreDestinations = locale === 'de' ? 'Weitere Bereiche' : 'بخش‌های بیشتر'
      const commandName = locale === 'de' ? 'Befehl' : 'فرمان'
      const command = navigation.getByRole('button', { name: commandName, exact: true })
      await expect(command).toBeVisible()
      await command.click()
      await expect(page.locator('.command-palette-overlay')).toBeVisible()
      await page.keyboard.press('Escape')
      await navigation.getByRole('button', { name: moreName, exact: true }).click()
      const menu = page.getByRole('group', { name: moreDestinations })
      await expect(menu.getByRole('button', { name: commandName, exact: true })).toHaveCount(0)
      await menu.getByRole('button', { name: locale === 'de' ? 'Plugins' : 'افزونه‌ها' }).click()
      await expect(navigation.getByRole('button', { name: moreName, exact: true }))
        .toHaveAttribute('aria-current', 'page')
    })
  }

  test('workspace session persists open tabs', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page)

    await page.evaluate(() => {
      window.localStorage.setItem(
        'e2e:open-tabs',
        JSON.stringify([
          { path: 'Research Plan.md', pinned: false },
          { path: 'Field Notes.md', pinned: false },
        ]),
      )
      window.localStorage.setItem('e2e:active-path', 'Research Plan.md')
    })
    await page.waitForFunction(() => {
      const tabs = window.localStorage.getItem('e2e:open-tabs')
      return tabs !== null
    }, { timeout: 5000 })

    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page)
    await expect(page.locator('.tabs-row .tab')).toHaveCount(2, { timeout: 10_000 })
  })

  test('high-contrast theme sets data-theme attribute', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:app-theme', 'high-contrast')
      window.localStorage.setItem('scriptor:onboarding-complete', 'true')
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'high-contrast')
  })

  test('note history panel lists revisions and restores', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page)

    await page.keyboard.press('Control+KeyK')
    const palette = page.getByRole('dialog', { name: 'Command palette' })
    await palette.getByRole('searchbox').fill('Note history')
    await palette.getByRole('option', { name: 'Note history timeline' }).click()

    const historyPanel = page.getByRole('dialog', { name: 'Note history' })
    await expect(historyPanel).toBeVisible()
    await expect(historyPanel.getByRole('list', { name: 'Saved revisions', exact: true }).getByRole('button', { name: /\b12 words\b/ })).toBeVisible()
    await expect(historyPanel.locator('.note-history-revision-markdown')).toContainText('Previous revision')

    const readEditorContent = () =>
      page.evaluate(() => {
        const editor = (window as Window & {
          __scriptorE2eEditor?: { getModel?: () => { getValue?: () => string } | null }
        }).__scriptorE2eEditor
        return editor?.getModel?.()?.getValue?.() ?? ''
      })
    const editorContentBeforeRestore = await readEditorContent()
    await historyPanel.getByRole('button', { name: 'Restore revision' }).click()
    const confirmation = historyPanel.getByRole('group', { name: 'Confirm revision restore' })
    await expect(confirmation).toBeVisible()
    await expect(historyPanel).toBeVisible()
    await expect.poll(readEditorContent).toBe(editorContentBeforeRestore)
    await confirmation.getByRole('button', { name: 'Restore revision' }).click()
    await expect(historyPanel).toBeHidden({ timeout: 10_000 })
    await expect.poll(readEditorContent, { timeout: 10_000 }).toBe('# Restored\n')
  })

  test('save note, search hit, and export HTML dry-run', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page)

    await appendEditorLine(page, E2E_SEARCH_MARKER)
    await waitForSavedMarker(page, E2E_SEARCH_MARKER)

    const searchInput = page.getByRole('searchbox', { name: 'Search notes' })
    await searchInput.fill(E2E_SEARCH_MARKER)

    const searchPanel = page.locator('#dock-panel-search')
    await expect(searchPanel).toBeVisible({ timeout: 10_000 })
    await expect(searchPanel.getByRole('button', { name: /Research Plan/ })).toBeVisible({ timeout: 10_000 })
    await expect(searchPanel).toContainText(E2E_SEARCH_MARKER)
    await expect(page.getByRole('tab', { name: /Search results\s+1/i })).toBeVisible()

    await page.locator('.workspace-mode-strip').getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Export & publish' })).toHaveCount(0)
    await openCommandPalette(page)
    await runCommand(page, 'Open publish center')
    const publishDialog = page.getByRole('dialog', { name: 'Export & publish' })
    await expect(publishDialog).toBeVisible()

    await publishDialog.getByRole('combobox', { name: 'Export format' }).selectOption('html-standalone')
    await publishDialog.getByRole('button', { name: 'Preview export' }).click()

    await expect(publishDialog.getByRole('heading', { name: 'Preflight preview' })).toBeVisible({
      timeout: 15_000,
    })
    await expect(publishDialog.locator('.publish-command-preview')).toContainText('pandoc', {
      ignoreCase: true,
    })
    await expect(publishDialog.locator('.publish-command-preview')).toContainText('Research Plan.md')
    await expect(publishDialog.getByText('Dry run complete')).toBeVisible()
  })

  test('performance HUD toggle shows metrics overlay', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page)

    await page.keyboard.press('Control+KeyK')
    const palette = page.getByRole('dialog', { name: 'Command palette' })
    await palette.getByRole('searchbox').fill('performance HUD')
    await palette.getByRole('option', { name: 'Show performance HUD' }).click()

    const hud = page.locator('.perf-hud-overlay')
    await expect(hud).toBeVisible()
    await expect(hud).toContainText('Vault open')
    await expect(hud).toContainText('Tabs')
  })

  test('insert footnote command adds reference marker', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page)

    await page.keyboard.press('Control+KeyK')
    const palette = page.getByRole('dialog', { name: 'Command palette' })
    await palette.getByRole('searchbox').fill('Insert footnote')
    await palette.getByRole('option', { name: 'Insert footnote reference' }).click()

    await expect(page.locator('.monaco-editor .view-lines')).toContainText('[^', { timeout: 10_000 })
  })

  test('handles invalid vault path gracefully', async ({ page }) => {
    const p = await launchApp(page)
    await settleLayout(p)
    const root = p.locator('#root')
    await expect(root).toBeVisible()
  })

  test('hash mismatch shows integrity warning', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:hash-mismatch', '1')
    })
    await launchApp(page)
    await waitForWorkspace(page)
    await appendEditorLine(page, 'Local edit that races an external disk change.')

    const banner = page.getByRole('alert').filter({ hasText: 'This note changed on disk' })
    await expect(banner).toBeVisible({ timeout: 15_000 })
    await expect(banner.getByRole('button', { name: 'Use disk version' })).toBeVisible()
    await expect(banner.getByRole('button', { name: 'Keep my changes' })).toBeVisible()
  })

  test('MAT-003: Recovery Center identifies only a current-note external conflict', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:hash-mismatch', '1')
    })
    await launchApp(page)
    await waitForWorkspace(page)
    await appendEditorLine(page, 'Local edit while the note also changes on disk.')
    await expect(page.getByRole('alert').filter({ hasText: 'This note changed on disk' }))
      .toBeVisible({ timeout: 15_000 })

    await page.locator('header.topbar').getByRole('button', { name: 'Settings' }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    const recovery = settings.locator('section.backup-recovery-tools')
      .filter({ hasText: 'Recovery Center · read-only' })
    const external = recovery.locator('li.backup-entry')
      .filter({ hasText: 'External file conflicts' })
    await expect(external).toContainText('available')
    await expect(external).toContainText('1 reported')
    await expect(external).toContainText('not a vault-wide')
    const openConflict = external.getByRole('button', { name: 'Show editor conflict warning' })
    await expect(openConflict).toBeVisible()
    await openConflict.click()
    await expect(settings).toHaveCount(0)
    await expect(page.getByRole('alert').filter({ hasText: 'This note changed on disk' })).toBeVisible()
  })

  test('reload from disk discards local edits after a hash mismatch', async ({ page }) => {
    const localMarker = 'Local edit to discard after external change.'
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:hash-mismatch', '1')
    })
    await launchApp(page)
    await waitForWorkspace(page)
    await appendEditorLine(page, localMarker)

    const banner = page.getByRole('alert').filter({ hasText: 'This note changed on disk' })
    await expect(banner).toBeVisible({ timeout: 15_000 })
    await banner.getByRole('button', { name: 'Use disk version' }).click()
    await expect(banner).toContainText('Your unsaved edits in Scriptor will be discarded.')
    await banner.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(banner).toBeVisible()
    await expect(page.locator('.monaco-editor .view-lines')).toContainText(localMarker)
    await banner.getByRole('button', { name: 'Use disk version' }).click()
    await banner.getByRole('button', { name: 'Discard my edits' }).click()

    await expect(banner).toBeHidden()
    await expect(page.locator('.monaco-editor .view-lines')).toContainText('External disk edit.')
    await expect(page.locator('.monaco-editor .view-lines')).not.toContainText(localMarker)
    await expect(page.getByLabel('Unsaved changes')).toHaveCount(0)
  })

  test('keep editing preserves local edits and allows the next save', async ({ page }) => {
    const localMarker = 'Local edit to preserve after external change.'
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:hash-mismatch', '1')
    })
    await launchApp(page)
    await waitForWorkspace(page)
    await appendEditorLine(page, localMarker)

    const banner = page.getByRole('alert').filter({ hasText: 'This note changed on disk' })
    await expect(banner).toBeVisible({ timeout: 15_000 })
    await banner.getByRole('button', { name: 'Keep my changes' }).click()
    await expect(banner).toContainText('they will overwrite changes made outside Scriptor')
    await banner.getByRole('button', { name: 'Overwrite disk changes' }).click()

    await expect(banner).toBeHidden()
    await expect(page.locator('.monaco-editor .view-lines')).toContainText(localMarker)
    await appendEditorLine(page, 'Follow-up edit triggers the overwrite save.')
    await waitForSavedMarker(page, localMarker)
    await expect(page.getByLabel('Unsaved changes')).toHaveCount(0)
  })

  test('corrupted session data falls back to defaults', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:workspace-chrome', 'INVALID_JSON{{{')
      window.localStorage.setItem('scriptor:onboarding-complete', 'true')
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page)
    const root = page.locator('#root')
    await expect(root).toBeVisible()
  })

  test('missing workspace chrome prefs use defaults', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.removeItem('scriptor:workspace-chrome')
      window.localStorage.setItem('scriptor:onboarding-complete', 'true')
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page)
    await expect(page.locator('#root')).toBeVisible()
  })

  test('workspace chrome sanitizes valid-envelope corruption and stale panel widths', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:onboarding-complete', 'true')
      window.localStorage.setItem('scriptor:vault-width', '-500')
      window.localStorage.setItem('scriptor:inspector-width', '9999')
      window.localStorage.setItem('scriptor:workspace-chrome', JSON.stringify({
        schemaVersion: 1,
        savedAt: new Date().toISOString(),
        data: {
          editorFontSize: -50,
          editorFontFamily: 'comic-sans',
          editorLineHeight: 99,
          editorPaddingPx: 0,
          previewMaxWidthCh: 999,
          editorSurfaceMode: 'triple',
          vaultWidth: -500,
          inspectorWidth: 9999,
          uiFontFamily: 'papyrus',
          uiDensity: 'microscopic',
          uiBorderRadius: 'chaos',
          glassBlur: 'infinite',
          topBarHiddenActions: ['graph', 'graph', '', 42, 'canvas'],
          topBarGroupOrder: ['actions', 'actions', 'unknown'],
          topBarHiddenGroups: ['history', 'history', 'unknown'],
          topBarGroupWidths: { history: 'wide', modes: 'giant', bogus: 'auto' },
          topBarActionRows: 7,
        },
      }))
    })

    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page)

    const grid = page.locator('.workspace-grid')
    await expect.poll(() => grid.evaluate((element) =>
      getComputedStyle(element).getPropertyValue('--vault-width').trim(),
    )).toBe('200px')
    await expect.poll(() => grid.evaluate((element) =>
      getComputedStyle(element).getPropertyValue('--inspector-width').trim(),
    )).toBe('800px')

    const stored = await expect.poll(() => page.evaluate(() => {
      const raw = window.localStorage.getItem('scriptor:workspace-chrome')
      return raw ? JSON.parse(raw).data : null
    })).not.toBeNull()

    const normalized = await page.evaluate(() =>
      JSON.parse(window.localStorage.getItem('scriptor:workspace-chrome') ?? '{}').data,
    )
    expect(normalized.editorFontSize).toBe(11)
    expect(normalized.editorLineHeight).toBe(2.4)
    expect(normalized.editorPaddingPx).toBe(4)
    expect(normalized.previewMaxWidthCh).toBe(120)
    expect(normalized.vaultWidth).toBe(200)
    expect(normalized.inspectorWidth).toBe(800)
    expect(normalized.editorSurfaceMode).toBe('source')
    expect(normalized.editorFontFamily).toBe('jetbrains-mono')
    expect(normalized.uiFontFamily).toBe('system')
    expect(normalized.uiDensity).toBe('comfortable')
    expect(normalized.uiBorderRadius).toBe('rounded')
    expect(normalized.glassBlur).toBe('glass')
    expect(normalized.topBarHiddenActions).toEqual(['graph', 'canvas'])
    expect(normalized.topBarHiddenActionsMigrationVersion).toBe(1)
    expect(normalized.topBarGroupOrder).toEqual(['actions', 'history', 'modes', 'command'])
    expect(normalized.topBarHiddenGroups).toEqual(['history'])
    expect(normalized.topBarGroupWidths).toEqual({ history: 'wide' })
    expect(normalized.topBarActionRows).toBe(1)
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem('scriptor:vault-width'))).toBeNull()
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem('scriptor:inspector-width'))).toBeNull()
    void stored
  })

  test('legacy Support visibility migrates once and then respects an intentional hide', async ({ page }) => {
    await page.addInitScript(() => {
      if (window.sessionStorage.getItem('e2e:support-migration-seeded') === '1') return
      window.sessionStorage.setItem('e2e:support-migration-seeded', '1')
      const raw = window.localStorage.getItem('scriptor:workspace-chrome')
      const envelope = raw ? JSON.parse(raw) : { schemaVersion: 1, savedAt: '2026-01-01T00:00:00.000Z', data: {} }
      envelope.data.topBarHiddenActions = ['workbench', 'publish', 'portal', 'graph', 'canvas', 'support', 'paletteStore']
      delete envelope.data.topBarHiddenActionsMigrationVersion
      window.localStorage.setItem('scriptor:workspace-chrome', JSON.stringify(envelope))
    })

    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page)

    const readChromePrefs = () => page.evaluate(() =>
      JSON.parse(window.localStorage.getItem('scriptor:workspace-chrome') ?? '{}').data,
    )
    await expect.poll(async () => (await readChromePrefs()).topBarHiddenActionsMigrationVersion).toBe(1)
    await expect.poll(async () => (await readChromePrefs()).topBarHiddenActions).not.toContain('support')

    await page.evaluate(() => {
      const raw = window.localStorage.getItem('scriptor:workspace-chrome')
      const envelope = raw ? JSON.parse(raw) : null
      if (!envelope) throw new Error('workspace chrome preferences were not saved')
      envelope.data.topBarHiddenActions = [...envelope.data.topBarHiddenActions, 'support']
      window.localStorage.setItem('scriptor:workspace-chrome', JSON.stringify(envelope))
    })

    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page)
    await expect.poll(async () => (await readChromePrefs()).topBarHiddenActions).toContain('support')
  })
})
