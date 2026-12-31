import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createRequire } from 'node:module'

import { selectGitPanelState } from '../src/lib/gitPanelState'
import type { GitStatus } from '../src/types/vault'
import { launchApp, openCommandPalette, runCommand, settleLayout, waitForWorkspace } from './helpers'

const OPEN_GIT = 'Open Git panel'
const OPEN_READER = 'Open reader'
const OPEN_TASKS = 'Open tasks panel'
const OPEN_KANBAN = 'Open kanban board'
const nodeRequire = createRequire(import.meta.url)
const axeScript = createRequire(nodeRequire.resolve('@axe-core/cli')).resolve('axe-core/axe.min.js')

const READY_STATUS: GitStatus = {
  is_repo: true,
  branch: 'main',
  changed_files: [],
  clean: true,
  ahead: 0,
  behind: 0,
  has_upstream: true,
  has_conflicts: false,
  conflicted_files: [],
}

/** Opens the Git panel through the same command-palette flow used by users. */
async function openGitPanel(page: Page) {
  await launchApp(page)
  await settleLayout(page)
  await openCommandPalette(page)
  await runCommand(page, OPEN_GIT)
  const panel = page.getByRole('dialog', { name: 'Git', exact: true })
  await expect(panel).toBeVisible({ timeout: 45_000 })
  return panel
}

test('a healthy vault keeps its detailed metrics available when the inspector is opted into', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('scriptor:workspace-chrome',
    JSON.stringify({ schemaVersion: 1, data: { inspectorCollapsed: false, showInspectorHealth: true } })))
  await launchApp(page)
  await waitForWorkspace(page)
  const inspector = page.locator('#inspector-panel-inspector')
  await expect(inspector.getByRole('heading', { name: 'Vault health', exact: true })).toBeVisible()
  await expect(inspector.locator('.widget-action')).toHaveText('Good')
  const details = inspector.locator('details.inspector-health-breakdown')
  await expect(details).toBeVisible()
  await expect(details).not.toHaveAttribute('open', '')
  await expect(details.getByText('Broken links', { exact: true })).toBeHidden()
  await details.locator('summary').click()
  await expect(details.getByText('Broken links', { exact: true })).toBeVisible()
  await expect(details.locator('.metric-grid .metric')).toHaveCount(8)
})

test.describe('Git panel state selector', () => {
  test('distinguishes loading, idle, error, non-repository, and ready states', () => {
    expect(selectGitPanelState(null, null, true)).toBe('loading')
    expect(selectGitPanelState(null, null, false)).toBe('not-repository')
    expect(selectGitPanelState(null, 'bridge unavailable', false)).toBe('error')
    expect(selectGitPanelState(READY_STATUS, 'bridge unavailable', true)).toBe('loading')
    expect(selectGitPanelState({ ...READY_STATUS, is_repo: false }, null, false)).toBe('not-repository')
    expect(selectGitPanelState(READY_STATUS, null, false)).toBe('ready')
  })
})

test.describe('Coarse-pointer workspace', () => {
  test.use({ viewport: { width: 320, height: 900 }, hasTouch: true, isMobile: true })

  test('primary mobile controls retain 44px targets without hiding top actions', async ({ page }) => {
    await launchApp(page)
    const controls = [
      page.locator('header.topbar').getByRole('button', { name: 'Settings' }),
      page.locator('header.topbar').getByRole('button', { name: 'Help & guides' }),
      page.locator('header.topbar').getByRole('button', { name: 'Customize top bar actions' }),
      page.locator('.tabs-row').getByRole('button', { name: 'Close Research Plan' }),
      page.locator('.editor-toolbar').getByRole('button', { name: 'Source' }),
      page.locator('.editor-toolbar').getByRole('button', { name: 'Split' }),
      page.locator('.editor-toolbar').getByRole('button', { name: 'Preview' }),
    ]
    for (const control of controls) {
      await expect(control).toBeVisible()
      const box = await control.boundingBox()
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44)
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
    }
    await expect.poll(() => page.locator('.top-actions').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    await expect(page.getByRole('navigation', { name: 'Mobile workspace navigation' }).getByRole('button', { name: 'More' })).toBeVisible()
  })
})

