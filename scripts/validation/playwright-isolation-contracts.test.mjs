import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '../..')
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8')

test('functional and visual Playwright suites use isolated ports and build directories', () => {
  const e2e = read('playwright.e2e.config.ts')
  const visual = read('playwright.visual.config.ts')

  assert.match(e2e, /SCRIPTOR_E2E_PORT \?\? 4184/)
  assert.match(visual, /SCRIPTOR_VISUAL_PORT \?\? 4185/)
  for (const [config, directory] of [[e2e, 'dist-e2e'], [visual, 'dist-visual-e2e']]) {
    const target = '--outDir ' + directory + '/${serverPort}'
    assert.equal(config.split(target).length - 1, 2, 'build and preview must share a port-specific directory')
  }
  assert.match(e2e, /reuseExistingServer: false/)
  assert.match(visual, /reuseExistingServer: false/)
})

test('screenshot capture enables screenshot discovery and restores the caller environment', () => {
  const capture = read('scripts/screenshots/capture.ps1')
  assert.match(capture, /\$previousCaptureScreenshots\s*=\s*\$env:SCRIPTOR_CAPTURE_SCREENSHOTS/)
  assert.match(capture, /\$env:SCRIPTOR_CAPTURE_SCREENSHOTS\s*=\s*'true'/)
  assert.match(capture, /\$env:SCRIPTOR_CAPTURE_SCREENSHOTS\s*=\s*\$previousCaptureScreenshots/)
  assert.match(capture, /Remove-Item Env:SCRIPTOR_CAPTURE_SCREENSHOTS/)
})
