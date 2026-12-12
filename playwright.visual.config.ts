import { defineConfig, devices } from '@playwright/test'

const systemChannel = process.env.PLAYWRIGHT_CHANNEL ?? 'msedge'
const serverPort = Number(process.env.SCRIPTOR_VISUAL_PORT ?? 4185)

export default defineConfig({
  forbidOnly: true,
  testDir: 'e2e',
  testMatch: /(?:screenshots|visual-review)\.spec\.ts$/,
  timeout: 120_000,
  // A changed visual baseline needs explicit review, never retry masking.
  retries: 0,
  // The dedicated visual workflow owns this suite. A single CI worker keeps
  // browser rendering deterministic and avoids exhausting the Windows runner's
  // ephemeral socket/buffer pool while preserving retry-free validation.
  workers: process.env.CI ? 1 : undefined,
  expect: {
    timeout: 30_000,
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      maxDiffPixelRatio: 0.03,
      threshold: 0.15,
    },
  },
  reporter: process.env.CI
    ? [
        ['line'],
        ['html', { outputFolder: 'playwright-report/visual', open: 'never' }],
      ]
    : 'list',
  outputDir: 'test-results/visual',
  updateSnapshots: process.env.CI ? 'none' : 'missing',
  use: {
    ...devices['Desktop Edge'],
    channel: systemChannel,
    baseURL: `http://127.0.0.1:${serverPort}`,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    locale: 'en-US',
    trace: 'retain-on-failure',
    // Named evidence captures are explicit in the visual specs. Automatic
    // screenshots are retained only on failure so the artifact does not contain
    // a second anonymous copy of every successful screen.
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: {
    // `pnpm exec` keeps the server portable across Windows runners, Linux CI,
    // and the devcontainer; a hardcoded vite.cmd shim only exists on Windows.
    command: `pnpm exec vite build --mode e2e --outDir dist-visual-e2e/${serverPort} && pnpm exec vite preview --outDir dist-visual-e2e/${serverPort} --host 127.0.0.1 --port ${serverPort} --strictPort`,
    env: {
      VITE_SCREENSHOT_MODE: 'true',
    },
    port: serverPort,
    reuseExistingServer: false,
    timeout: 180_000,
  },
})