test.describe('Frontend polish regressions', () => {
  test('fresh narrow workspaces keep full-size text and controls', async ({ page }) => {
    for (const width of [320, 375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await launchApp(page)
      await expect.poll(() => page.locator('body').evaluate((body) => getComputedStyle(body).zoom)).toBe('1')
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    }
  })

  test('document tab arrows move focus with selection', async ({ page }) => {
    await launchApp(page)
    await page.getByRole('button', { name: 'Field Notes.md' }).click()
    const documentTabs = page.getByRole('group', { name: 'Editor tabs', exact: true })
    const selected = documentTabs.getByRole('tab', { name: 'Field Notes', exact: true, selected: true })
    // Opened notes have one owner: the editor tab bar, not a second leaf strip.
    await expect(page.locator('.workspace-group-heading.primary').getByRole('tab', { name: 'Field Notes.md' })).toHaveCount(0)
    await expect(selected).toBeVisible()
    await selected.focus()
    await selected.press('ArrowLeft')
    const research = documentTabs.getByRole('tab', { name: 'Research Plan', exact: true, selected: true })
    await expect(research).toBeFocused()
  })

  test('Reader fills its panel and Kanban exposes readable statuses', async ({ page }) => {
    await launchApp(page)
    await page.getByRole('button', { name: 'Research Paper.pdf' }).click()
    const reader = page.locator('.reader-panel')
    await expect(reader.locator('iframe')).toBeVisible()
    await expect.poll(() => reader.evaluate((panel) => {
      const body = panel.querySelector('.unified-panel-body')!.getBoundingClientRect()
      const frame = panel.querySelector('iframe')!.getBoundingClientRect()
      return frame.height / body.height
    })).toBeGreaterThan(0.75)
    await reader.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('button', { name: 'Sprint Board.md' }).click()
    await openCommandPalette(page)
    await runCommand(page, OPEN_KANBAN)
    const board = page.getByRole('dialog', { name: 'Sprint Board', exact: true })
    await expect(board.locator('.kanban-card__status[title="Open"]')).toHaveCount(1)
    await expect(board.locator('.kanban-card__status[title="In Progress"]')).toHaveCount(1)
    await expect(board.locator('.kanban-card__status[title="Done"]')).toHaveCount(1)
  })

  test('non-board notes offer an explicit new-board path without rewriting the note', async ({ page }) => {
    await launchApp(page)
    await openCommandPalette(page)
    await runCommand(page, OPEN_KANBAN)
    const board = page.getByRole('dialog', { name: 'Kanban', exact: true })
    await expect(board.getByRole('button', { name: 'Create a new board' })).toBeVisible()
    await board.getByRole('button', { name: 'Create a new board' }).click()
    await expect(page.getByRole('tab', { name: 'Kanban Board', selected: true })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Research Plan' })).toBeVisible()
  })

  test('writing inspector puts the note outline ahead of health and publishing cards', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('scriptor:workspace-chrome',
      JSON.stringify({ schemaVersion: 1, data: { inspectorCollapsed: false, showInspectorHealth: true } })))
    await launchApp(page)
    const inspector = page.locator('.inspector-panel')
    const outline = inspector.getByRole('heading', { name: 'Outline', exact: true })
    const health = inspector.getByRole('heading', { name: 'Vault health', exact: true })
    await expect(outline).toBeVisible()
    await expect(health).toBeVisible()
    const positions = await Promise.all([outline, health].map((item) => item.evaluate((element) => element.getBoundingClientRect().top)))
    expect(positions[0]).toBeLessThan(positions[1]!)
  })

  test('document tabs and Kanban lists meet their declared ARIA ownership', async ({ page }) => {
    await launchApp(page)
    await page.getByRole('button', { name: 'Field Notes.md' }).click()
    await page.addScriptTag({ path: axeScript })
    const audit = () => page.evaluate(async () => {
      const axe = (window as Window & { axe: { run: (root: Document, options: unknown) => Promise<{ violations: Array<{ id: string }> }> } }).axe
      const result = await axe.run(document, { runOnly: ['aria-required-children', 'aria-prohibited-attr'] })
      return result.violations.map((violation) => violation.id)
    })
    expect(await audit()).toEqual([])

    await page.getByRole('button', { name: 'Sprint Board.md' }).click()
    await openCommandPalette(page)
    await runCommand(page, OPEN_KANBAN)
    await expect(page.getByRole('dialog', { name: 'Sprint Board', exact: true })).toBeVisible()
    expect(await audit()).toEqual([])
  })

  test('shared panel text and editor heading meet small-text contrast', async ({ page }) => {
    await launchApp(page)
    await page.addScriptTag({ path: axeScript })
    const contrastFailures = () => page.evaluate(async () => {
      const axe = (window as Window & { axe: { run: (root: Document, options: unknown) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: string[]; failureSummary?: string }> }> }> } }).axe
      const result = await axe.run(document, { runOnly: ['color-contrast'] })
      return result.violations.flatMap((violation) => violation.nodes.map((node) => ({ target: node.target, summary: node.failureSummary })))
    })

    await page.locator('header.topbar').getByRole('button', { name: 'Settings', exact: true }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings).toBeVisible()
    const light = await contrastFailures()
    expect(light.filter((node) => node.target.some((target) => target.includes('health-subtitle') || target.includes('unified-panel-tabs')))).toEqual([])
    await settings.getByRole('button', { name: 'Close' }).click()

    await page.locator('.editor-toolbar').getByRole('button', { name: 'Tools', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Switch to CodeMirror editor' }).click()
    await page.locator('header.topbar').getByRole('button', { name: /Switch to dark appearance/ }).click()
    await expect(page.locator('.cm-editor')).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-appearance', 'dark')
    const dark = await contrastFailures()
    expect(dark.filter((node) => node.target.some((target) => target.includes('cm-line') || target.includes('cm-heading')))).toEqual([])
  })

  test('CodeMirror wikilinks meet contrast with a light palette and dark appearance', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('scriptor:app-theme', 'light')
      localStorage.setItem('scriptor:appearance-mode', 'dark')
    })
    await launchApp(page)
    await page.locator('.editor-toolbar').getByRole('button', { name: 'Tools', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Switch to CodeMirror editor' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-appearance', 'dark')
    await expect(page.locator('.cm-editor')).toBeVisible()
    await expect(page.locator('.cm-wikilink').first()).toBeVisible()
    await page.addScriptTag({ path: axeScript })
    const failures = await page.evaluate(async () => {
      const axe = (window as Window & { axe: { run: (root: Document, options: unknown) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: string[] }> }> }> } }).axe
      const result = await axe.run(document, { runOnly: ['color-contrast'] })
      return result.violations.flatMap((violation) => violation.nodes.flatMap((node) => node.target.filter((target) => target.includes('cm-wikilink'))))
    })
    expect(failures).toEqual([])
  })
  for (const zoom of [0.7, 2]) {
    test(`app zoom ${zoom} keeps the workspace exactly within the viewport`, async ({ page }) => {
      await page.addInitScript((factor) => localStorage.setItem('scriptor:ui-zoom', String(factor)), zoom)
      await launchApp(page)
      await expect.poll(async () => page.locator('.app-shell').evaluate((shell) => Math.round(shell.getBoundingClientRect().height))).toBe(900)
      await expect.poll(async () => page.evaluate(() => document.documentElement.scrollHeight)).toBe(900)
    })
  }

  test('command palette search chrome stays stable while typing and note lookup settles', async ({ page }) => {
    await launchApp(page)
    await openCommandPalette(page)

    const palette = page.getByRole('dialog', { name: 'Command palette', exact: true })
    const search = palette.getByRole('searchbox')
    const header = palette.locator('.command-palette-header')
    const status = palette.locator('.command-palette-search-status')

    await expect(status).toBeAttached()
    await page.waitForTimeout(220)
    const before = await header.boundingBox()
    const reservedStatusWidth = await status.evaluate((element) => element.getBoundingClientRect().width)
    expect(before).not.toBeNull()
    expect(reservedStatusWidth).toBeGreaterThan(0)

    await search.pressSequentially('notes', { delay: 35 })
    await expect(search).toHaveValue('notes')
    await expect(search).toBeFocused()
    await expect(status).toBeAttached()
    await expect.poll(() => status.evaluate((element) => Math.round(element.getBoundingClientRect().width))).toBe(Math.round(reservedStatusWidth))

    const during = await header.boundingBox()
    expect(during).not.toBeNull()
    expect(during?.x).toBeCloseTo(before?.x ?? 0, 0)
    expect(during?.y).toBeCloseTo(before?.y ?? 0, 0)
    expect(during?.height).toBeCloseTo(before?.height ?? 0, 0)

    await expect(palette.getByRole('option').first()).toBeVisible()
    await expect(palette.getByText('Notes', { exact: true })).toBeVisible()
    const after = await header.boundingBox()
    expect(after?.x).toBeCloseTo(before?.x ?? 0, 0)
    expect(after?.y).toBeCloseTo(before?.y ?? 0, 0)
    expect(after?.height).toBeCloseTo(before?.height ?? 0, 0)
  })

  test('inspector modes leave every editor toolbar control inside the writing column', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('scriptor:workspace-chrome',
      JSON.stringify({ schemaVersion: 1, data: { inspectorCollapsed: false } })))
    await launchApp(page)
    // The app shell appears before Monaco's model is ready. Measure only after
    // the writing editor has fully hydrated, without weakening overlap checks.
    await waitForWorkspace(page)
    for (const width of [1440, 1240, 1024]) {
      await page.setViewportSize({ width, height: 900 })
      for (const mode of ['Inspector', 'Rendered output', 'Tools']) {
        await page.locator('.inspector-tabs').getByRole('tab', { name: mode, exact: true }).click()
        await settleLayout(page)
        const violations = await page.evaluate(() => {
          const editor = document.querySelector('.editor-panel')!.getBoundingClientRect()
          const inspector = document.querySelector('.inspector-panel')!.getBoundingClientRect()
          const chrome = document.querySelector('.app-chrome')!.getBoundingClientRect()
          const shell = document.querySelector('.app-shell')!
          const failures: string[] = []
          if (shell.scrollTop !== 0 || shell.scrollLeft !== 0) failures.push('fixed app shell scrolled under chrome')
          if (inspector.left < editor.right - 1) failures.push('inspector overlaps editor')
          if (inspector.top < chrome.bottom - 1) failures.push('inspector overlaps chrome')
          for (const button of document.querySelectorAll('.editor-toolbar button')) {
            const bounds = button.getBoundingClientRect()
            if (bounds.width && (bounds.left < editor.left - 1 || bounds.right > editor.right + 1)) {
              failures.push(button.getAttribute('title') || button.textContent || 'toolbar control')
            }
          }
          return failures
        })
        expect(violations, `${width}px / ${mode}`).toEqual([])
      }
    }
  })

  test('status summary reveals its selected panel after the dock chrome is hidden', async ({ page }) => {
    await launchApp(page)
    const summary = page.locator('.jobs-button')
    await summary.click()
    const selectedTab = page.locator('.bottom-tabs [role="tab"][aria-selected="true"]')
    await expect(selectedTab).toBeVisible()
    const panelId = await selectedTab.getAttribute('aria-controls')
    expect(panelId).toBeTruthy()
    await expect(page.locator(`#${panelId}`)).toBeVisible()
    await page.getByRole('button', { name: 'Hide status dock tabs', exact: true }).click()
    await expect(page.locator(`#${panelId}`)).toHaveCount(0)
    await summary.click()
    // Re-resolve the selected tab after reopening: background job updates may
    // legitimately change the active summary tab while the dock chrome is
    // unmounted, so the pre-collapse aria-controls value can be stale.
    await expect(selectedTab).toBeVisible()
    const reopenedPanelId = await selectedTab.getAttribute('aria-controls')
    expect(reopenedPanelId).toBeTruthy()
    await expect(page.locator(`#${reopenedPanelId}`)).toBeVisible()
  })

  test('workspace and status dock reflow without covering the editor at intermediate widths', async ({ page }) => {
    await page.setViewportSize({ width: 1240, height: 900 })
    await launchApp(page)
    await waitForWorkspace(page)

    const workspace = page.locator('.workspace-grid')
    const editor = page.getByRole('region', { name: 'Editor', exact: true })
    const inspector = page.locator('.inspector-panel')
    const status = page.locator('.status-strip')
    const dock = page.locator('.bottom-tabs-wrap')
    const outputTab = page.locator('.bottom-tabs').getByRole('tab', { name: 'Output', exact: true })

    // The status dock collapses by default: its tabs and panel unmount until
    // the summary-row chevron reveals them.
    const dockToggle = page.locator('.dock-chrome-toggle')
    await expect(dockToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(dock).toHaveCount(0)
    await expect(outputTab).toHaveCount(0)

    await expect
      .poll(async () =>
        page.evaluate(() => ({
          viewportHeight: document.documentElement.clientHeight,
          viewportWidth: document.documentElement.clientWidth,
          pageHeight: document.documentElement.scrollHeight,
          pageWidth: document.documentElement.scrollWidth,
        })),
      )
      .toEqual({ viewportHeight: 900, viewportWidth: 1240, pageHeight: 900, pageWidth: 1240 })

    // Revealing the dock must reflow inside the same viewport, not scroll.
    await dockToggle.click()
    await expect(dockToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(dock).toBeVisible()
    await page.waitForTimeout(300)

    // Chevron-reveal force-expands the active tab's panel; collapse it again
    // (same-tab toggle) so the dock starts clean, as the original flow expects.
    const selectedDockTab = page.locator('.bottom-tabs [role="tab"][aria-selected="true"]')
    if ((await selectedDockTab.getAttribute('aria-expanded')) === 'true') {
      await selectedDockTab.click()
    }
    await expect(page.locator('.dock-panel')).toHaveCount(0)

    await expect(outputTab).toHaveAttribute('aria-expanded', 'false')
    await expect(page.locator('#dock-panel-output')).toHaveCount(0)

    const [workspaceBox, editorBox, inspectorBox, statusBox, dockBox] = await Promise.all([
      workspace.boundingBox(),
      editor.boundingBox(),
      inspector.boundingBox(),
      status.boundingBox(),
      dock.boundingBox(),
    ])
    expect(workspaceBox).not.toBeNull()
    expect(editorBox).not.toBeNull()
    expect(inspectorBox).not.toBeNull()
    expect(statusBox).not.toBeNull()
    expect(dockBox).not.toBeNull()
    expect((editorBox?.x ?? 0) + (editorBox?.width ?? 0)).toBeLessThanOrEqual(1240)
    expect((inspectorBox?.x ?? 0) + (inspectorBox?.width ?? 0)).toBeLessThanOrEqual(1240)
    await expect
      .poll(async () =>
        page.evaluate(() => ({
          pageHeight: document.documentElement.scrollHeight,
          pageWidth: document.documentElement.scrollWidth,
        })),
      )
      .toEqual({ pageHeight: 900, pageWidth: 1240 })
    expect(dockBox?.x).toBeCloseTo((statusBox?.x ?? 0) + 12, 0)
    expect(dockBox?.width ?? 0).toBeGreaterThan((statusBox?.width ?? 0) * 0.9)

    await outputTab.click()
    await expect(outputTab).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('#dock-panel-output')).toBeVisible()
  })

  test('high app zoom switches write and inspector into exclusive panes', async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem('scriptor:ui-zoom', '2'))
    await launchApp(page)
    await expect(page.getByRole('tab', { name: 'Research Plan', selected: true })).toBeVisible({ timeout: 30_000 })
    await settleLayout(page)

    await expect(page.locator('html')).toHaveAttribute('data-ui-reflow', 'mobile')
    await expect(page.locator('html')).toHaveAttribute('data-ui-zoom', 'high')
    const nav = page.getByRole('navigation', { name: 'Mobile workspace navigation' })
    await expect(nav).toBeVisible()
    await expect(nav.getByRole('button', { name: 'More' })).toBeVisible()
    await expect(page.locator('.status-strip')).toBeHidden()
    await expect(page.locator('.command-search')).toBeHidden()
    await expect(page.locator('.workspace-mode-select')).toBeVisible()
    const modeButtons = page.locator('.workspace-mode-strip .workspace-mode')
    await expect(modeButtons).toHaveCount(5)
    await expect.poll(() => modeButtons.evaluateAll((buttons) =>
      buttons.every((button) => button.getClientRects().length === 0 || getComputedStyle(button).display === 'none'),
    )).toBe(true)
    await expect(page.getByRole('region', { name: 'Editor', exact: true })).toBeVisible()
    await expect(page.locator('.inspector-panel')).toBeHidden()
    await expect.poll(() => page.locator('header.topbar').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await expect(page.locator('.monaco-editor')).toBeVisible()
    await expect.poll(() => page.locator('.monaco-editor').evaluate((element) => element.clientHeight)).toBeGreaterThanOrEqual(96)

    await nav.getByRole('button', { name: 'More' }).click()
    await page.getByRole('group', { name: 'More destinations' }).getByRole('button', { name: 'Inspector' }).click()
    await expect(page.getByRole('region', { name: 'Editor', exact: true })).toBeHidden()
    await expect(page.locator('.inspector-panel')).toBeVisible()
    await expect(page.locator('.inspector-panel')).toBeInViewport()
    await expect(page.locator('#inspector-panel-inspector .outline-row').first()).toBeInViewport()
  })

  test('Reader waits for iframe load before transferring PDF bytes and reloads a fresh copy', async ({ page }) => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    await page.route('**/reader/load-gate.png', async (route) => {
      await gate
      await route.fulfill({ status: 204 })
    })
    await page.addInitScript(() => {
      if (location.pathname.endsWith('/pdf-viewer.html')) {
        document.addEventListener('DOMContentLoaded', () => {
          const image = new Image()
          image.hidden = true
          image.src = './load-gate.png'
          document.body.append(image)
        })
        window.addEventListener('message', (event) => {
          if (event.data?.type === 'LOAD_BYTES') document.body.dataset.transferState = document.readyState
        })
      }
      window.addEventListener('message', (event) => {
        if (event.data?.type === 'READY') document.body.dataset.readerReady = 'true'
      })
    })
    await launchApp(page)
    await settleLayout(page)
    await page.getByRole('button', { name: 'Research Paper.pdf' }).click()
    const frame = page.frameLocator('iframe[title*="Research Paper.pdf"]')
    try {
      await expect(page.locator('body')).toHaveAttribute('data-reader-ready', 'true')
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      await expect(frame.locator('body')).not.toHaveAttribute('data-transfer-state', 'interactive', { timeout: 500 })
    } finally {
      release()
    }
    await expect(frame.locator('#text-layer')).toContainText('Scriptor Reader')
    const reloaded = page.waitForEvent('framenavigated', (child) => child.url().includes('/pdf-viewer.html'))
    await frame.locator('body').evaluate(() => location.reload())
    await reloaded
    await expect(frame.locator('#text-layer')).toContainText('Scriptor Reader')
  })

  test('vault tree opens supported reader documents directly in the reader panel', async ({ page }) => {
    await launchApp(page)
    await settleLayout(page)

    await page.getByRole('button', { name: 'Research Paper.pdf' }).click()

    const reader = page.getByRole('dialog', { name: 'Reader', exact: true })
    await expect(reader).toBeVisible()
    await expect(reader).toContainText('Research Paper.pdf')
    const frame = reader.locator('iframe[title*="Research Paper.pdf"]')
    await expect(frame).toBeVisible()
    const viewer = frame.contentFrame()
    await expect(viewer.locator('#page-canvas')).toBeVisible()
    await expect(viewer.locator('#text-layer')).toContainText('Scriptor Reader')
  })

  test('palette mounts reader, tasks, and kanban when their UI contracts are available', async ({ page }) => {
    await launchApp(page)
    await settleLayout(page)

    await openCommandPalette(page)
    await runCommand(page, OPEN_READER)
    await expect(page.getByRole('dialog', { name: 'Reader', exact: true })).toBeVisible()
    await page.getByRole('button', { name: /Close Reader/i }).click()

    await openCommandPalette(page)
    await runCommand(page, OPEN_TASKS)
    const tasks = page.getByRole('dialog', { name: 'Tasks', exact: true })
    await expect(tasks).toBeVisible()
    await expect(tasks).toContainText('Collect sources')
    await page.getByRole('button', { name: 'Close Tasks' }).click()

    await page.getByRole('button', { name: 'Sprint Board.md' }).click()
    await openCommandPalette(page)
    await runCommand(page, OPEN_KANBAN)
    const kanban = page.getByRole('dialog', { name: 'Sprint Board', exact: true })
    await expect(kanban).toBeVisible()
    await expect(kanban).toContainText('Sprint Board')
  })

  test('task status and due-date writes survive an authoritative Markdown reload', async ({ page }) => {
    await launchApp(page)
    await settleLayout(page)
    await openCommandPalette(page)
    await runCommand(page, OPEN_TASKS)

    const tasks = page.getByRole('dialog', { name: 'Tasks', exact: true })
    const task = tasks.getByRole('listitem').filter({ hasText: 'Collect sources' })
    await task.getByRole('button', { name: 'Status: Open. Activate to advance.' }).click()
    await expect(task.getByRole('button', { name: 'Status: In progress. Activate to advance.' })).toBeVisible()

    await task.getByRole('button', { name: 'Due date: 2026-06-30' }).click()
    const dueDate = task.getByRole('textbox', { name: 'Edit due date' })
    await dueDate.fill('2026-07-15')
    await dueDate.press('Enter')
    await expect(task.getByRole('button', { name: 'Due date: 2026-07-15' })).toBeVisible()

    await tasks.getByRole('button', { name: 'Refresh task list' }).click()
    await expect(task.getByRole('button', { name: 'Status: In progress. Activate to advance.' })).toBeVisible()
    await expect(task.getByRole('button', { name: 'Due date: 2026-07-15' })).toBeVisible()
    await task.getByRole('button', { name: 'Due date: 2026-07-15' }).click()
    await task.locator('input[type=date]').fill('')
    await task.locator('input[type=date]').press('Enter')
    await expect(task.locator('.task-row__due')).not.toContainText('2026-07-15')
    await tasks.getByRole('button', { name: 'Refresh task list' }).click()
    await expect(task.locator('.task-row__due')).not.toContainText('2026-07-15')
  })

  test('task mutation failure is visible and a subsequent retry writes the Markdown source', async ({ page }) => {
    await page.addInitScript(() => window.sessionStorage.setItem('e2e:task-update-failure', '1'))
    await launchApp(page)
    await settleLayout(page)
    await openCommandPalette(page)
    await runCommand(page, OPEN_TASKS)

    const tasks = page.getByRole('dialog', { name: 'Tasks', exact: true })
    const task = tasks.getByRole('listitem').filter({ hasText: 'Collect sources' })
    const status = task.getByRole('button', { name: 'Status: Open. Activate to advance.' })
    await status.click()
    await expect(tasks).toContainText('E2E task write unavailable')

    await page.evaluate(() => window.sessionStorage.removeItem('e2e:task-update-failure'))
    await status.click()
    await expect(task.getByRole('button', { name: 'Status: In progress. Activate to advance.' })).toBeVisible()
    await tasks.getByRole('button', { name: 'Refresh task list' }).click()
    await expect(task.getByRole('button', { name: 'Status: In progress. Activate to advance.' })).toBeVisible()
  })

  test('kanban keyboard move reloads the Markdown-derived board in its destination column', async ({ page }) => {
    await launchApp(page)
    // Set this after launch so the app bootstrap cannot replace the test hook
    // while resetting browser state for a reused Playwright worker.
    await page.evaluate(() => window.sessionStorage.setItem('e2e:kanban-move-delay', '1'))
    await settleLayout(page)
    await page.getByRole('button', { name: 'Sprint Board.md' }).click()
    await expect(page.getByRole('group', { name: 'Editor tabs', exact: true }).getByRole('tab', { name: 'Sprint Board', exact: true, selected: true })).toBeVisible()
    await openCommandPalette(page)
    await runCommand(page, OPEN_KANBAN)

    const board = page.getByRole('dialog', { name: 'Sprint Board', exact: true })
    const todo = board.getByRole('list', { name: 'Todo cards' })
    const doing = board.getByRole('list', { name: 'Doing cards' })
    await todo.getByRole('button', { name: 'Move Draft release notes right' }).click()
    await expect(board).toContainText('Moving card and refreshing board…')
    await expect(doing.getByRole('listitem').filter({ hasText: 'Draft release notes' })).toBeVisible()
    await expect(todo.getByRole('listitem').filter({ hasText: 'Draft release notes' })).toHaveCount(0)

    await board.getByRole('button', { name: 'Refresh kanban board' }).click()
    await expect(doing.getByRole('listitem').filter({ hasText: 'Draft release notes' })).toBeVisible()
  })

  test('Git file actions are not nested inside the checkbox label', async ({ page }) => {
    const panel = await openGitPanel(page)
    const row = panel.locator('.git-changes li').first()
    await expect(row.locator('.git-file-selection label button')).toHaveCount(0)
    await expect(row.locator('.git-file-row-actions button')).toHaveCount(2)
  })

  test('Git shortcut is exposed without a positioned top-bar tooltip', async ({ page }) => {
    await launchApp(page)
    await settleLayout(page)

    await page.locator('.topbar-customize-toggle').click()
    await page.locator('.topbar-customize').getByRole('checkbox', { name: /git/i }).check()
    await page.keyboard.press('Escape')
    const gitButton = page.getByRole('button', { name: /(?:⌘⌥G|Ctrl\+Alt\+G)/i })
    await expect(gitButton).toBeVisible()
    await expect(gitButton).toHaveAttribute('title', /changed file|clean|Git/i)
    await expect(gitButton.locator('.custom-tooltip')).toHaveCount(0)

    await page.keyboard.press('Control+Alt+KeyG')
    await expect(page.getByRole('dialog', { name: 'Git', exact: true })).toBeVisible()
  })

  test('configured sidebar and inspector shortcuts execute their advertised actions', async ({ page }) => {
    await launchApp(page)
    await settleLayout(page)
    const workspace = page.locator('.workspace-grid')

    await expect(workspace).toHaveAttribute('data-vault-collapsed', 'false')
    await page.keyboard.press('Control+Alt+KeyB')
    await expect(workspace).toHaveAttribute('data-vault-collapsed', 'true')

    // The calm writing default starts with a collapsed contextual inspector.
    await expect(workspace).toHaveAttribute('data-inspector-collapsed', 'true')
    await page.keyboard.press('Control+Alt+KeyL')
    await expect(workspace).toHaveAttribute('data-inspector-collapsed', 'false')
  })

  test('global shortcuts ignore explicit, plaintext-only, empty, and inherited editable targets', async ({ page }) => {
    await launchApp(page)
    await settleLayout(page)
    const workspace = page.locator('.workspace-grid')

    await expect(workspace).toHaveAttribute('data-vault-collapsed', 'false')
    for (const variant of ['true', 'plaintext-only', 'empty', 'inherited']) {
      await page.evaluate((editableVariant) => {
        document.querySelector('#shortcut-edit-fixture')?.remove()
        const fixture = document.createElement('div')
        fixture.id = 'shortcut-edit-fixture'

        const target = document.createElement('span')
        target.id = 'shortcut-edit-target'
        target.tabIndex = 0
        target.textContent = 'Editable shortcut fixture'

        if (editableVariant === 'inherited') {
          fixture.setAttribute('contenteditable', 'true')
          fixture.append(target)
        } else {
          target.setAttribute('contenteditable', editableVariant === 'empty' ? '' : editableVariant)
          fixture.append(target)
        }

        document.body.append(fixture)
        target.focus()
      }, variant)

      await expect(page.locator('#shortcut-edit-target')).toBeFocused()
      await page.keyboard.press('Control+Alt+KeyB')
      await expect(workspace).toHaveAttribute('data-vault-collapsed', 'false')
    }

    await page.evaluate(() => document.querySelector('#shortcut-edit-fixture')?.remove())
  })

  test('explicitly clearing Git selection leaves commit disabled', async ({ page }) => {
    const panel = await openGitPanel(page)
    const checkbox = panel.locator('.git-file-selection input[type="checkbox"]').first()
    await expect(checkbox).toBeChecked()
    await checkbox.uncheck()
    await expect(checkbox).not.toBeChecked()
    await expect(panel.getByRole('button', { name: 'Commit selected' })).toBeDisabled()
  })

  test('Git status failure is distinct from non-repository and retry recovers', async ({ page }) => {
    await page.addInitScript(() => window.sessionStorage.setItem('e2e:git-status-failure', '1'))
    await launchApp(page)
    await settleLayout(page)
    await openCommandPalette(page)
    await runCommand(page, OPEN_GIT)

    const panel = page.getByRole('dialog', { name: 'Git', exact: true })
    await expect(panel).toContainText('Git status unavailable')
    await expect(panel).toContainText('E2E Git bridge unavailable')
    const retry = panel.getByRole('button', { name: 'Retry' })
    await expect(retry).toBeEnabled()

    await page.evaluate(() => window.sessionStorage.removeItem('e2e:git-status-failure'))
    await retry.click()
    await expect(panel).toContainText(/Working tree|changed file/i)
  })

  test('store surface owns live feature controls; agent access lives only under AI agents', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('scriptor:workspace-chrome',
      JSON.stringify({ schemaVersion: 1, data: { inspectorCollapsed: false } })))
    await launchApp(page)
    await settleLayout(page)

    await page.getByRole('tab', { name: 'Tools' }).click()
    await expect(page.getByRole('tab', { name: 'MCP' })).toHaveCount(0)

    await page.getByRole('tab', { name: 'Features' }).click()
    await expect(page.getByRole('button', { name: 'Toggle Vault file watcher' })).toBeEnabled()
    await expect(page.getByRole('button', { name: 'Toggle MCP runtime' })).toHaveCount(0)
  })
})

