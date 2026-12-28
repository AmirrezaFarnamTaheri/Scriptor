import { expect, test, type Locator, type Page } from '@playwright/test'

import { appendEditorLine, openCommandPalette, runCommand, settleLayout, waitForWorkspace, WORKSPACE_CHROME_PREFS } from './helpers.ts'

const WRITING_EDITOR_PANEL = '.editor-panel[data-help-topic="editor"]'

const RESOURCE_INVENTORY_FIXTURE = {
  generatedAtMs: 1786200000000,
  fingerprint: 'e2e-resource-inventory',
  targets: [
    {
      id: 'codex',
      label: 'Codex CLI',
      kind: 'cli',
      supportLevel: 'native',
      status: 'confirmed',
      evidence: [
        {
          kind: 'config_root',
          path: 'C:/Users/e2e/.codex/skills',
          exists: true,
          resourceCount: 1,
        },
      ],
      installations: [
        {
          id: 'codex-installation',
          identityKind: 'executable',
          path: 'C:/Tools/codex.exe',
          version: '1.0.0-e2e',
          sha256: 'codex-e2e-sha256',
        },
      ],
      resourceRoots: ['C:/Users/e2e/.codex/skills'],
    },
  ],
  resources: [
    {
      id: 'skill-codex-visual-review',
      logicalId: 'skill:visual-review',
      name: 'visual-review',
      kind: 'skill',
      targetId: 'codex',
      scope: 'user',
      path: 'C:/Users/e2e/.codex/skills/visual-review',
      manifestPath: 'C:/Users/e2e/.codex/skills/visual-review/SKILL.md',
      contentHash: '0123456789abcdef0123456789abcdef',
      managed: true,
      symlinked: false,
      valid: true,
      issues: [],
    },
  ],
  duplicates: [],
}

async function waitForEditorReady(page: Page) {
  await expect(page.locator('.workspace-writing-leaf').getByRole('tab', { name: 'Research Plan', selected: true })).toBeVisible({
    timeout: 30_000,
  })
  const editor = page.locator('.monaco-editor .view-lines')
  await expect(editor).toBeVisible({ timeout: 45_000 })
  await expect(editor).toContainText('Research Plan', { timeout: 45_000 })
  await settleLayout(page)
}

async function waitForInspectorReady(page: Page) {
  const inspector = page.locator('.inspector-panel')
  await expect(inspector).toBeVisible({ timeout: 45_000 })
  await expect(inspector.locator('.widget-action').first()).toBeVisible({ timeout: 45_000 })
  await expect(inspector.locator('.metric-grid')).toContainText('2', { timeout: 30_000 })
  await settleLayout(page)
}

async function waitForVisualWorkspace(page: Page) {
  await waitForWorkspace(page)
  await waitForInspectorReady(page)
  // The progress chip is transient responsive chrome, not workspace identity.
  // Editor + inspector hydration are the durable visual-readiness contract.
  await expect(page.locator('.status-strip')).toBeAttached({ timeout: 45_000 })
  await waitForActiveSplitPreview(page)
  await settleLayout(page)
}

async function waitForPreviewReady(page: Page) {
  const visual = page.locator('.editable-preview-editor .cm-content').first()
  const rendered = page.getByRole('article', { name: 'Markdown preview' }).first()
  await expect.poll(async () => {
    if (await visual.isVisible().catch(() => false)) {
      return (await visual.textContent())?.includes('Research Plan') ?? false
    }
    if (await rendered.isVisible().catch(() => false)) {
      return (await rendered.textContent())?.includes('Research Plan') ?? false
    }
    return false
  }, { timeout: 30_000 }).toBe(true)
  await expect(page.locator('.preview-error')).toHaveCount(0)
  await settleLayout(page)
}

async function waitForActiveSplitPreview(page: Page) {
  const splitPreview = page.locator('aside[aria-label="Split Markdown preview"]')
  if (await splitPreview.isVisible()) await waitForPreviewReady(page)
}

async function expectNoAmbientHelp(page: Page) {
  await expect(page.locator('.help-affordance, .help-trigger, .help-invitation')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'New here? Guide', exact: true })).toHaveCount(0)
}

async function captureVisual(page: Page, name: string) {
  await settleLayout(page)
  await expectNoAmbientHelp(page)
  await page.screenshot({
    path: test.info().outputPath(name),
    fullPage: false,
    animations: 'disabled',
    caret: 'hide',
  })
}

async function captureElement(page: Page, locator: Locator, name: string) {
  await settleLayout(page)
  await expectNoAmbientHelp(page)
  await expect.poll(async () => {
    const [box, viewport] = await Promise.all([
      locator.boundingBox(),
      Promise.resolve(page.viewportSize()),
    ])
    if (!box || !viewport) return false
    return box.x >= -1
      && box.y >= -1
      && box.x + box.width <= viewport.width + 1
      && box.y + box.height <= viewport.height + 1
  }, { message: `${name} must represent one fully visible viewport state` }).toBe(true)
  await locator.screenshot({
    path: test.info().outputPath(name),
    animations: 'disabled',
    caret: 'hide',
  })
}

async function expectNoHorizontalOverflow(page: Page) {
  const width = await page.evaluate(() => document.documentElement.clientWidth)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
}

async function expectDirectChildrenBounded(locator: Locator) {
  await expect.poll(
    () => locator.evaluate((root) => {
      const rootRect = root.getBoundingClientRect()
      return Array.from(root.children)
        .filter((child) => {
          const rect = child.getBoundingClientRect()
          const style = getComputedStyle(child)
          return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden'
        })
        .every((child) => {
          const rect = child.getBoundingClientRect()
          return rect.left >= rootRect.left - 1 && rect.right <= rootRect.right + 1
        })
    }),
    { timeout: 10_000 },
  ).toBe(true)
}

async function openVisualWorkspace(page: Page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await waitForVisualWorkspace(page)
}

async function expectFullyInViewport(page: Page, selector: string) {
  await expect.poll(
    () => page.locator(selector).evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return rect.top >= -1 && rect.left >= -1 && rect.bottom <= window.innerHeight + 1 && rect.right <= window.innerWidth + 1
    }),
    { timeout: 10_000 },
  ).toBe(true)
}

async function openMobileWorkspace(page: Page, width = 390, height = 844) {
  await page.setViewportSize({ width, height })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await waitForEditorReady(page)
  await waitForActiveSplitPreview(page)
  const nav = page.locator('nav.mobile-workspace-nav')
  await expect(nav).toBeVisible()
  await expect(nav).toBeInViewport()
  await expectFullyInViewport(page, 'nav.mobile-workspace-nav')
}

async function installResourceInventoryFixture(page: Page, fixture = RESOURCE_INVENTORY_FIXTURE) {
  await page.evaluate((inventory) => {
    const internals = (window as Window & {
      __TAURI_INTERNALS__?: {
        invoke?: (command: string, payload?: unknown, options?: unknown) => Promise<unknown>
      }
    }).__TAURI_INTERNALS__
    if (!internals?.invoke) throw new Error('E2E Tauri invoke bridge is unavailable')

    const originalInvoke = internals.invoke.bind(internals)
    internals.invoke = async (command, payload, options) => {
      if (command === 'resource_inventory') return inventory
      return originalInvoke(command, payload, options)
    }
  }, fixture)
}

test.describe('visual review states', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((chromePrefs) => {
      const setDefault = (key: string, value: string) => {
        if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value)
      }
      setDefault('scriptor:app-theme', 'light')
      setDefault('scriptor:onboarding-complete', 'true')
      setDefault('scriptor:help-guides:v1', JSON.stringify({
        version: 1,
        progress: Object.fromEntries([
          'workbench', 'graph', 'canvas', 'tasks', 'kanban', 'reader',
          'export', 'plugins', 'modules', 'integrations', 'gmail', 'mcp',
          'custom-theme', 'resource-sync',
        ].map((id) => [id, { step: 0, completed: false, introduced: true }])),
      }))
      setDefault('scriptor:editor-mode', 'monaco')
      setDefault('scriptor:headless-engine', 'false')
      setDefault('scriptor:workspace-mode', 'writing')
      setDefault('scriptor:mobile-pane', 'editor')
      setDefault('scriptor:inspector-preset', 'balanced')
      setDefault('scriptor:split-preview', 'false')
      // Baselines capture the full status dock; the app default is collapsed.
      setDefault('scriptor:status-dock-collapsed', 'false')
      setDefault('scriptor:workspace-chrome', JSON.stringify(chromePrefs))
    }, WORKSPACE_CHROME_PREFS)
  })

  test('empty workspace startup evidence', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:no-auto-open', '1')
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })

    const workspace = page.getByRole('main', { name: 'Scriptor workspace' })
    await expect(workspace).toBeVisible()
    await expect(page.getByText('Open your writing workspace', { exact: true })).toBeVisible()
    await expect(page.locator('.editor-empty-card small, .inspector-panel .empty-state-desc')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Open vault', exact: true })).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Vault', exact: true }).getByRole('button', { name: 'Open vault folder', exact: true })).toHaveCount(0)
    await expect(page.locator('.inspector-panel')).toContainText('Open a vault to inspect notes')
    await expect(page.locator('.inspector-panel')).not.toContainText('Export formats')
    await expect(page.locator('.monaco-editor, .cm-editor, article[aria-label="Markdown preview"]')).toHaveCount(0)
    await expectNoHorizontalOverflow(page)

    await captureVisual(page, 'visual-empty-workspace.png')
  })

  test('dark workspace with split preview', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:app-theme', 'dark')
    })
    await openVisualWorkspace(page)
    await page.locator('.editor-toolbar').getByRole('button', { name: 'Split', exact: true }).click()
    await waitForPreviewReady(page)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect
      .poll(() =>
        page.locator('.monaco-editor').evaluate((element) => getComputedStyle(element).backgroundColor),
      )
      .toBe('rgb(15, 23, 42)')

    // VIS-022: the active 11px workspace mode label must use the readable
    // theme ink, not a palette accent that can drop below 4.5:1 on dark chrome.
    // The tinted active background remains a separate non-color selection cue.
    const modeColors = await page.locator('header.topbar .workspace-mode.active').evaluate((element) => ({
      selected: getComputedStyle(element).color,
      heading: getComputedStyle(document.querySelector('header.topbar .brand')!).color,
    }))
    expect(modeColors.selected).toBe(modeColors.heading)
    await captureVisual(page, 'visual-editor-split-dark.png')
  })

  for (const [menuName, imageName] of [
    ['Typography', 'visual-typography-popover.png'],
    ['Insert', 'visual-insert-popover.png'],
  ] as const) {
    test(`${menuName} toolbar popover`, async ({ page }) => {
      await openVisualWorkspace(page)
      const trigger = page.locator('.editor-toolbar').getByRole('button', { name: menuName, exact: true })
      await trigger.focus()
      await page.keyboard.press('ArrowDown')

      const menu = page.getByRole('menu', { name: new RegExp(menuName, 'i') })
      await expect(menu).toBeVisible()
      await expect(menu).toHaveAttribute('data-positioned', 'true')
      await expect(menu.getByRole('menuitem').first()).toBeFocused()
      await captureElement(page, menu, imageName)
    })
  }

  test('editor toolbar customization evidence', async ({ page }) => {
    await openVisualWorkspace(page)

    const trigger = page.locator('.editor-toolbar .customize-trigger')
    await expect(trigger).toBeVisible()
    await trigger.click()

    const dialog = page.getByRole('dialog', { name: /Customize toolbar/i })
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.toolbar-customizer-list .toolbar-customize-row')).not.toHaveCount(0)
    await expect.poll(() => dialog.evaluate((element) => {
      const background = getComputedStyle(element).backgroundColor
      const match = background.match(/^rgba\\([^,]+,[^,]+,[^,]+,\\s*([\\d.]+)\\)$/)
      return match ? Number(match[1]) >= 0.99 : background !== 'transparent'
    })).toBe(true)
    await settleLayout(page)
    await expectNoHorizontalOverflow(page)
    await captureElement(page, dialog, 'visual-editor-toolbar-customizer.png')
  })

  test('frontmatter inspector evidence', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:frontmatter-populated', '1')
    })
    await openVisualWorkspace(page)
    await page.getByRole('button', { name: 'Tools', exact: true }).click()
    await page.getByRole('menuitem', { name: /Frontmatter/i }).click()

    const frontmatter = page.getByRole('dialog', { name: 'Frontmatter', exact: true })
    await expect(frontmatter).toBeVisible()
    await expect(frontmatter.getByRole('heading', { name: 'Frontmatter', exact: true })).toBeVisible()
    await expect(frontmatter.getByLabel('project', { exact: true })).toHaveValue('Scriptor research')
    await expect(frontmatter.getByLabel('status', { exact: true })).toHaveValue('active')
    await expect(frontmatter.getByLabel('tags', { exact: true })).toHaveValue('research, methods')
    await expect(frontmatter.locator('.frontmatter-fields > li')).toHaveCount(3)
    await expect(frontmatter.locator(':scope > header')).toHaveCSS('display', 'flex')
    await expect.poll(() => frontmatter.evaluate((element) => {
      const style = getComputedStyle(element)
      const rect = element.getBoundingClientRect()
      const match = style.backgroundColor.match(/^rgba\\([^,]+,[^,]+,[^,]+,\\s*([\\d.]+)\\)$/)
      const opaque = match ? Number(match[1]) >= 0.99 : style.backgroundColor !== 'transparent'
      return style.display === 'grid'
        && opaque
        && rect.width >= 320
        && rect.width <= 720
    })).toBe(true)
    await settleLayout(page)
    await expectNoHorizontalOverflow(page)
    await captureElement(page, frontmatter, 'visual-frontmatter.png')
  })

  test('MCP sharing and sync inventory', async ({ page }) => {
    await openVisualWorkspace(page)
    await installResourceInventoryFixture(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open MCP panel')
    const mcpPanel = page.locator('.mcp-panel')
    await expect(mcpPanel).toBeVisible()
    await mcpPanel.getByRole('tab', { name: 'Sharing & sync' }).click()

    const sharing = mcpPanel.getByRole('region', { name: 'Sharing and sync' })
    await expect(sharing).toBeVisible()
    await expect(sharing.getByRole('heading', { name: 'Sharing and sync' })).toBeVisible()
    await expect(sharing).toContainText('Codex CLI')
    await expect(sharing).toContainText('visual-review')
    await expect(sharing.getByRole('heading', { name: 'Compare duplicates' })).toHaveCount(0)
    const destination = sharing.getByRole('checkbox', { name: 'Sync Codex CLI' })
    await expect(destination).not.toBeChecked()
    await sharing.getByRole('button', { name: 'Select compatible apps' }).click()
    await expect(destination).toBeChecked()
    await sharing.getByRole('button', { name: 'Clear selection' }).click()
    await expect(destination).not.toBeChecked()
    await expect(sharing.getByRole('region', { name: 'Synchronization plan' })).toHaveCount(0)
    await settleLayout(page)
    await expectFullyInViewport(page, '.mcp-panel')
    await expectDirectChildrenBounded(mcpPanel.locator('.unified-panel-body'))
    await expectNoHorizontalOverflow(page)

    // Capture the whole viewport for docked companions. Locator screenshots can
    // crop the flush viewport edge even when the fixed panel itself is in bounds.
    await captureVisual(page, 'visual-mcp-sharing-inventory.png')

    // The table is the highest intrinsic-width region in this flow. Exercise it
    // directly so a future column/string change cannot widen the entire dock
    // while the top-of-panel screenshot still looks healthy.
    // Match the exact section heading. "Verified apps were found on this device"
    // appears in the preceding section, so substring filtering selects the
    // wrong section and times out when looking for its nonexistent table.
    const installedSection = sharing.locator('.resource-sync-section').filter({
      has: page.getByRole('heading', { name: 'Found on this device', exact: true }),
    })
    await expect(installedSection).toHaveCount(1)
    const tableWrap = installedSection.locator('.resource-table-wrap')
    await expect(installedSection).toBeVisible()
    await tableWrap.scrollIntoViewIfNeeded()
    await expect(tableWrap).toBeVisible()
    await expectDirectChildrenBounded(installedSection)
    await expect.poll(() => tableWrap.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      const panel = element.closest('.mcp-panel')?.getBoundingClientRect()
      return Boolean(panel) && rect.left >= panel.left - 1 && rect.right <= panel.right + 1
    })).toBe(true)
    // The managed badge must fit the visible inventory card even in a narrow MCP rail.
    const managedBadge = installedSection.locator('.resource-table td:nth-child(3) .resource-badge.managed')
    await expect(managedBadge).toBeVisible()
    await expect.poll(() => managedBadge.evaluate((badge) => {
      const rect = badge.getBoundingClientRect()
      const wrap = badge.closest('.resource-table-wrap')?.getBoundingClientRect()
      return Boolean(wrap) && rect.left >= wrap!.left - 1 && rect.right <= wrap!.right + 1
    })).toBe(true)
    // At a narrow companion width the inventory becomes stacked readable cards;
    // the status badge and source control remain visible without side scrolling.
    await expect.poll(() => tableWrap.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await expectNoHorizontalOverflow(page)
    await installedSection.evaluate(section => section.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await captureElement(page, installedSection, 'visual-mcp-sharing-table.png')
  })

  test('shared-item search finds the correct source and can recover from zero results', async ({ page }) => {
    await openVisualWorkspace(page)
    const second = {
      ...RESOURCE_INVENTORY_FIXTURE.resources[0],
      id: 'skill-codex-readme',
      logicalId: 'skill:readme',
      name: 'readme-helper',
      path: 'C:/Users/e2e/.codex/skills/readme-helper',
    }
    await installResourceInventoryFixture(page, {
      ...RESOURCE_INVENTORY_FIXTURE,
      resources: [...RESOURCE_INVENTORY_FIXTURE.resources, second],
    })
    await openCommandPalette(page)
    await runCommand(page, 'Open MCP panel')
    const panel = page.locator('.mcp-panel')
    await panel.getByRole('tab', { name: 'Sharing & sync' }).click()
    const sharing = panel.getByRole('region', { name: 'Sharing and sync' })
    const section = sharing.locator('.resource-sync-section').filter({
      has: page.getByRole('heading', { name: 'Found on this device', exact: true }),
    })
    const search = section.getByRole('searchbox', { name: 'Find shared items', exact: true })
    await expect(search).toBeVisible()
    const rows = section.locator('.resource-table tbody tr')
    await expect(rows).toHaveCount(2)
    await search.fill('README')
    await expect(rows).toHaveCount(1)
    await expect(rows.first()).toContainText('readme-helper')
    await search.fill('missing-copy-123')
    await expect(section.getByRole('status')).toContainText('No shared items match')
    await expect(rows).toHaveCount(0)
    await section.getByRole('button', { name: 'Clear search' }).click()
    await expect(search).toHaveValue('')
    await expect(rows).toHaveCount(2)
  })

  test('editor recovery fallback', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:editor-render-failure', '1')
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('main', { name: 'Scriptor workspace' })).toBeVisible()

    const fallback = page.getByRole('alert').filter({ hasText: 'The editor could not be displayed' })
    await expect(fallback).toBeVisible({ timeout: 45_000 })
    await expect(fallback.getByRole('button', { name: 'Switch to CodeMirror' })).toBeFocused()
    await captureElement(page, fallback.locator(':scope > div'), 'visual-editor-recovery.png')
  })

  test('compact mobile editor pane', async ({ page }) => {
    await openMobileWorkspace(page)
    const nav = page.getByRole('navigation', { name: 'Mobile workspace navigation' })
    await expect(nav.getByRole('button', { name: 'Write' })).toHaveAttribute('aria-current', 'page')
    await expect(page.locator(WRITING_EDITOR_PANEL)).toBeInViewport()
    const mobileOverflow = page.locator('.editor-primary-formatting .tools-trigger')
    await expect(mobileOverflow).toBeInViewport({ ratio: 1 })
    await expect(mobileOverflow.locator('.toolbar-menu-trigger-label')).toBeVisible()
    await mobileOverflow.click()
    await expect(page.getByRole('menuitem', { name: /Customize/i })).toBeVisible()
    await page.keyboard.press('Escape')

    await captureVisual(page, 'visual-mobile-editor-390.png')
  })

  test('graph-disabled recovery evidence', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:disable-graph-plugin', '1')
    })
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open graph')

    const graph = page.getByRole('dialog', { name: 'Knowledge graph', exact: true })
    await expect(graph).toBeVisible()
    const disabled = graph.locator('.graph-disabled-state')
    await expect(disabled).toBeVisible()
    await expect(disabled.getByRole('button', { name: /Enable graph/i })).toBeVisible()
    await expect(disabled.getByRole('button', { name: /Cancel/i })).toBeVisible()
    await expect.poll(() => graph.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return rect.left >= 0
        && rect.top >= 0
        && rect.right <= window.innerWidth
        && rect.bottom <= window.innerHeight
        && element.scrollWidth <= element.clientWidth + 1
    })).toBe(true)
    await captureElement(page, graph, 'visual-graph-disabled-recovery.png')
  })

  test('dense graph canvas evidence', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:dense-graph', '1')
    })
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open graph')

    const graph = page.getByRole('dialog', { name: 'Knowledge graph' })
    await expect(graph).toBeVisible()
    await expect(graph.locator('.graph-header')).toContainText('120 nodes')
    // The dense graph must expose named, clickable immediate neighbors without
    // requiring users to hover or guess which dot represents which note.
    const neighbors = graph.getByRole('group', { name: 'Connected notes' })
    await expect(neighbors).toBeVisible()
    for (const label of ['Topic 002', 'Topic 018', 'Topic 120']) {
      await expect(neighbors.getByRole('button', { name: label, exact: true })).toBeVisible()
    }
    // The bitmap has a real alternative: all inbound/outbound edges of the
    // focused note, in authored direction. The disclosure starts collapsed so
    // large graphs retain their drawing area.
    const relations = graph.locator('.graph-directed-relationships')
    await expect(relations).toBeVisible()
    await expect(relations).not.toHaveAttribute('open', '')
    await relations.locator('summary').click()
    await expect(relations.locator('li').first()).toBeVisible()
    await expect(relations.locator('.graph-relationship-direction').first()).toContainText('→')
    await relations.locator('summary').click()

    const allLinks = graph.getByRole('button', { name: 'Show all links', exact: true })
    const focusedHint = graph.locator('.graph-focus-hint')
    const view = graph.getByRole('combobox', { name: 'View' })
    // VIS-020: the focused canvas deliberately displays first-degree links
    // even when the backend query includes two steps. The selected View label
    // must describe what is visibly drawn rather than imply two drawn hops.
    await expect(view.locator('option:checked')).toHaveText('Connected notes')
    await expect(focusedHint).toContainText('Showing direct connections only')
    await expect(allLinks).toHaveAttribute('aria-pressed', 'true')
    await allLinks.click()
    await expect(focusedHint).toBeHidden()
    await expect(view.locator('option:checked')).toHaveText('Nearby notes (2 steps)')
    const focusLinks = graph.getByRole('button', { name: 'Highlight connected links', exact: true })
    await expect(focusLinks).toHaveAttribute('aria-pressed', 'false')
    await focusLinks.click()
    await expect(view.locator('option:checked')).toHaveText('Connected notes')
    await expect(allLinks).toHaveAttribute('aria-pressed', 'true')
    const stage = graph.locator('.graph-stage')
    const canvas = graph.locator('.graph-canvas-accessible-shell canvas')
    await expect(stage).toBeVisible()
    await expect(canvas).toBeVisible({ timeout: 15_000 })
    await expect(canvas).toHaveAttribute('aria-label', /120 notes and 160 links/)
    await expect(canvas).toHaveAttribute('aria-label', /Connected notes: 3/)
    // The root of a focused graph must be visually prominent at the actual
    // center of the bitmap. The old 120-node clustering put the focus at the
    // lower left; testing only canvas dimensions would have missed this.
    await expect.poll(() => canvas.evaluate((element) => {
      const bitmap = element as HTMLCanvasElement
      const ctx = bitmap.getContext('2d')
      if (!ctx) return false
      const center = ctx.getImageData(Math.floor(bitmap.width / 2), Math.floor(bitmap.height / 2), 1, 1).data
      const corner = ctx.getImageData(8, 8, 1, 1).data
      return Math.hypot(center[0] - corner[0], center[1] - corner[1], center[2] - corner[2]) > 80
    })).toBe(true)
    const geometry = await stage.evaluate((element) => {
      const canvas = element.querySelector('canvas')
      if (!canvas) return null
      const stageRect = element.getBoundingClientRect()
      const canvasRect = canvas.getBoundingClientRect()
      return {
        stageWidth: stageRect.width,
        stageHeight: stageRect.height,
        canvasWidth: canvasRect.width,
        canvasHeight: canvasRect.height,
      }
    })
    expect(geometry).not.toBeNull()
    expect(geometry?.stageWidth ?? 0).toBeGreaterThan(900)
    expect(geometry?.stageHeight ?? 0).toBeGreaterThan(360)
    expect(Math.abs((geometry?.canvasWidth ?? 0) - (geometry?.stageWidth ?? 0))).toBeLessThanOrEqual(2)
    expect(Math.abs((geometry?.canvasHeight ?? 0) - (geometry?.stageHeight ?? 0))).toBeLessThanOrEqual(2)
    await expectNoHorizontalOverflow(page)
    await captureElement(page, graph, 'visual-graph-dense-120.png')
  })

  test('populated canvas board', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:canvas-populated', '1')
    })
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open canvas')

    const canvas = page.getByRole('dialog', { name: 'Canvas board' })
    await expect(canvas).toBeVisible({ timeout: 15_000 })
    await expect(canvas.locator('.canvas-block')).toHaveCount(5)
    await expect(canvas.locator('.canvas-header')).toContainText('5 blocks')
    await expect(canvas.locator('.canvas-footer')).toContainText('Loaded Research board.')

    const stage = canvas.locator('.canvas-stage')
    const stageSvg = canvas.locator('.canvas-svg')
    await expect(stageSvg.locator(':scope > rect')).toHaveCount(0)
    await expect.poll(() => stageSvg.evaluate((element) => getComputedStyle(element).backgroundColor !== 'rgba(0, 0, 0, 0)')).toBe(true)
    await settleLayout(page)
    const [stageBox, svgBox] = await Promise.all([stage.boundingBox(), stageSvg.boundingBox()])
    expect(stageBox).not.toBeNull()
    expect(svgBox).not.toBeNull()
    expect((stageBox?.height ?? 0) - (svgBox?.height ?? 0)).toBeLessThanOrEqual(96)

    // VIS-019: a loaded board must not lose the bottom cards behind the
    // viewport edge. The source scene is tight without padding, so this
    // assertion fails on the old viewBox even though 5 SVG groups exist.
    const margins = await stageSvg.evaluate((element) => {
      const frame = element.getBoundingClientRect()
      const cards = Array.from(element.querySelectorAll<SVGGElement>('.canvas-block'))
      return cards.map((card) => {
        const rect = card.getBoundingClientRect()
        return { top: rect.top - frame.top, bottom: frame.bottom - rect.bottom }
      })
    })
    expect(margins).toHaveLength(5)
    for (const margin of margins) {
      expect(margin.top, 'card top must be visible with a frame margin').toBeGreaterThanOrEqual(12)
      expect(margin.bottom, 'card bottom must not meet the stage boundary').toBeGreaterThanOrEqual(12)
    }
    await captureElement(page, canvas, 'visual-canvas-populated.png')
  })

  test('populated knowledge workbench triage', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:knowledge-repair-notes', '1')
    })
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Explore notes')

    const workbench = page.getByRole('dialog', { name: 'Explore notes' })
    await expect(workbench).toBeVisible()
    const orphanTab = workbench.getByRole('tab', { name: /No incoming links \(3\)/ })
    await orphanTab.click()
    const rows = workbench.locator('.virtual-knowledge-list > li')
    await expect(rows).toHaveCount(3)
    await expect(
      workbench.getByText('Field Notes with an intentionally long title for zoom coverage', { exact: true }),
    ).toBeVisible()

    await workbench.getByRole('button', { name: /Review 3 notes/ }).click()
    await expect(workbench.getByText(/Reviewing 1 of 3/)).toBeVisible()
    await settleLayout(page)

    await expect(rows).toHaveText([/in 0\b/, /in 0\b/, /in 0\b/])
    await captureElement(page, workbench, 'visual-knowledge-triage-populated.png')
    await workbench.getByRole('tab', { name: /No outgoing links/ }).click()
    await expect(rows).toHaveText([/out 0\b/])
  })

  test('a returning writer keeps diagnostics dock collapsed until requested', async ({ page }) => {
    // The broad screenshot baseline intentionally opens the dock. Verify the
    // real clean default separately so VIS-021 is not judged from test-only chrome.
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:status-dock-collapsed', 'true')
    })
    await openVisualWorkspace(page)
    const footer = page.locator('.status-strip')
    await expect(footer).toHaveClass(/is-dock-collapsed/)
    await expect(page.locator('#status-dock-chrome')).toHaveCount(0)
    await expect(footer.locator('.jobs-button')).toBeVisible()
    await expect(footer.locator('.dock-chrome-toggle')).toHaveAttribute('aria-expanded', 'false')
    await captureVisual(page, 'visual-workspace-compact-default.png')

    await footer.locator('.jobs-button').click()
    await expect(page.locator('#status-dock-chrome')).toBeVisible()
    await expect(footer.locator('.dock-chrome-toggle')).toHaveAttribute('aria-expanded', 'true')
    await footer.locator('.dock-chrome-toggle').click()
    await expect(page.locator('#status-dock-chrome')).toHaveCount(0)
    await expect(footer.locator('.jobs-button')).toBeVisible()
  })

  test('Help stays centralized while F1 remains contextual', async ({ page }) => {
    await openVisualWorkspace(page)
    await expect(page.locator('.help-affordance, .help-trigger, .help-invitation')).toHaveCount(0)
    await expect(page.locator('header.topbar').getByRole('button', { name: 'Help & guides', exact: true })).toBeVisible()
    await captureVisual(page, 'visual-workspace-default.png')

    await openCommandPalette(page)
    await runCommand(page, 'Open MCP panel')
    const mcp = page.locator('.mcp-panel')
    await expect(mcp).toBeVisible()
    await expect(mcp.locator('.help-affordance, .help-trigger, .help-invitation')).toHaveCount(0)
    await mcp.getByRole('tab', { name: 'Audit', exact: true }).focus()
    await page.keyboard.press('F1')

    const help = page.getByRole('dialog', { name: 'Help & guides', exact: true })
    await expect(help).toBeVisible()
    await expect(help.getByRole('heading', { name: 'MCP automation modes and tools', exact: true })).toBeVisible()
    await expect(help.locator('.help-center-body')).toHaveCSS('display', 'grid')
    await expect(help.locator('.help-browser nav')).toHaveCSS('overflow-y', 'auto')
    await expect.poll(() => help.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    const idleBrowseCount = await help.locator('.help-browser nav li').count()
    expect(idleBrowseCount).toBeGreaterThan(1)
    expect(idleBrowseCount).toBeLessThanOrEqual(10)
    await expect(help).not.toContainText('Matching guides: 78')
    await settleLayout(page)
    await captureElement(page, help, 'visual-help-mcp-guide.png')
  })

  test('high-contrast workspace evidence', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:app-theme', 'high-contrast')
    })
    await openVisualWorkspace(page)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'high-contrast')
    await expectNoHorizontalOverflow(page)
    await expect(page.locator(WRITING_EDITOR_PANEL)).toBeVisible()
    await expect(page.locator('.inspector-panel')).toBeVisible()
    await captureVisual(page, 'visual-workspace-high-contrast.png')
  })

  test('direct Help answers evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.locator('header.topbar').getByRole('button', { name: 'Help & guides', exact: true }).click()
    const help = page.getByRole('dialog', { name: 'Help & guides', exact: true })
    await help.getByRole('searchbox').fill('Does a layout preset change my note?')
    await expect(help.getByRole('heading', { name: 'Quick answers' })).toBeVisible()
    await expect(help.getByText('It changes workspace presentation settings, not Markdown content.', { exact: false })).toBeVisible()
    await captureElement(page, help, 'visual-help-direct-answers.png')
  })

  test('first-open graph guidance evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.evaluate(() => window.localStorage.setItem('scriptor:help-guides:v1', JSON.stringify({ version: 1, progress: {} })))
    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitForVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open graph')
    await expect(page.getByRole('dialog', { name: 'Knowledge graph', exact: true })
      .getByRole('region', { name: 'Graph search and connected notes', exact: true })).toBeVisible()
    const invitation = page.locator('.help-invitation')
    await expect(invitation).toBeVisible()
    await expect(invitation.locator('h2')).toHaveText('Knowledge graph navigation')
    await expect(invitation).not.toContainText('Export and Pandoc preflight')
    const invitationBox = await invitation.boundingBox()
    expect(invitationBox).not.toBeNull()
    expect(invitationBox!.y + invitationBox!.height).toBeLessThanOrEqual(900 - 60)
    await settleLayout(page)
    await page.screenshot({ path: test.info().outputPath('visual-graph-first-open-guidance.png'), animations: 'disabled', caret: 'hide' })
  })

  test('writable Preview mode evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.locator('.editor-toolbar').getByRole('button', { name: 'Preview', exact: true }).click()
    await expect(page.locator('.editor-rendered-view .editable-preview-editor .cm-line').first()).toBeVisible()
    await captureVisual(page, 'visual-editor-writable-preview.png')
  })

  test('mobile Help remains styled, bounded, and centralized', async ({ page }) => {
    await openMobileWorkspace(page)
    await expect(page.locator('.help-affordance, .help-trigger, .help-invitation')).toHaveCount(0)
    await page.keyboard.press('F1')
    const help = page.getByRole('dialog', { name: 'Help & guides', exact: true })
    await expect(help).toBeVisible()
    await expect(help.locator('.help-center-body')).toHaveCSS('display', 'flex')
    await expect(help.locator('.help-browser')).toHaveCSS('display', 'grid')
    await expect.poll(() => help.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return rect.left >= 0
        && rect.top >= 0
        && rect.right <= window.innerWidth
        && rect.bottom <= window.innerHeight
        && element.scrollWidth <= element.clientWidth + 1
    })).toBe(true)
    await expect(help.locator('.help-preflight')).toBeHidden()
    await expect(help.getByText('Scope and consequences')).toBeVisible()
    await captureElement(page, help, 'visual-help-mobile-390.png')
    await help.locator('summary').first().click()
    await expect(help.locator('.help-preflight')).toBeVisible()
  })

  test('Persian RTL Help keeps mixed-direction content bounded', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:locale', 'fa')
    })
    await openVisualWorkspace(page)
    await page.keyboard.press('F1')

    const help = page.getByRole('dialog', { name: 'راهنما و آموزش', exact: true })
    await expect(help).toBeVisible()
    await expect(help).toHaveAttribute('dir', 'rtl')
    const heading = help.locator('.help-topic-heading')
    await expect(heading).toHaveAttribute('lang', 'fa')
    await expect(heading).toHaveAttribute('dir', 'rtl')
    await expect(heading.getByRole('heading')).toHaveText(/[\u0600-\u06ff]/)
    await expect(help.locator('.help-guide-steps')).toHaveAttribute('lang', 'fa')
    await expect(help.locator('.help-guide-steps')).toHaveAttribute('dir', 'rtl')
    await expect(help.locator('.help-guide-steps')).toContainText(/[\u0600-\u06ff]/)
    await expect.poll(() => help.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return rect.left >= 0
        && rect.right <= window.innerWidth
        && element.scrollWidth <= element.clientWidth + 1
    })).toBe(true)
    await captureElement(page, help, 'visual-help-rtl-fa.png')
  })

  test('minimum-width mobile workspace evidence', async ({ page }) => {
    await openMobileWorkspace(page, 320, 720)
    const nav = page.getByRole('navigation', { name: 'Mobile workspace navigation' })
    await expect(nav.getByRole('button')).toHaveCount(4)
    await expect(nav.getByRole('button', { name: 'Command', exact: true })).toBeVisible()
    const topbar = page.locator('header.topbar')
    const history = topbar.locator('.history-controls')
    const mode = topbar.locator('.workspace-mode-strip')
    if (await history.locator('button:not(:disabled)').count() === 0) {
      // When Back and Forward are disabled, vault and workspace mode should
      // share the second row rather than consume two rows of writing space.
      const historyBox = (await history.boundingBox())!
      const modeBox = (await mode.boundingBox())!
      expect(Math.abs(historyBox.y - modeBox.y)).toBeLessThanOrEqual(2)
    }
    await nav.getByRole('button', { name: 'More' }).click()
    await expect(page.getByRole('group', { name: 'More destinations' }).getByRole('button', { name: 'Plugins' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator(WRITING_EDITOR_PANEL)).toBeVisible()
    await expect(page.locator(WRITING_EDITOR_PANEL)).toBeInViewport()
    const mobileTools = page.locator('.editor-primary-formatting .tools-trigger')
    await expect(mobileTools).toBeInViewport({ ratio: 1 })
    await expect(mobileTools.locator('.toolbar-menu-trigger-label')).toBeVisible()
    await expect(page.locator('.editor-toolbar .customize-trigger')).toBeHidden()
    await mobileTools.click()
    await expect(page.getByRole('menuitem', { name: /Customize/i })).toBeVisible()
    await page.keyboard.press('Escape')
    const toolbarScroll = page.locator('.format-row.editor-toolbar')
    // Default formatting commands now move into Tools at phone widths.
    await expect.poll(() => toolbarScroll.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    await mobileTools.click()
    await expect(page.getByRole('menuitem', { name: /^Bold/ })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect.poll(() => page.locator('header.topbar').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await expectNoHorizontalOverflow(page)
    await captureVisual(page, 'visual-mobile-320.png')
  })

  test('dark mobile workspace evidence', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:app-theme', 'dark')
    })
    await openMobileWorkspace(page)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.locator(WRITING_EDITOR_PANEL)).toBeInViewport()
    await expectNoHorizontalOverflow(page)
    await captureVisual(page, 'visual-mobile-dark-390.png')
  })

  test('Persian RTL mobile workspace evidence', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:locale', 'fa')
    })
    await openMobileWorkspace(page)
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(page.locator('html')).toHaveAttribute('lang', 'fa')
    await expect(page.locator('nav.mobile-workspace-nav')).toHaveAttribute('aria-label', 'پیمایش محیط کاری موبایل')
    await expect(page.locator('.editor-primary-formatting .tools-trigger')).toBeInViewport({ ratio: 1 })
    await expect(page.locator(WRITING_EDITOR_PANEL)).toBeInViewport()
    await expectNoHorizontalOverflow(page)
    await captureVisual(page, 'visual-mobile-rtl-fa-390.png')
  })

  test('Persian RTL workspace evidence', async ({ page }) => {
    await page.setViewportSize({ width: 1240, height: 900 })
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:locale', 'fa')
    })
    await openVisualWorkspace(page)
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(page.locator('html')).toHaveAttribute('lang', 'fa')
    const sourceLine = page.locator('.monaco-editor .view-line').filter({ hasText: 'Research Plan' }).first()
    await expect(sourceLine).toBeVisible()
    const sourceGeometry = await sourceLine.evaluate((line) => {
      const editor = line.closest('.monaco-editor')?.getBoundingClientRect()
      const rect = line.getBoundingClientRect()
      return {
        width: rect.width,
        inside: !!editor && rect.left >= editor.left - 1 && rect.right <= editor.right + 1,
      }
    })
    expect(sourceGeometry.width).toBeGreaterThan(0)
    expect(sourceGeometry.inside).toBe(true)
    await expect(page.locator('.metric-grid')).toContainText('پیوندهای شکسته')
    await expect(page.locator('.metric-grid')).toContainText('حافظهٔ نهان')
    await expect(page.locator('.inspector-panel')).not.toContainText('Broken links')
    // German labels and publication readiness heading must remain legible.
    await expect.poll(() => page.locator('.inspector-tabs').evaluate((root) =>
      [...root.querySelectorAll('button')].every((button) => button.scrollWidth <= button.clientWidth + 1),
    )).toBe(true)
    await expect(page.locator('.status-strip')).not.toContainText('fresh')
    await expectNoHorizontalOverflow(page)
    await captureVisual(page, 'visual-workspace-rtl-fa.png')
  })

  test('German compact workspace evidence', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:locale', 'de')
    })
    await openVisualWorkspace(page)
    await expect(page.locator('html')).toHaveAttribute('lang', 'de')
    const toolbar = page.locator('.editor-toolbar')
    const rowTops = await toolbar.locator(':scope > .format-group').evaluateAll((groups) =>
      groups.map((group) => Math.round(group.getBoundingClientRect().top)),
    )
    expect(new Set(rowTops).size).toBe(1)
    await expect(page.locator('.metric-grid')).toContainText('Defekte Links')
    await expect(page.locator('.metric-grid')).toContainText('Wörter im Vault')
    await expect(page.locator('.inspector-panel')).not.toContainText('Broken links')
    // A translated Inspector mode can be constrained by a resizable rail.
    // Preserve a complete, discoverable title even when the visible tab ellipsises.
    await expect.poll(() => page.locator('.inspector-tabs').evaluate((root) =>
      [...root.querySelectorAll('button')].every(button => Boolean(button.title) && button.title === button.textContent?.trim()),
    )).toBe(true)
    await expect.poll(() => page.locator('.inspector-tabs').evaluate((root) =>
      [...root.querySelectorAll('button')].every((button) => button.scrollWidth <= button.clientWidth + 1),
    )).toBe(true)
    await expect(page.locator('.status-strip')).not.toContainText('fresh')
    await expectNoHorizontalOverflow(page)
    await expect.poll(() => page.locator('.vault-nav-label').evaluateAll(labels =>
      labels.length === 2 && labels.every(label => label.scrollWidth <= label.clientWidth + 1))).toBe(true)
    await captureVisual(page, 'visual-workspace-de-1024.png')
  })

  test('125 percent UI zoom evidence', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:ui-zoom', '1.25')
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page)
    await waitForEditorReady(page)
    await settleLayout(page)
    await expect(page.locator('html')).toHaveAttribute('data-ui-reflow', 'stacked')
    await expectNoHorizontalOverflow(page)
    const editor = await page.locator(WRITING_EDITOR_PANEL).boundingBox()
    expect(editor).not.toBeNull()
    expect(editor?.width ?? 0).toBeGreaterThan(240)
    await captureVisual(page, 'visual-workspace-ui-zoom-125.png')
  })

  test('200 percent UI zoom evidence', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:ui-zoom', '2')
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page, { allowHiddenVaultList: true })
    await waitForEditorReady(page)
    await settleLayout(page)

    await expect(page.locator('html')).toHaveAttribute('data-ui-reflow', 'mobile')
    await expect(page.locator('html')).toHaveAttribute('data-ui-zoom', 'high')
    const nav = page.getByRole('navigation', { name: 'Mobile workspace navigation' })
    await expect(nav).toBeVisible()
    // VIS-021: a 1440px-wide window at 200% zoom still has room for all
    // four labels beside their icons. Identifiable navigation must not cost
    // another row of document height.
    for (const name of ['Vault', 'Write', 'Command', 'More']) {
      await expect(nav.getByRole('button', { name, exact: true }).locator('span')).toBeVisible()
    }
    const navBox = await nav.boundingBox()
    expect(navBox).not.toBeNull()
    expect(navBox!.height).toBeLessThanOrEqual(128)
    await nav.getByRole('button', { name: 'Command', exact: true }).click()
    // The mobile entry opens the command dialog; .command-search is the
    // intentionally hidden desktop top-bar trigger, not the dialog.
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toHaveCount(0)
    await expect(page.locator('.status-strip')).toBeHidden()
    await expect(page.locator('.command-search')).toBeHidden()
    const modeSelect = page.locator('.workspace-mode-select')
    await expect(modeSelect).toBeVisible()
    const modeSelectGeometry = await modeSelect.evaluate((element) => {
      const style = getComputedStyle(element)
      return {
        height: element.getBoundingClientRect().height,
        radius: Number.parseFloat(style.borderRadius),
        background: style.backgroundColor,
      }
    })
    expect(modeSelectGeometry.height).toBeGreaterThanOrEqual(40)
    // Compact high-zoom chrome uses a 6px CSS corner, magnified to 12px here.
    expect(modeSelectGeometry.radius).toBeGreaterThanOrEqual(6)
    expect(modeSelectGeometry.background).not.toBe('rgba(0, 0, 0, 0)')
    const modeButtons = page.locator('.workspace-mode-strip .workspace-mode')
    await expect(modeButtons).toHaveCount(5)
    await expect.poll(() => modeButtons.evaluateAll((buttons) =>
      buttons.every((button) => button.getClientRects().length === 0 || getComputedStyle(button).display === 'none'),
    )).toBe(true)
    await expect(page.locator(WRITING_EDITOR_PANEL)).toBeVisible()
    await expect(page.locator('.inspector-panel')).toBeHidden()
    await expect.poll(() => page.locator('header.topbar').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    // High zoom deliberately hides duplicate vault/history controls. The mode
    // selector must remain wholly inside the compact top bar.
    await expect(page.locator('.history-controls')).toBeHidden()
    const [modeBox, topbarBox] = await Promise.all([
      page.locator('.workspace-mode-strip').boundingBox(),
      page.locator('header.topbar').boundingBox(),
    ])
    expect(modeBox).not.toBeNull()
    expect(topbarBox).not.toBeNull()
    expect(modeBox!.y).toBeGreaterThanOrEqual(topbarBox!.y)
    expect(modeBox!.y + modeBox!.height).toBeLessThanOrEqual(topbarBox!.y + topbarBox!.height + 1)
    // The mode selector belongs beside identity/settings at wide high-zoom widths,
    // not on a dedicated second chrome row that steals writing height.
    const [brandBox, settingsBox] = await Promise.all([
      page.locator('header.topbar .brand').boundingBox(),
      page.locator('header.topbar .topbar-settings-toggle').boundingBox(),
    ])
    expect(brandBox).not.toBeNull()
    expect(settingsBox).not.toBeNull()
    expect(modeBox!.y).toBeLessThan(topbarBox!.y + topbarBox!.height / 2)
    expect(modeBox!.x).toBeGreaterThanOrEqual(brandBox!.x + brandBox!.width - 2)
    expect(modeBox!.x + modeBox!.width).toBeLessThanOrEqual(settingsBox!.x + 2)
    await expect(page.locator('.monaco-editor')).toBeVisible()
    await expect.poll(() => page.locator('.monaco-editor').evaluate((element) => element.clientHeight)).toBeGreaterThanOrEqual(96)
    // VIS-007: at 200% UI zoom the writing viewport must occupy at least half the screen.
    await expect.poll(() => page.locator('.monaco-editor').evaluate(element => element.getBoundingClientRect().height / window.innerHeight)).toBeGreaterThanOrEqual(0.5)
    await expectNoHorizontalOverflow(page)
    await captureVisual(page, 'visual-workspace-ui-zoom-200-editor.png')

    await nav.getByRole('button', { name: 'More' }).click()
    await page.getByRole('group', { name: 'More destinations' }).getByRole('button', { name: 'Inspector' }).click()
    await expect(page.locator(WRITING_EDITOR_PANEL)).toBeHidden()
    await expect(page.locator('.inspector-panel')).toBeVisible()
    await expect(page.locator('.inspector-panel')).toBeInViewport()
    await expect(page.locator('#inspector-panel-inspector .outline-row').first()).toBeInViewport()
    await expectNoHorizontalOverflow(page)
    await captureVisual(page, 'visual-workspace-ui-zoom-200-inspector.png')
  })

  test('200 percent UI zoom keeps centralized Help bounded', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:ui-zoom', '2')
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page, { allowHiddenVaultList: true })
    await waitForEditorReady(page)
    await page.keyboard.press('F1')

    const help = page.getByRole('dialog', { name: 'Help & guides', exact: true })
    await expect(help).toBeVisible()
    await expect(page.locator('.help-affordance, .help-trigger, .help-invitation')).toHaveCount(0)
    await expect.poll(() => help.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return rect.left >= 0
        && rect.top >= 0
        && rect.right <= window.innerWidth
        && rect.bottom <= window.innerHeight
        && element.scrollWidth <= element.clientWidth + 1
    })).toBe(true)
    await captureElement(page, help, 'visual-help-ui-zoom-200.png')
  })

  test('empty canvas icon and action stay bounded', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open canvas')

    const canvas = page.getByRole('dialog', { name: 'Canvas board', exact: true })
    await expect(canvas).toBeVisible({ timeout: 15_000 })
    await expect(canvas.locator('.canvas-block')).toHaveCount(0)
    const empty = canvas.locator('.canvas-empty-state')
    await expect(empty).toBeVisible()
    await expect(empty.getByRole('button', { name: 'Add first card', exact: true })).toBeVisible()
    const icon = empty.locator('svg').first()
    const geometry = await icon.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return { width: rect.width, height: rect.height }
    })
    expect(geometry.width).toBeLessThanOrEqual(48)
    expect(geometry.height).toBeLessThanOrEqual(48)
    await expect.poll(() => canvas.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await captureElement(page, canvas, 'visual-canvas-empty.png')
  })

  test('125 percent device scale evidence', async ({ browser }, testInfo) => {
    const context = await browser.newContext({
      baseURL: String(testInfo.project.use.baseURL),
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1.25,
    })
    const scaledPage = await context.newPage()
    try {
      await scaledPage.addInitScript((chromePrefs) => {
        window.localStorage.setItem('scriptor:app-theme', 'light')
        window.localStorage.setItem('scriptor:onboarding-complete', 'true')
        window.localStorage.setItem('scriptor:editor-mode', 'monaco')
        window.localStorage.setItem('scriptor:headless-engine', 'false')
        window.localStorage.setItem('scriptor:workspace-mode', 'writing')
        window.localStorage.setItem('scriptor:mobile-pane', 'editor')
        window.localStorage.setItem('scriptor:inspector-preset', 'balanced')
        window.localStorage.setItem('scriptor:split-preview', 'false')
        window.localStorage.setItem('scriptor:status-dock-collapsed', 'false')
        // Device-scale evidence is an ordinary returning-user workspace.
        // Keep first-run Help invitations for their dedicated scenario.
        window.localStorage.setItem('scriptor:help-guides:v1', JSON.stringify({
          version: 1,
          progress: Object.fromEntries([
            'workbench', 'graph', 'canvas', 'tasks', 'kanban', 'reader',
            'export', 'plugins', 'modules', 'integrations', 'gmail', 'mcp',
            'custom-theme', 'resource-sync',
          ].map(id => [id, { step: 0, completed: false, introduced: true }])),
        }))
        window.localStorage.setItem('scriptor:workspace-chrome', JSON.stringify(chromePrefs))
      }, WORKSPACE_CHROME_PREFS)
      await scaledPage.goto('/', { waitUntil: 'domcontentloaded' })
      await waitForVisualWorkspace(scaledPage)
      await expectNoHorizontalOverflow(scaledPage)
      const editor = await scaledPage.locator(WRITING_EDITOR_PANEL).boundingBox()
      expect(editor).not.toBeNull()
      expect(editor?.width ?? 0).toBeGreaterThan(300)
      await captureVisual(scaledPage, 'visual-workspace-device-scale-125.png')
    } finally {
      await context.close()
    }
  })

  test('external-change conflict recovery evidence', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:hash-mismatch', '1')
    })
    await openVisualWorkspace(page)
    await appendEditorLine(page, 'Local draft retained for conflict-review evidence.')

    const banner = page.getByRole('alert').filter({ hasText: 'This note changed on disk' })
    await expect(banner).toBeVisible({ timeout: 15_000 })
    await expect(banner.getByRole('button', { name: 'Use disk version', exact: true })).toBeVisible()
    await expect(banner.getByRole('button', { name: 'Keep my changes', exact: true })).toBeVisible()
    await expect.poll(() => banner.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return rect.width > 240
        && rect.left >= 0
        && rect.right <= window.innerWidth
    })).toBe(true)
    await captureElement(page, banner, 'visual-external-change-conflict.png')
  })

  test('slow vault loading evidence', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:slow-vault', '1')
      window.sessionStorage.setItem('e2e:hold-vault-open', '1')
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    const firstSkeletonRow = page.locator('.vault-skeleton-row').first()
    await expect(firstSkeletonRow).toBeVisible({ timeout: 5_000 })
    await expect(page.locator('.editor-empty-card')).toHaveCount(0, { timeout: 2000 })
    await expect(page.getByText('Opening vault…', { exact: true })).toHaveCount(1)
    await expect(page.locator('.inspector-panel, .topbar')).toHaveCount(0)
    await expect(page.locator('.editor-status')).toHaveCount(0)
    await expect(page.locator('.vault-tree-skeleton .panel-loading')).toHaveCount(0)
    const skeletonGeometry = await firstSkeletonRow.evaluate((element) => {
      const row = element.getBoundingClientRect()
      const rail = element.closest('.vault-panel')?.getBoundingClientRect()
      return {
        rowWidth: row.width,
        background: getComputedStyle(element).backgroundColor,
        railWidth: rail?.width ?? 0,
        rowLeft: row.left,
        railLeft: rail?.left ?? 0,
        rowRight: row.right,
        railRight: rail?.right ?? 0,
      }
    })
    expect(skeletonGeometry.rowWidth).toBeGreaterThan(0)
    expect(skeletonGeometry.background).not.toBe('rgba(0, 0, 0, 0)')
    expect(skeletonGeometry.background).not.toBe('transparent')
    expect(skeletonGeometry.rowWidth).toBeLessThan(skeletonGeometry.railWidth)
    expect(skeletonGeometry.rowLeft).toBeGreaterThanOrEqual(skeletonGeometry.railLeft)
    expect(skeletonGeometry.rowRight).toBeLessThanOrEqual(skeletonGeometry.railRight)
    await expectNoHorizontalOverflow(page)
    await captureVisual(page, 'visual-vault-loading.png')
    await expect(firstSkeletonRow).toBeVisible()
    await page.evaluate(() => {
      window.sessionStorage.removeItem('e2e:hold-vault-open')
      window.dispatchEvent(new Event('e2e:release-vault-open'))
    })
    await waitForWorkspace(page)
    await expect(page.locator('.vault-skeleton-row')).toHaveCount(0)
  })

  test('large vault virtualization evidence', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 })
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:large-vault', '1')
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page)
    await waitForInspectorReady(page)
    const list = page.locator('.virtual-note-list')
    await expect(list).toBeVisible()
    expect(await list.locator(':scope > li').count()).toBeLessThan(80)
    await list.evaluate((element) => {
      const scroller = element.parentElement
      if (!scroller) throw new Error('virtual note list scroll container missing')
      scroller.scrollTop = scroller.scrollHeight
      scroller.dispatchEvent(new Event('scroll'))
    })
    await expect(
      list.getByRole('button', {
        name: 'Generated research note 0600 with an intentionally long filename for truncation and virtualization coverage.md',
      }),
    ).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await captureVisual(page, 'visual-large-vault-bottom.png')
  })

  test('narrow inspector health metrics remain readable at 1024px', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 })
    await openVisualWorkspace(page)

    const inspector = page.locator('.inspector-panel')
    await expect(inspector).toBeVisible()
    await inspector.getByRole('tab', { name: 'Inspector' }).click()
    const breakdown = inspector.locator('#inspector-panel-inspector details.inspector-health-breakdown')
    if (await breakdown.isVisible()) {
      await breakdown.locator('summary').click()
      await expect(breakdown).toHaveAttribute('open', '')
    }
    const grid = inspector.locator('#inspector-panel-inspector .metric-grid').first()
    await expect(grid).toBeVisible()
    const geometry = await grid.evaluate((element) => {
      const cards = Array.from(element.querySelectorAll<HTMLElement>('.metric'))
      const columns = new Set(cards.map((card) => Math.round(card.getBoundingClientRect().left)))
      return {
        columns: columns.size,
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        cardsFit: cards.every((card) => card.scrollWidth <= card.clientWidth + 1),
      }
    })
    expect(geometry.columns).toBeLessThanOrEqual(2)
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth + 1)
    expect(geometry.cardsFit).toBe(true)
    await captureElement(page, inspector, 'visual-inspector-metrics-1024.png')
  })

  test('status dock Problems and Output states stay bounded', async ({ page }) => {
    await openVisualWorkspace(page)

    const problemsTab = page.getByRole('tab', { name: /Problems/ }).first()
    if ((await problemsTab.getAttribute('aria-expanded')) !== 'true') {
      await problemsTab.click()
    }
    const problems = page.locator('#dock-panel-problems')
    await expect(problems).toBeVisible()
    // The fixture note's only "problem" used to be its own `- [/]` in-progress
    // task marker, reported as a missing link reference. With that false
    // positive gone the dock must report a clean vault, and the header
    // geometry is measured against a diagnostic the user can actually cause.
    await expect(problems).toContainText('No vault, Git, or client problems detected.')
    await appendEditorLine(page, 'See [unresolved-reference] for the method.')
    const editorLintHeader = problems.locator('.diagnostics-section-header').filter({ hasText: 'Editor lint' })
    const linkReferenceAction = editorLintHeader.getByRole('button', { name: 'Generate link references' })
    await expect(linkReferenceAction).toBeVisible()
    const diagnosticsGeometry = await editorLintHeader.evaluate((header) => {
      const heading = header.querySelector('h3')
      const action = header.querySelector('button')
      if (!heading || !action) return null
      const headerRect = header.getBoundingClientRect()
      const headingRect = heading.getBoundingClientRect()
      const actionRect = action.getBoundingClientRect()
      return {
        headerWidth: headerRect.width,
        actionWidth: actionRect.width,
        gap: actionRect.left - headingRect.right,
        headingHeight: headingRect.height,
      }
    })
    expect(diagnosticsGeometry).not.toBeNull()
    expect(diagnosticsGeometry?.actionWidth ?? Infinity).toBeLessThan((diagnosticsGeometry?.headerWidth ?? 0) * 0.5)
    expect(diagnosticsGeometry?.gap ?? -1).toBeGreaterThanOrEqual(8)
    expect(diagnosticsGeometry?.headingHeight ?? Infinity).toBeLessThanOrEqual(32)
    await expectNoHorizontalOverflow(page)
    const dockChrome = page.locator('#status-dock-chrome')
    await expect(dockChrome).toBeVisible()
    await captureElement(page, dockChrome, 'visual-dock-problems.png')

    const outputTab = page.getByRole('tab', { name: /^Output/ }).first()
    await outputTab.click()
    const output = page.locator('#dock-panel-output')
    await expect(output).toBeVisible()
    await expect(output).not.toContainText('Could not install close-save guard')
    await expect(output).not.toContainText('currentWindow')
    await expectNoHorizontalOverflow(page)
    await captureElement(page, dockChrome, 'visual-dock-output.png')

    const jobsTab = page.getByRole('tab', { name: /^Jobs/ }).first()
    await jobsTab.click()
    const jobs = page.locator('#dock-panel-jobs')
    await expect(jobs).toBeVisible()
    await expect(jobs).toContainText('Index rebuild')
    await expectNoHorizontalOverflow(page)
    await captureElement(page, dockChrome, 'visual-dock-jobs.png')
  })


  test('populated Search Results dock evidence', async ({ page }) => {
    await openVisualWorkspace(page)

    const searchInput = page.getByRole('searchbox', { name: 'Search notes' })
    await searchInput.fill('Methodology')

    const searchPanel = page.locator('#dock-panel-search')
    await expect(searchPanel).toBeVisible({ timeout: 10_000 })
    await expect(searchPanel.getByRole('button', { name: /Methodology/ }).first()).toBeVisible()
    const snippets = searchPanel.locator('.dock-list small')
    await expect(snippets.first()).toBeVisible()
    await expect(snippets.first()).not.toContainText('[[')
    await expect(snippets.first()).not.toContainText(']]')
    await expect(snippets.first()).not.toContainText('##')
    await expect(snippets.first()).not.toContainText('[ ]')
    await expect(page.getByRole('tab', { name: /Search results/i })).toHaveAttribute('aria-selected', 'true')
    await settleLayout(page)
    await expectNoHorizontalOverflow(page)
    const dockChrome = page.locator('#status-dock-chrome')
    await expect(dockChrome).toBeVisible()
    await captureElement(page, dockChrome, 'visual-dock-search-results.png')
  })


  test('dark settings surface evidence', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:app-theme', 'dark')
    })
    await openVisualWorkspace(page)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.locator('header.topbar').getByRole('button', { name: 'Settings' }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await captureElement(page, settings, 'visual-settings-dark.png')
  })

  test('dark first-run onboarding evidence', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:app-theme', 'dark')
      window.localStorage.setItem('scriptor:onboarding-complete', 'false')
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })

    const tour = page.getByRole('dialog', { name: 'Product tour' })
    await expect(tour).toBeVisible()
    await expect(tour.getByRole('heading', { name: 'Your vault' })).toBeVisible()
    await expect(tour.getByRole('button', { name: 'Next' })).toBeFocused()
    const close = tour.getByRole('button', { name: /^Close / })
    const heading = tour.getByRole('heading', { name: 'Your vault' })
    const [closeBox, headingBox] = await Promise.all([close.boundingBox(), heading.boundingBox()])
    expect(closeBox).not.toBeNull()
    expect(headingBox).not.toBeNull()
    expect(closeBox!.y).toBeLessThan(headingBox!.y + headingBox!.height + 4)
    await expectNoHorizontalOverflow(page)
    await captureElement(page, tour, 'visual-onboarding-dark.png')
  })

  test('Advanced Settings surface evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.locator('header.topbar').getByRole('button', { name: 'Settings' }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings).toBeVisible()
    const advanced = settings.getByRole('tab', { name: 'Advanced', exact: true })
    await advanced.click()
    await expect(advanced).toHaveAttribute('aria-selected', 'true')
    await settleLayout(page)
    await expectNoHorizontalOverflow(page)
    await captureElement(page, settings, 'visual-settings-advanced.png')

    const backgroundEngine = settings.getByRole('checkbox', { name: 'Use the background engine for supported vault operations' })
    if (!(await backgroundEngine.isChecked())) await backgroundEngine.check()
    const daemon = settings.locator('.daemon-ops-panel')
    await expect(daemon).toBeVisible()
    await expect(settings.getByRole('button', { name: 'Refresh status', exact: true })).toHaveCount(1)
    await expect(daemon.getByRole('button', { name: 'Start engine', exact: true })).toBeVisible()
    await daemon.scrollIntoViewIfNeeded()
    await captureElement(page, daemon, 'visual-settings-daemon-operations.png')

    // VIS-012: advanced diagnostics and quality evidence start collapsed.
    // Keyboard users can reveal a section without stepping through unrelated
    // settings on the way to their task.
    const disclosures = settings.locator('details.settings-advanced-disclosure')
    await expect(disclosures).toHaveCount(3)
    const releaseDisclosure = settings.locator('details[data-section="performance"]')
    await expect(releaseDisclosure).not.toHaveAttribute('open', '')
    const summary = releaseDisclosure.locator('summary')
    await summary.focus()
    await summary.press('Enter')
    await expect(releaseDisclosure).toHaveAttribute('open', '')
    const releaseQuality = releaseDisclosure.locator('.release-quality-panel')
    await expect(releaseQuality).toBeVisible()
    const releaseQualityHeading = releaseQuality.getByRole('heading', { name: 'Performance checks', exact: true })
    await releaseQualityHeading.scrollIntoViewIfNeeded()
    await expect(releaseQualityHeading).toBeInViewport()
    // Capture the bounded Settings viewport, not the panel's full offscreen
    // scroll height. Review evidence should match what a user can actually see.
    await captureElement(page, settings, 'visual-settings-release-quality.png')
  })

  test('workspace layout presets evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.getByRole('tab', { name: 'Tools', exact: true }).click()
    const store = page.locator('.store-root')
    await expect(store).toBeVisible()
    await store.getByRole('tab', { name: 'Layouts', exact: true }).click()
    await expect(store.getByRole('radio', { name: 'Zen', exact: true })).toBeVisible()
    await settleLayout(page)
    await expectNoHorizontalOverflow(page)
    const inspector = page.locator('.inspector-panel')
    await captureElement(page, inspector, 'visual-layout-presets.png')

    // The gallery may fit entirely inside the Inspector: inspect the actual
    // selected preview and the one action instead of requiring scrollTop > 0.
    const synthesis = store.getByRole('radio', { name: 'Synthesis', exact: true })
    await synthesis.scrollIntoViewIfNeeded()
    await expect(synthesis).toBeInViewport()
    await synthesis.check()
    await expect(synthesis).toBeChecked()
    await expect(store.getByRole('img', { name: /Synthesis layout preview:/ })).toBeVisible()
    await expect(store.getByRole('button', { name: 'Apply Synthesis layout template' })).toBeEnabled()
    await captureElement(page, inspector, 'visual-layout-presets-bottom.png')
  })

  test('dark conflict resolver evidence', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('scriptor:app-theme', 'dark')
      window.sessionStorage.setItem('e2e:git-conflicts', '1')
    })
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open Git panel')
    const git = page.locator('.git-panel')
    await expect(git).toBeVisible()
    await git.getByRole('button', { name: 'Resolve' }).click()
    const resolver = page.getByRole('dialog', { name: 'Resolve merge conflicts' })
    await expect(resolver).toBeVisible()
    await expect(resolver.getByRole('button', { name: 'Apply selected changes' })).toBeDisabled()
    const unresolvedStatus = resolver.locator('.conflict-unresolved-status')
    await expect(unresolvedStatus).toBeVisible()
    await expect.poll(() => unresolvedStatus.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      const heading = element.closest('.conflict-merged-preview-heading')?.getBoundingClientRect()
      return Boolean(heading)
        && rect.width > 0
        && rect.height > 0
        && rect.left >= heading!.left - 1
        && rect.right <= heading!.right + 1
        && rect.top >= heading!.top - 1
        && rect.bottom <= heading!.bottom + 1
    })).toBe(true)
    await expect.poll(() => unresolvedStatus.evaluate((element) => Number.parseFloat(getComputedStyle(element).gap))).toBeGreaterThanOrEqual(4)
    await settleLayout(page)
    await captureElement(page, resolver, 'visual-conflict-resolver-dark.png')
  })


  test('Reader PDF surface evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.getByRole('button', { name: 'Research Paper.pdf' }).click()
    const reader = page.locator('.reader-panel')
    await expect(reader).toBeVisible()
    await expect(reader).toContainText('Research Paper.pdf')
    const frame = reader.locator('iframe[title*="Research Paper.pdf"]')
    await expect(frame).toBeVisible()
    const viewer = frame.contentFrame().locator('#viewer-root')
    await expect(viewer.locator('#text-layer')).toContainText('Scriptor Reader')
    await expect(viewer.locator('#text-layer')).toContainText('End of reader fixture.')

    const initialGeometry = await viewer.evaluate((root) => {
      const shell = root.querySelector<HTMLElement>('#page-shell')
      const style = getComputedStyle(root)
      const padding = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0)
      return {
        availableWidth: root.clientWidth - padding,
        viewportHeight: root.clientHeight,
        contentHeight: root.scrollHeight,
        pageWidth: shell?.getBoundingClientRect().width ?? 0,
        pageHeight: shell?.getBoundingClientRect().height ?? 0,
        horizontalOverflow: root.scrollWidth - root.clientWidth,
      }
    })
    expect(initialGeometry.pageWidth).toBeGreaterThan(0)
    expect(initialGeometry.pageWidth).toBeLessThanOrEqual(initialGeometry.availableWidth + 1)
    expect(initialGeometry.pageWidth).toBeGreaterThanOrEqual(initialGeometry.availableWidth * 0.9)
    expect(initialGeometry.pageHeight).toBeGreaterThan(initialGeometry.pageWidth * 1.2)
    expect(initialGeometry.contentHeight).toBeGreaterThanOrEqual(initialGeometry.pageHeight)
    expect(initialGeometry.horizontalOverflow).toBeLessThanOrEqual(1)

    // Exercise vertical inspection on a realistically proportioned document.
    // The previous 300x144 fixture could pass while never proving that a full
    // portrait page remained reachable below the fold.
    for (let index = 0; index < 3; index += 1) {
      await reader.getByRole('button', { name: 'Zoom in' }).click()
    }
    await expect.poll(() => viewer.evaluate((root) => root.scrollHeight > root.clientHeight + 20)).toBe(true)
    await viewer.evaluate((root) => { root.scrollTop = root.scrollHeight })
    await expect.poll(() => viewer.locator('#text-layer').getByText('End of reader fixture.', { exact: true }).evaluate((element) => {
      const rect = element.getBoundingClientRect()
      const rootRect = document.querySelector('#viewer-root')!.getBoundingClientRect()
      return rect.top >= rootRect.top - 2 && rect.bottom <= rootRect.bottom + 2
    })).toBe(true)

    for (let index = 0; index < 3; index += 1) {
      await reader.getByRole('button', { name: 'Zoom out' }).click()
    }
    await viewer.evaluate((root) => { root.scrollTop = 0 })
    await expect.poll(() => viewer.evaluate((root) => {
      const shell = root.querySelector<HTMLElement>('#page-shell')
      if (!shell) return false
      const style = getComputedStyle(root)
      const horizontalPadding =
        (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0)
      return shell.getBoundingClientRect().width <= root.clientWidth - horizontalPadding + 1
    })).toBe(true)
    await captureElement(page, reader, 'visual-reader-pdf.png')
  })

  test('Reader EPUB surface evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.getByRole('button', { name: 'Book Draft.epub' }).click()

    const reader = page.locator('.reader-panel')
    await expect(reader).toBeVisible()
    await expect(reader).toContainText('Book Draft.epub')
    await expect(reader.getByLabel('Position', { exact: true })).toHaveText(/^Section \d+$/)
    const frame = reader.locator('iframe[title*="Book Draft.epub"]')
    await expect(frame).toBeVisible()

    const viewer = frame.contentFrame()
    const area = viewer.locator('#epub-area')
    await expect(area).toBeVisible()
    await expect(viewer.locator('#status')).toHaveCount(0, { timeout: 30_000 })
    const chapterFrame = area.locator('iframe').first()
    await expect(chapterFrame).toBeVisible({ timeout: 30_000 })
    const chapter = chapterFrame.contentFrame()
    const chapterHeading = chapter.getByRole('heading', { name: 'Scriptor Reader EPUB' })
    await expect(chapterHeading).toBeVisible()
    await expect(chapter.getByText('Deterministic EPUB fixture for visual review.')).toBeVisible()
    await expect.poll(() => chapter.locator('body').evaluate((body) => {
      const bodyStyle = getComputedStyle(body)
      const heading = body.querySelector('h1')
      if (!(heading instanceof HTMLElement)) return false
      const headingStyle = getComputedStyle(heading)
      return bodyStyle.backgroundColor === 'rgb(17, 24, 39)'
        && headingStyle.color === 'rgb(226, 232, 240)'
    })).toBe(true)
    // epub.js may oversize/translate its chapter iframe while paginating.
    // The stable visual boundary is the generated .epub-container, which the
    // viewer host clips. Assert that owner instead of an internal iframe.
    await expect.poll(() => area.evaluate((element) => {
      const container = element.querySelector<HTMLElement>('.epub-container')
      if (!container) return false
      const areaRect = element.getBoundingClientRect()
      const containerRect = container.getBoundingClientRect()
      const style = getComputedStyle(element)
      return element.scrollWidth <= element.clientWidth + 1
        && containerRect.width > 0
        && containerRect.height > 0
        && containerRect.left >= areaRect.left - 1
        && containerRect.right <= areaRect.right + 1
        && style.overflowX === 'hidden'
        && style.overflowY === 'hidden'
    })).toBe(true)

    await captureElement(page, reader, 'visual-reader-epub.png')
  })

  test('Reader annotation popover evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.getByRole('button', { name: 'Research Paper.pdf' }).click()

    const reader = page.locator('.reader-panel')
    await expect(reader).toBeVisible()
    const frame = reader.locator('iframe[title*="Research Paper.pdf"]')
    await expect(frame).toBeVisible()
    await expect(frame.contentFrame().locator('#text-layer')).toContainText('Scriptor Reader')

    // Drive the same origin-checked message contract used by the bundled PDF
    // viewer; no test-only product hook is required.
    await page.evaluate(() => {
      const iframe = document.querySelector<HTMLIFrameElement>('.reader-panel iframe')
      const source = iframe?.contentWindow
      if (!source) throw new Error('reader iframe unavailable')
      window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'SELECTION', anchor: 'page:1:text:0-15', quote: 'Scriptor Reader' },
        origin: window.location.origin,
        source,
      }))
    })

    const annotation = reader.getByRole('dialog', { name: 'Annotate selection', exact: true })
    await expect(annotation).toBeVisible()
    await expect.poll(() => annotation.evaluate(element => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const context = canvas.getContext('2d')!
      context.fillStyle = getComputedStyle(element).backgroundColor
      context.fillRect(0, 0, 1, 1)
      return context.getImageData(0, 0, 1, 1).data[3]
    })).toBe(255)
    await expect(annotation.locator('.annotation-popover__swatch-label')).toHaveText(['Yellow', 'Green', 'Blue', 'Pink'])
    await expect(annotation.locator('.annotation-popover__swatch[aria-pressed="true"]')).toHaveCount(1)
    await annotation.getByRole('button', { name: 'Comment (c)', exact: true }).click()
    await expect(annotation.getByPlaceholder('Add a comment…')).toBeVisible()
    await expect.poll(() => annotation.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await captureElement(page, annotation, 'visual-reader-annotation.png')
  })

  test('Tasks panel evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open tasks panel')
    const tasks = page.getByRole('dialog', { name: 'Tasks', exact: true })
    await expect(tasks).toBeVisible()
    await expect(tasks).toContainText('Collect sources')
    const weekControl = tasks.getByLabel('Week containing', { exact: true })
    await settleLayout(page)
    const weekStyle = await weekControl.evaluate(element => ({
      height: element.getBoundingClientRect().height,
      radius: Number.parseFloat(getComputedStyle(element).borderRadius),
      font: getComputedStyle(element).fontFamily,
      labelFont: getComputedStyle(element.parentElement!).fontFamily,
    }))
    expect(weekStyle.height).toBeGreaterThanOrEqual(44)
    expect(weekStyle.radius).toBeGreaterThan(0)
    expect(weekStyle.font).toBe(weekStyle.labelFont)
    await captureElement(page, tasks, 'visual-tasks-populated.png')
  })

  test('Git mutation confirmation evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open Git panel')
    // Git may be a right-side companion at desktop widths, so role=dialog is
    // not stable across the responsive presentation contract.
    const git = page.locator('.git-panel')
    await expect(git).toBeVisible()
    await expect(git).toContainText('Research Plan.md')
    await settleLayout(page)
    await captureElement(page, git, 'visual-git-status.png')
    const form = git.locator('.git-commit-form')
    await form.getByRole('textbox').fill('test: visual confirmation')
    await form.getByRole('button', { name: 'Commit selected' }).click()
    const confirmation = git.getByRole('alertdialog', { name: 'Confirm Git action' })
    await expect(confirmation).toBeVisible()
    await expect(confirmation).toContainText('Research Plan.md')
    await expect(confirmation).toContainText('test: visual confirmation')
    await captureElement(page, git, 'visual-git-confirmation.png')
  })

  test('note history restore confirmation evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Note history timeline')
    const history = page.getByRole('dialog', { name: 'Note history', exact: true })
    await expect(history).toBeVisible()
    await expect(history.locator('.note-history-revision-markdown')).toContainText('Previous revision')
    await expect(history).toContainText('Compare before restoring')
    await settleLayout(page)
    await captureElement(page, history, 'visual-note-history-comparison.png')
    await history.getByRole('button', { name: 'Restore revision' }).click()
    const confirmation = history.getByRole('group', { name: 'Confirm revision restore' })
    await expect(confirmation).toBeVisible()
    await expect(confirmation.getByRole('button', { name: 'Restore revision' })).toBeVisible()
    await captureElement(page, history, 'visual-history-restore-confirmation.png')
  })

  test('writing targets evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    // Writing targets is deliberately unpinned in the default toolbar. Exercise
    // the supported Tools menu path instead of depending on a customized toolbar.
    await page.getByRole('button', { name: 'Tools', exact: true }).click()
    await page.getByRole('menuitem', { name: /Writing targets/i }).click()
    const targets = page.getByRole('dialog', { name: 'Writing targets', exact: true })
    await expect(targets).toBeVisible()
    await expect(targets).toContainText('Daily word target')
    await expect(targets).toContainText('Today:')
    await expect.poll(() => targets.evaluate((element) => {
      const background = getComputedStyle(element).backgroundColor
      const match = background.match(/^rgba\\([^,]+,[^,]+,[^,]+,\\s*([\\d.]+)\\)$/)
      return match ? Number(match[1]) >= 0.99 : background !== 'transparent'
    })).toBe(true)
    const targetHeader = targets.locator(':scope > header')
    const targetTitle = targetHeader.getByRole('heading', { name: 'Writing targets', exact: true })
    const targetClose = targetHeader.getByRole('button', { name: 'Close', exact: true })
    const [titleBox, closeBox, headerBox] = await Promise.all([
      targetTitle.boundingBox(),
      targetClose.boundingBox(),
      targetHeader.boundingBox(),
    ])
    expect(titleBox).not.toBeNull()
    expect(closeBox).not.toBeNull()
    expect(headerBox).not.toBeNull()
    expect(Math.abs(
      ((titleBox?.y ?? 0) + (titleBox?.height ?? 0) / 2)
      - ((closeBox?.y ?? 0) + (closeBox?.height ?? 0) / 2),
    )).toBeLessThanOrEqual(4)
    expect((closeBox?.x ?? 0) + (closeBox?.width ?? 0)).toBeLessThanOrEqual(
      (headerBox?.x ?? 0) + (headerBox?.width ?? 0) + 1,
    )
    const targetInput = targets.getByRole('spinbutton', { name: 'Daily word target', exact: true })
    await expect.poll(() => targetInput.evaluate((element) => {
      const style = getComputedStyle(element)
      const rect = element.getBoundingClientRect()
      const panel = element.closest('.writing-targets-panel')?.getBoundingClientRect()
      return style.borderTopWidth !== '0px'
        && style.borderRadius !== '0px'
        && style.backgroundColor !== 'transparent'
        && rect.width > 0
        && (!panel || rect.right <= panel.right - 8)
    })).toBe(true)
    await captureElement(page, targets, 'visual-writing-targets.png')
  })

  test('Kanban board evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.getByRole('button', { name: 'Sprint Board.md' }).click()
    await expect(page.locator('.workspace-writing-leaf').getByRole('tab', { name: 'Sprint Board', selected: true })).toBeVisible()
    await openCommandPalette(page)
    await runCommand(page, 'Open kanban board')
    const board = page.getByRole('dialog', { name: 'Sprint Board', exact: true })
    await expect(board).toBeVisible()
    await expect(board).toContainText('Draft release notes')
    await settleLayout(page)
    await captureElement(page, board, 'visual-kanban-populated.png')
  })

  test('Bibliography panel evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Browse bibliography')
    const bibliography = page.getByRole('dialog', { name: 'Bibliography', exact: true })
    await expect(bibliography).toBeVisible()
    await expect(bibliography).toHaveClass(/knowledge-filters-panel/)
    await expect.poll(() => bibliography.evaluate(element => {
      const controls = [...element.querySelectorAll<HTMLElement>('button,input:not([type=checkbox])')]
      const bodyFont = getComputedStyle(document.body).fontFamily
      return controls.length > 0 && controls.every(control => {
        const style = getComputedStyle(control)
        return Number.parseFloat(style.borderRadius) > 0 && style.fontFamily === bodyFont
      })
    })).toBe(true)
    await expect.poll(() => bibliography.locator('input[type=file]').evaluate(element => {
      const style = getComputedStyle(element, '::file-selector-button')
      return Number.parseFloat(style.minHeight) >= 32
        && Number.parseFloat(style.borderRadius) > 0
        && style.fontFamily === getComputedStyle(document.body).fontFamily
    })).toBe(true)
    await expect.poll(() => bibliography.evaluate((element) => {
      const background = getComputedStyle(element).backgroundColor
      const rgba = background.match(/^rgba\\([^,]+,[^,]+,[^,]+,\\s*([\\d.]+)\\)$/)
      return rgba ? Number(rgba[1]) >= 0.99 : background !== 'transparent'
    })).toBe(true)
    await captureElement(page, bibliography, 'visual-bibliography.png')
  })

  test('Snippet catalog evidence', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:snippets-populated', '1')
    })
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Manage snippet catalog')
    const snippets = page.getByRole('dialog', { name: 'Snippet catalog', exact: true })
    await expect(snippets).toBeVisible()
    await expect(snippets.getByRole('button', { name: 'literature-note', exact: true })).toBeVisible()
    await expect(snippets.getByRole('button', { name: 'method-check', exact: true })).toBeVisible()
    await expect(snippets.getByLabel('Name', { exact: true })).toHaveValue('literature-note')
    await expect(snippets.getByLabel('Description', { exact: true })).toHaveValue('Structure a literature finding with its source.')
    await expect(snippets.getByLabel('Content', { exact: true })).toHaveValue(/Finding}\n\nSource:/)
    await expect.poll(() => snippets.evaluate((element) => {
      const background = getComputedStyle(element).backgroundColor
      const rgba = background.match(/^rgba\\([^,]+,[^,]+,[^,]+,\\s*([\\d.]+)\\)$/)
      return rgba ? Number(rgba[1]) >= 0.99 : background !== 'transparent'
    })).toBe(true)
    await settleLayout(page)
    await captureElement(page, snippets, 'visual-snippets.png')
  })

  test('Markdown cheatsheet evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Markdown cheatsheet')
    const cheatsheet = page.getByRole('dialog', { name: 'Markdown cheatsheet', exact: true })
    await expect(cheatsheet).toBeVisible()
    await expect.poll(() => cheatsheet.evaluate((element) => {
      const background = getComputedStyle(element).backgroundColor
      const rgba = background.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/)
      return rgba ? Number(rgba[1]) >= 0.99 : background !== 'transparent'
    })).toBe(true)

    const body = cheatsheet.locator('.cheatsheet-body')
    await expect.poll(() => body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
    await captureElement(page, cheatsheet, 'visual-cheatsheet.png')

    const snippets = body.locator('.cheatsheet-snippet-list li')
    const bottomIndex = await snippets.evaluateAll((elements) => {
      let selected = 0
      let deepestBottom = Number.NEGATIVE_INFINITY
      elements.forEach((element, index) => {
        const bottom = element.getBoundingClientRect().bottom
        if (bottom > deepestBottom) {
          deepestBottom = bottom
          selected = index
        }
      })
      return selected
    })
    const bottomSnippet = snippets.nth(bottomIndex)
    await bottomSnippet.scrollIntoViewIfNeeded()
    await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
    await expect(bottomSnippet).toBeVisible()
    await expect.poll(async () => {
      const [bodyBox, snippetBox] = await Promise.all([body.boundingBox(), bottomSnippet.boundingBox()])
      if (!bodyBox || !snippetBox) return false
      return snippetBox.y >= bodyBox.y - 1
        && snippetBox.y + snippetBox.height <= bodyBox.y + bodyBox.height + 1
    }).toBe(true)
    await captureElement(page, cheatsheet, 'visual-cheatsheet-bottom.png')
  })

  test('Template picker evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'New note from template')
    const picker = page.getByRole('dialog', { name: 'Choose template', exact: true })
    await expect(picker).toBeVisible()
    await expect(page.locator('.modal-backdrop').filter({ has: picker })).toBeVisible()
    await expect(picker.getByRole('option', { name: 'Blank note' })).toBeVisible()
    await expect(picker.getByRole('button', { name: 'Close', exact: true }).locator('svg')).toHaveCount(1)
    const pickerBox = await picker.boundingBox()
    const viewportCenter = await page.evaluate(() => window.innerWidth / 2)
    expect(pickerBox).not.toBeNull()
    expect(Math.abs((pickerBox?.x ?? 0) + (pickerBox?.width ?? 0) / 2 - viewportCenter)).toBeLessThan(4)
    await captureElement(page, picker, 'visual-template-picker.png')
  })

  test('Obsidian import evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Import Obsidian vault')
    const importer = page.getByRole('dialog', { name: 'Import Obsidian vault', exact: true })
    await expect(importer).toBeVisible()
    await captureElement(page, importer, 'visual-obsidian-import.png')
  })

  test('Support panel evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Support Scriptor')
    const support = page.getByRole('dialog', { name: 'Support Scriptor', exact: true })
    await expect(support).toBeVisible()
    await expect(support).toContainText('Licensed under AGPL-3.0-or-later.')
    expect(await support.evaluate(element =>
      element.querySelector('.support-panel-body')!.firstElementChild!.getBoundingClientRect().top
      - element.querySelector('.unified-panel-header')!.getBoundingClientRect().bottom,
    )).toBeGreaterThanOrEqual(12)
    await captureElement(page, support, 'visual-support.png')
  })

  test('Portal panel evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open portal clipboard')
    const portal = page.locator('.portal-panel')
    await expect(portal).toBeVisible()
    const scrollOwner = portal.locator('.unified-panel-body')
    const actions = portal.locator('.portal-item-actions button')
    expect(await actions.count()).toBeGreaterThan(0)
    for (const button of await actions.all()) {
      const style = await button.evaluate(element => ({ height: element.getBoundingClientRect().height, radius: Number.parseFloat(getComputedStyle(element).borderRadius) }))
      expect(style.height).toBeGreaterThanOrEqual(36)
      expect(style.radius).toBeGreaterThan(0)
    }
    await captureElement(page, portal, 'visual-portal.png')
    await portal.getByRole('button', { name: 'New item' }).click()
    await expect.poll(() => scrollOwner.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)

    await scrollOwner.evaluate((element) => { element.scrollTop = element.scrollHeight })
    const pinOption = portal.getByText('Pin for quick invoke bar and shortcut palette', { exact: true })
    const addItem = portal.getByRole('button', { name: 'Add item', exact: true })
    await expect(pinOption).toBeInViewport()
    await expect(addItem).toBeInViewport()
    const pinGeometry = await portal.locator('.portal-form > .diagnostics-opt-in').evaluate(element => {
      const checkbox = element.querySelector('input')!.getBoundingClientRect()
      const text = element.querySelector('span')!.getBoundingClientRect()
      const label = element.getBoundingClientRect()
      return { height: label.height, checkboxWidth: checkbox.width, checkboxHeight: checkbox.height,
        center: Math.abs((checkbox.top + checkbox.bottom - text.top - text.bottom) / 2),
        gap: text.left - checkbox.right }
    })
    expect(pinGeometry.height).toBeGreaterThanOrEqual(44)
    expect(pinGeometry.checkboxWidth).toBe(16)
    expect(pinGeometry.checkboxHeight).toBe(16)
    expect(pinGeometry.center).toBeLessThanOrEqual(1)
    expect(pinGeometry.gap).toBeGreaterThanOrEqual(8)
    await captureElement(page, portal, 'visual-portal-form.png')
  })

  test('Quick capture panel evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Quick capture (scratchpad & todos)')
    const capture = page.locator('.quick-capture-panel')
    await expect(capture).toBeVisible()
    for (const name of ['Save to inbox', 'Insert into open note', 'Add']) {
      await expect(capture.getByRole('button', { name, exact: true })).toHaveClass(/toolbar-button/)
    }
    await expect(capture.getByRole('button', { name: 'Save to inbox' })).toBeDisabled()
    await expect(capture.getByRole('button', { name: 'Insert into open note' })).toBeDisabled()
    await capture.getByRole('textbox', { name: 'Quick capture scratchpad', exact: true }).fill(
      'Capture the release-review follow-up and turn the strongest point into a note.',
    )
    const scratchpad = capture.getByRole('textbox', { name: 'Quick capture scratchpad', exact: true })
    await expect.poll(() => scratchpad.evaluate((element) => {
      const style = getComputedStyle(element)
      const rect = element.getBoundingClientRect()
      const parent = element.parentElement?.getBoundingClientRect()
      return style.borderTopWidth !== '0px'
        && style.borderRadius !== '0px'
        && style.backgroundColor !== 'transparent'
        && rect.width > 0
        && (!parent || rect.right <= parent.right + 1)
    })).toBe(true)
    await expect(capture.getByRole('button', { name: 'Add', exact: true })).toBeDisabled()
    const entry = capture.getByRole('textbox', { name: 'New task', exact: true })
    await entry.fill('Review visual evidence before release')
    await entry.press('Enter')
    const todo = capture.getByRole('textbox', { name: /Task text:/ }).first()
    await expect(todo).toHaveValue('Review visual evidence before release')
    await expect(todo).toHaveJSProperty('tagName', 'TEXTAREA')
    await expect(entry).toHaveValue('')
    await expect(entry).toBeFocused()
    await expect.poll(() => todo.evaluate((element) => {
      const style = getComputedStyle(element)
      return element.getBoundingClientRect().height >= 36
        && style.borderRadius !== '0px'
        && style.fontFamily === getComputedStyle(document.body).fontFamily
        && style.backgroundColor !== 'transparent'
    })).toBe(true)
    await todo.focus()
    await expect.poll(() => todo.evaluate((element) => {
      const style = getComputedStyle(element)
      return style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 2
    })).toBe(true)
    await todo.evaluate((element) => {
      const input = element as HTMLInputElement
      input.blur()
      input.scrollLeft = 0
    })
    await expect.poll(() => todo.evaluate((element) => (element as HTMLInputElement).scrollLeft)).toBe(0)
    const todoRow = capture.locator('.quick-todo-list li').first()
    const todoActions = todoRow.locator('.quick-todo-actions')
    await expect(todoActions).toBeVisible()
    await expect.poll(() => todoRow.evaluate((element) => {
      const input = element.querySelector('textarea')
      const actions = element.querySelector('.quick-todo-actions')
      if (!(input instanceof HTMLElement) || !(actions instanceof HTMLElement)) return false
      const inputRect = input.getBoundingClientRect()
      const actionRect = actions.getBoundingClientRect()
      return inputRect.width >= 220
        && actionRect.top >= inputRect.bottom - 1
        && element.scrollWidth <= element.clientWidth + 1
    })).toBe(true)
    await expect(capture).toContainText('Tasks')
    const scratchpadField = capture.locator('.scratchpad-editor')
    const scratchpadActions = capture.locator('.quick-capture-actions')
    await expect.poll(() => Promise.all([scratchpadField.boundingBox(), scratchpadActions.boundingBox()])
      .then(([editor, actions]) => Boolean(editor && actions && actions.y >= editor.y + editor.height - 1))).toBe(true)
    await expect(capture.getByRole('button', { name: 'Add sticky note', exact: true })).toBeInViewport({ ratio: 1 })
    await captureElement(page, capture, 'visual-quick-capture.png')

    await todoRow.getByRole('button', { name: 'Mark task complete: Review visual evidence before release', exact: true }).click()
    await expect(todoRow).toHaveClass(/done/)
    await expect.poll(() => todo.evaluate((element) => getComputedStyle(element).textDecorationLine)).toContain('line-through')
    await page.setViewportSize({ width: 320, height: 900 })
    await todo.scrollIntoViewIfNeeded()
    await expect.poll(() => todo.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
    await expect.poll(() => todoRow.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    await captureElement(page, capture, 'visual-quick-capture-320.png')
  })

  test('sticky-note overlay evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Quick capture (scratchpad & todos)')
    const capture = page.locator('.quick-capture-panel')
    await expect(capture).toBeVisible()
    await capture.getByRole('button', { name: 'Add sticky note', exact: true }).click()
    await capture.getByRole('button', { name: 'Close Quick capture', exact: true }).click()
    await expect(capture).toBeHidden()

    const toolbar = page.locator('.editor-toolbar')
    const layer = page.locator('.sticky-notes-layer[aria-label="Sticky notes"]')
    // Adding a sticky intentionally reveals the layer immediately. Exercise the
    // real Tools-menu round trip instead of asking to show an already-visible
    // layer and falling back to an impossible stale menu assumption.
    await expect(layer).toBeVisible()
    await toolbar.getByRole('button', { name: 'Tools', exact: true }).click()
    const hideToggle = page.getByRole('menuitem', { name: /^Hide (?:sticky notes(?: layer)?|stickies)$/i })
    await expect(hideToggle).toBeVisible()
    await hideToggle.click()
    await expect(layer).toBeHidden()

    await toolbar.getByRole('button', { name: 'Tools', exact: true }).click()
    const showToggle = page.getByRole('menuitem', { name: /^Show (?:sticky notes(?: layer)?|stickies)$/i })
    await expect(showToggle).toBeVisible()
    await showToggle.click()
    await expect(layer).toBeVisible()
    const sticky = layer.locator('.sticky-note-card')
    await expect(sticky).toHaveCount(1)
    await expect(sticky.getByLabel('Sticky note title')).toHaveValue('Sticky')
    await expect.poll(() => sticky.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return rect.left >= 0 && rect.top >= 0
        && rect.right <= window.innerWidth && rect.bottom <= window.innerHeight
    })).toBe(true)
    await captureVisual(page, 'visual-sticky-note-overlay.png')
  })

  test('Built-in modules evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open built-in modules')
    const modules = page.getByRole('dialog', { name: 'Built-in modules', exact: true })
    await expect(modules).toBeVisible()
    await expect(modules.getByText('Feature set:')).toBeVisible()
    expect(await modules.evaluate(element =>
      element.querySelector('.plugin-marketplace-link')!.getBoundingClientRect().top
      - element.querySelector('.plugin-manager-header')!.getBoundingClientRect().bottom,
    )).toBeGreaterThanOrEqual(12)
    await captureElement(page, modules, 'visual-built-in-modules.png')
  })

  test('Performance HUD evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Show performance HUD')
    const hud = page.locator('.perf-hud-overlay')
    await expect(hud).toBeVisible()
    await expect(hud).toContainText('Vault open')
    await expect.poll(() => hud.evaluate((element) => {
      const value = getComputedStyle(element).backgroundColor
      const match = value.match(/^rgba?\((?:[^,]+,){3}\s*([\d.]+)\)$/)
      return match ? Number(match[1]) : 1
    })).toBeGreaterThanOrEqual(0.95)
    await captureElement(page, hud, 'visual-performance-hud.png')
  })

  test('Google integration settings evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.locator('header.topbar').getByRole('button', { name: 'Settings', exact: true }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings).toBeVisible()
    await settings.getByRole('tab', { name: 'Integrations', exact: true }).click()

    const google = settings.locator('.google-integration-settings')
    await expect(google).toBeVisible()
    await expect(google.locator('h3')).toBeVisible()
    await expect(google).toContainText('Google')
    await expect(google).toContainText('Gmail')
    // First-use OAuth is accessible before expanding advanced sync options.
    await expect(google.locator('details.google-calendar-options > summary')).toBeVisible()
    await expect(google.getByRole('button', { name: /Connect Google|Reconnect/ }).first()).toBeVisible()
    await expect(google.getByRole('checkbox')).toHaveCount(0)
    await settleLayout(page)

    await captureElement(page, settings, 'visual-settings-integrations-google.png')
  })

  test('populated Inbox evidence', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:inbox-notes', '1')
    })
    await openVisualWorkspace(page)

    const vault = page.getByRole('complementary', { name: 'Vault' })
    const inboxButton = vault.getByRole('button', { name: /Inbox/ })
    await expect(inboxButton.locator('.inbox-badge')).toHaveText('2')
    await inboxButton.click()

    const inbox = vault.getByRole('region', { name: 'Inbox' })
    await expect(inbox).toBeVisible()
    await expect(inbox).toContainText('Inbox (2)')
    await expect(inbox).toContainText('Research Plan')
    await expect(inbox).toContainText('Field Notes')
    await settleLayout(page)

    await captureElement(page, vault, 'visual-inbox-populated.png')
  })

  test('rename dry-run rewrite evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page
      .locator('.virtual-note-list')
      .getByRole('button', { name: 'Research Plan.md', exact: true })
      .click({ button: 'right' })
    const rename = page.getByRole('dialog', { name: 'Rename note', exact: true })
    await expect(rename).toBeVisible()
    await rename.getByRole('textbox', { name: 'New filename' }).fill('Research Plan Renamed')
    await rename.getByRole('button', { name: 'Dry run', exact: true }).click()
    const preview = rename.locator('.rename-preview')
    await expect(preview).toContainText('2 link edits across 2 files')
    await expect(preview).toContainText('Field Notes.md')
    await expect(preview).toContainText('Methodology.md')
    await settleLayout(page)
    await captureElement(page, rename, 'visual-rename-preview.png')
  })

  test('Explore notes tab evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Explore notes')
    const workbench = page.getByRole('dialog', { name: 'Explore notes', exact: true })
    await expect(workbench).toBeVisible()

    const states = [
      { tab: 'Views', text: 'Modified this week', image: 'visual-knowledge-views.png' },
      { tab: 'Collections', text: 'Research notes', image: 'visual-knowledge-collections.png' },
      { tab: 'Tags', text: '#research', image: 'visual-knowledge-tags.png' },
      { tab: 'Discover', text: 'Open knowledge graph', image: 'visual-knowledge-discover.png' },
    ] as const

    for (const state of states) {
      const tab = workbench.getByRole('tab', { name: state.tab, exact: true })
      await tab.click()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      await expect(workbench).toContainText(state.text)
      if (state.tab === 'Discover') await expect(workbench.locator('.knowledge-discover-actions button')).toHaveCount(1)
      if (state.tab === 'Collections') {
        await expect(workbench).not.toContainText(/Cannot read properties|Search failed/)
      }
      await settleLayout(page)
      await captureElement(page, workbench, state.image)
    }
  })

  test('Gmail manager disconnected-state evidence', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('e2e:enable-gmail-plugin', '1')
      window.localStorage.setItem('scriptor:plugins:consent', JSON.stringify({
        schemaVersion: 1,
        savedAt: '2026-09-07T12:00:00.000Z',
        data: {
          'scriptor.gmail-manager': {
            grantedPermissions: ['read', 'write-approved'],
            allowedVaultIds: ['screenshot-vault'],
            networkAccess: 'blocked',
            allowlistedHosts: [],
            reviewedAt: '2026-09-07T12:00:00.000Z',
          },
        },
      }))
    })
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open Gmail Manager')
    const gmail = page.locator('.gmail-manager-panel')
    await expect(gmail).toBeVisible()
    await expect(gmail).toContainText('Gmail is not connected')
    await expect(gmail.getByRole('searchbox')).toHaveCount(0)
    await expect(gmail.getByRole('button', { name: 'Search or refresh messages' })).toHaveCount(0)
    await expect(gmail.getByRole('button', { name: 'Connect with Google' })).toBeEnabled()
    await captureElement(page, gmail, 'visual-gmail-disconnected.png')
  })

  test('top-bar customization and color-palette surfaces evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.getByRole('button', { name: 'Customize top bar actions' }).click()
    const customizer = page.getByRole('dialog', { name: 'Customize top bar actions', exact: true })
    await expect(customizer).toBeVisible()
    await expect.poll(() => customizer.evaluate((element) => {
      const value = getComputedStyle(element).backgroundColor
      const match = value.match(/^rgba?\((?:[^,]+,){3}\s*([\d.]+)\)$/)
      return match ? Number(match[1]) : 1
    })).toBeGreaterThanOrEqual(0.95)
    await captureElement(page, customizer, 'visual-topbar-customizer.png')
    const paletteToggle = customizer.getByRole('checkbox', { name: 'Color palettes' })
    if (!(await paletteToggle.isChecked())) await paletteToggle.check()
    await page.keyboard.press('Escape')
    const paletteButton = page.getByRole('button', { name: 'Color palettes', exact: true })
    await expect(paletteButton).toBeVisible()
    await paletteButton.click()
    const palettes = page.getByRole('dialog', { name: 'Color palettes', exact: true })
    await expect(palettes).toBeVisible()
    const createPalette = palettes.getByRole('button', { name: 'Create Custom Palette', exact: true })
    await expect(createPalette).toBeVisible()
    await captureElement(page, palettes, 'visual-color-palettes.png')

    await createPalette.click()
    const themeCustomizer = page.getByRole('dialog', { name: 'Color theme editor', exact: true })
    await expect(themeCustomizer).toBeVisible()
    await expect(themeCustomizer.getByRole('heading', { name: 'Create a color theme', exact: true })).toBeVisible()
    await expect(themeCustomizer.getByRole('button', { name: 'Create New Theme', exact: true })).toBeVisible()
    await expect(themeCustomizer.locator('.category-toggle button')).toHaveText(['Dark', 'Light', 'Contrast'])
    await captureElement(page, themeCustomizer, 'visual-theme-customizer.png')
  })


  test('Command palette grouped-search evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)

    const palette = page.getByRole('dialog', { name: 'Command palette', exact: true })
    await expect(palette).toBeVisible()
    const search = palette.getByRole('searchbox')
    await search.fill('notes')
    await expect(palette.getByRole('option').first()).toBeVisible()
    await expect(palette.getByText('Commands', { exact: true })).toBeVisible()
    await expect(palette.getByText('Notes', { exact: true })).toBeVisible()
    await expect.poll(() => palette.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await captureElement(page, palette, 'visual-command-palette.png')
  })

  test('Publish preflight and print-layout evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.locator('.workspace-mode-strip').getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Export & publish' })).toHaveCount(0)
    await openCommandPalette(page)
    await runCommand(page, 'Open publish center')

    const publish = page.getByRole('dialog', { name: 'Export & publish', exact: true })
    await expect(publish).toBeVisible()
    await publish.getByRole('combobox', { name: 'Export format' }).selectOption('pdf-print')
    await publish.getByRole('button', { name: 'Preview export', exact: true }).click()

    await expect(publish.getByRole('heading', { name: 'Preflight preview', exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(publish.locator('.publish-command-preview')).toContainText('pandoc', { ignoreCase: true })
    await expect(publish.locator('.print-preview-pages')).toBeVisible()
    await captureElement(page, publish, 'visual-publish-preflight.png')

    const printPreview = publish.locator('.print-preview-pages')
    const firstPage = printPreview.getByLabel('Page 1')
    await expect(firstPage).toBeVisible()
    // A whole paper page is taller than this viewport. Align its header,
    // rather than centering the entire page and cropping the heading above it.
    await publish.locator('.unified-panel-body').evaluate(body => {
      const paperHeader = body.querySelector('.print-preview-page-header')!
      const offset = paperHeader.getBoundingClientRect().top - body.getBoundingClientRect().top
      body.scrollTop += offset - 16
    })
    expect(await firstPage.locator('.print-preview-page-header').evaluate(header =>
      header.getBoundingClientRect().top - header.closest('.unified-panel-body')!.getBoundingClientRect().top,
    )).toBeGreaterThanOrEqual(12)
    await captureElement(page, publish, 'visual-publish-print-preview.png')
  })

  test('Settings appearance, workspace, and shortcuts evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.locator('header.topbar').getByRole('button', { name: 'Settings', exact: true }).click()

    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings).toBeVisible()
    const states = [
      { tab: 'Appearance', image: 'visual-settings-appearance.png' },
      { tab: 'Workspace', image: 'visual-settings-workspace.png' },
      { tab: 'Shortcuts', image: 'visual-settings-shortcuts.png' },
    ] as const

    for (const state of states) {
      const tab = settings.getByRole('tab', { name: state.tab, exact: true })
      await tab.click()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      const body = settings.locator('.unified-panel-body')
      await expect.poll(() => body.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
      if (state.tab === 'Workspace') {
        const presetRows = await settings.locator('.layout-preset-item').evaluateAll(items => items.map(item => Math.round(item.getBoundingClientRect().top)))
        expect(presetRows).toHaveLength(8)
        expect(new Set(presetRows).size).toBe(2)
        expect(presetRows.slice(0, 4).every(top => top === presetRows[0])).toBe(true)
        expect(presetRows.slice(4).every(top => top === presetRows[4])).toBe(true)
        // The active saved layout must be the initial preview selection, not
        // an arbitrary Zen alternative that users could mistake for current.
        // The word "Current" is part of the label's accessible name. A
        // currently applied preset (if one matches) must be selected, but a
        // custom layout is allowed to have no matching built-in preset.
        const applied = settings.locator('.layout-preset-choice').filter({ has: settings.locator('small:text-is("Current")') })
        if (await applied.count()) {
          await expect(applied).toHaveCount(1)
          await expect(applied.locator('input[type="radio"]')).toBeChecked()
        }
        // VIS-016: "Author Current" must not split the template name.
        // The radio's computed name can include the separate Current badge.
        // Locate the visible Author tile directly, then measure its name.
        const author = settings.locator('.layout-preset-choice:has(> span:text-is("Author"))')
        await expect(author).toHaveCount(1)
        const nameLines = await author.locator(':scope > span').evaluate(element => {
          const range = document.createRange()
          range.selectNodeContents(element)
          return range.getClientRects().length
        })
        expect(nameLines, 'Author template name must remain on one visual line').toBe(1)
        const current = author.locator(':scope > small')
        if (await current.count()) {
          const geometry = await author.evaluate(element => {
            const name = element.querySelector('span')!.getBoundingClientRect()
            const status = element.querySelector('small')!.getBoundingClientRect()
            return { nameBottom: name.bottom, statusTop: status.top }
          })
          expect(geometry.statusTop, 'Current status follows the name without collision').toBeGreaterThanOrEqual(geometry.nameBottom - 1)
        }
      }
      if (state.tab === 'Shortcuts') {
        await expect(settings.locator('.shortcut-table')).toHaveClass(/shortcut-table--no-actions/)
        await expect(settings.getByRole('columnheader', { name: 'Actions' })).toHaveCount(0)
      }
      await captureElement(page, settings, state.image)
    }
  })

  test('Backup and recovery settings evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.locator('header.topbar').getByRole('button', { name: 'Settings', exact: true }).click()

    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings).toBeVisible()
    const generalTab = settings.getByRole('tab', { name: 'General', exact: true })
    await generalTab.click()
    await expect(generalTab).toHaveAttribute('aria-selected', 'true')

    const backup = settings.locator('[data-help-topic="backups"]')
    await backup.scrollIntoViewIfNeeded()
    await expect(backup.getByRole('heading', { name: 'Backup', exact: true })).toBeVisible()
    await expect(backup.getByRole('button', { name: 'Back up now' })).toBeVisible()
    const options = backup.locator('details.backup-options')
    if (await options.getAttribute('open') === null) await options.locator('summary').click()
    await expect(backup.getByText('Enable scheduled backups', { exact: true })).toBeVisible()
    await expect(backup.getByText(/Backup folder outside this vault/)).toBeVisible()
    await expect.poll(() => backup.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    // Schedule options may extend beyond the viewport. Capture the bounded,
    // scrollable Settings dialog rather than requiring a long form to fully fit.
    const inventory = settings.locator('section[aria-labelledby="recovery-center-title"]')
    await expect(inventory).toContainText('1 reported')
    await expect(inventory).not.toContainText('items reported by the current-vault source')
    await captureElement(page, settings, 'visual-settings-backups.png')
  })

  test('Vault health dashboard evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open vault health')

    const health = page.getByRole('dialog', { name: 'Vault health', exact: true })
    await expect(health).toBeVisible()
    await expect(health).toContainText('Vault health')
    await expect(health).toContainText(/Vault looks healthy|issue/)
    await expectFullyInViewport(page, '.health-dashboard')
    await expectDirectChildrenBounded(health.locator('.unified-panel-body'))
    await expectNoHorizontalOverflow(page)
    await captureElement(page, health, 'visual-vault-health-dashboard.png')
  })

  test('Vault health dashboard stays bounded at compact width', async ({ page }) => {
    await page.setViewportSize({ width: 720, height: 800 })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    // At the mobile breakpoint the editor is the active pane and the vault list
    // is intentionally mounted but hidden. Hydration must not require a hidden
    // sibling pane to be visible before opening a modal from the palette.
    await waitForWorkspace(page, { allowHiddenVaultList: true })
    await settleLayout(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open vault health')

    const health = page.getByRole('dialog', { name: 'Vault health', exact: true })
    await expect(health).toBeVisible()
    await expectFullyInViewport(page, '.health-dashboard')
    await expectDirectChildrenBounded(health.locator('.unified-panel-body'))
    await expectNoHorizontalOverflow(page)
    await captureElement(page, health, 'visual-vault-health-dashboard-720.png')
  })

  test('Canvas export menu evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Open canvas')

    const canvas = page.getByRole('dialog', { name: 'Canvas board', exact: true })
    await expect(canvas).toBeVisible({ timeout: 15_000 })
    await canvas.getByRole('button', { name: 'Add first card', exact: true }).click()
    const exportButton = canvas.getByRole('button', { name: 'Export', exact: true })
    await expect(exportButton).toBeEnabled()
    await exportButton.click()
    const exportMenu = page.getByRole('menu', { name: 'Export', exact: true })
    await expect(exportMenu).toBeVisible()
    await expect(exportMenu.getByRole('menuitem').first()).toBeVisible()
    await captureVisual(page, 'visual-canvas-export-menu.png')
  })

  test('supplemental CodeMirror light and dark workspace evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.locator('.editor-toolbar').getByRole('button', { name: 'Tools', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Switch to CodeMirror editor' }).click()
    await expect(page.locator('.cm-editor .cm-content')).toBeVisible()
    await expect(page.locator('.cm-content')).toContainText('Research Plan')
    await captureVisual(page, 'visual-codemirror-workspace-light.png')

    await page.locator('header.topbar').getByRole('button', { name: /Switch to dark appearance/ }).click()
    await expect(page.locator('html')).toHaveAttribute('data-appearance', 'dark')
    const colorHealth = await page.locator('.inspector-panel').evaluate(panel => {
      const active = panel.querySelector('.inspector-preset-row button.active')
      const health = panel.querySelector('.widget-action')
      const title = panel.querySelector('.widget-card h3')
      if (!active || !health || !title) return null
      return {
        active: getComputedStyle(active).color,
        status: getComputedStyle(health).color,
        heading: getComputedStyle(title).color,
      }
    })
    expect(colorHealth).not.toBeNull()
    expect(colorHealth?.active).toBe(colorHealth?.heading)
    expect(colorHealth?.status).toBe(colorHealth?.heading)
    await expect(page.locator('.cm-editor .cm-content')).toBeVisible()
    await captureVisual(page, 'visual-codemirror-workspace-dark.png')
  })

  test('supplemental narrow CodeMirror zoom comparison evidence', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await waitForWorkspace(page, { allowHiddenVaultList: true })
    await page.locator('.editor-toolbar').getByRole('button', { name: 'Tools', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Switch to CodeMirror editor' }).click()
    await expect(page.locator('.cm-editor .cm-content')).toBeVisible()
    await captureVisual(page, 'visual-codemirror-375-default-100.png')

    await page.keyboard.press('Control+0')
    await expect.poll(() => page.locator('body').evaluate((element) => getComputedStyle(element).zoom)).toBe('1')
    await expect(page.locator('.cm-editor .cm-content')).toBeVisible()
  })

  test('supplemental Reader and Kanban workspace context evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await page.getByRole('button', { name: 'Research Paper.pdf' }).click()
    const reader = page.locator('.reader-panel')
    const frame = reader.locator('iframe[title*="Research Paper.pdf"]')
    await expect(frame).toBeVisible()
    const viewer = frame.contentFrame()
    await expect(viewer.locator('#loading')).toBeHidden({ timeout: 30_000 })
    await expect(viewer.locator('#text-layer')).toContainText('Scriptor Reader', { timeout: 30_000 })
    await expect(viewer.locator('#page-shell')).toBeVisible()
    await expect.poll(() => page.locator('.vault-nav-label').evaluateAll(labels =>
      labels.length === 2 && labels.every(label => label.scrollWidth <= label.clientWidth + 1))).toBe(true)
    await captureVisual(page, 'visual-reader-pdf-workspace.png')
    await reader.getByRole('button', { name: 'Close' }).click()

    await page.getByRole('button', { name: 'Sprint Board.md' }).click()
    await openCommandPalette(page)
    await runCommand(page, 'Open kanban board')
    const board = page.getByRole('dialog', { name: 'Sprint Board', exact: true })
    await expect(board).toContainText('Draft release notes')
    await captureVisual(page, 'visual-kanban-workspace.png')
  })

  test('supplemental import and rename dialog context evidence', async ({ page }) => {
    await openVisualWorkspace(page)
    await openCommandPalette(page)
    await runCommand(page, 'Import Obsidian vault')
    const importer = page.getByRole('dialog', { name: 'Import Obsidian vault', exact: true })
    await expect(importer).toBeVisible()
    await captureVisual(page, 'visual-obsidian-import-workspace.png')
    await importer.getByRole('button', { name: 'Cancel' }).click()

    await page.locator('.virtual-note-list')
      .getByRole('button', { name: 'Research Plan.md', exact: true })
      .click({ button: 'right' })
    const rename = page.getByRole('dialog', { name: 'Rename note', exact: true })
    await expect(rename).toBeVisible()
    await captureVisual(page, 'visual-rename-workspace.png')
  })

  test.describe('coarse-pointer workspace', () => {
    test.use({ hasTouch: true, isMobile: true })

    test('320px touch targets and top actions evidence', async ({ page }) => {
      await openMobileWorkspace(page, 320, 900)
      await expect(page.locator('header.topbar').getByRole('button', { name: 'Settings' })).toBeVisible()
      await expect(page.locator('.tabs-row').getByRole('button', { name: 'Close Research Plan' })).toBeVisible()
      await expectNoHorizontalOverflow(page)
      await captureVisual(page, 'visual-mobile-touch-320.png')
    })
  })

})