for (const [file, format] of [['Research Paper.pdf', 'pdf'], ['Book Draft.epub', 'epub']]) {
  test('native reader policy allows the local ' + format + ' viewer to load a document', async ({ page }) => {
    const fs = await import('node:fs/promises')
    const protocol = await fs.readFile('apps/desktop/src-tauri/src/reader_protocol.rs', 'utf8')
    const policy = protocol.match(/const READER_CSP: &str = "([^"]+)"/)?.[1]
    if (!policy) throw new Error('Missing native reader policy')
    await page.route(/\/reader\/.*-viewer\.html/, async route => {
      const response = await route.fetch()
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } })
    })
    await launchApp(page)
    await settleLayout(page)
    await page.getByRole('button', { name: file, exact: true }).click()
    const frame = page.frameLocator('iframe[title*="' + file + '"]')
    if (format === 'pdf') await expect(frame.locator('#text-layer')).toContainText('Scriptor Reader')
    else await expect(frame.frameLocator('#epub-area iframe').first().getByRole('heading', { name: 'Scriptor Reader EPUB' })).toBeVisible()
  })
}

test('Portal copies pinned text together, shows access failures and retains the items', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-write', 'clipboard-read'])
  await launchApp(page)
  await openCommandPalette(page)
  await runCommand(page, 'Open portal clipboard')
  const portal = page.locator('.portal-panel')
  await portal.getByRole('button', { name: 'New item' }).click()
  await portal.getByLabel('Title', { exact: true }).fill('Reference')
  await portal.getByLabel('Body', { exact: true }).fill('Second entry')
  await portal.getByLabel(/Pin for quick/).check()
  await portal.getByRole('button', { name: 'Add item' }).click()
  await portal.getByRole('button', { name: 'Copy pinned (2)' }).click()
  await expect(portal.getByRole('status')).toContainText('Copied 2 pinned items')
  const text = await page.evaluate(() => navigator.clipboard.readText())
  expect(text).toContain('Second entry')
  expect(text).toContain('github.com/AmirrezaFarnamTaheri/Scriptor')
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('denied') } } })
    const api = (window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string, ...args: unknown[]) => Promise<unknown> } }).__TAURI_INTERNALS__
    const invoke = api.invoke.bind(api)
    api.invoke = async (cmd, ...args) => {
      if (cmd === 'copy_text_to_clipboard') throw new Error('denied')
      return invoke(cmd, ...args)
    }
  })
  await portal.getByRole('button', { name: 'Copy Reference' }).first().click()
  await expect(portal.getByRole('alert')).toContainText('Copy failed')
  await expect(portal.getByText('Second entry')).toBeVisible()
})
