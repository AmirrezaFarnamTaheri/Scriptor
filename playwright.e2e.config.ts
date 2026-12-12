import { defineConfig, devices } from '@playwright/test'

const systemChannel = process.env.PLAYWRIGHT_CHANNEL ?? 'msedge'
const serverPort = Number(process.env.SCRIPTOR_E2E_PORT ?? 4184)
const captureScreenshots = process.env.SCRIPTOR_CAPTURE_SCREENSHOTS === 'true'

export default defineConfig({
  forbidOnly: true,
  testDir: 'e2e',
  testIgnore: captureScreenshots ? /visual-review\.spec\.ts$/ : /(?:screenshots|visual-review)\.spec\.ts$/,
  timeout: 120_000,
  // Release-gating runs must expose flakes rather than retry them into green.
  retries: 0,
  // Keep lazy panel imports within deterministic resource budgets on hosted
  // Windows runners. Unbounded worker fan-out can starve chunk evaluation and
  // leave otherwise healthy panels suspended behind their loading fallback.
  workers: process.env.CI ? 2 : undefined,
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
        ['html', { outputFolder: 'playwright-report/e2e', open: 'never' }],
      ]
    : 'list',
  outputDir: 'test-results/e2e',
  use: {
    ...devices['Desktop Edge'],
    channel: systemChannel,
    baseURL: `http://127.0.0.1:${serverPort}`,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: {
    // `pnpm exec` keeps the server portable across Windows runners, Linux CI,
    // and the devcontainer; a hardcoded vite.cmd shim only exists on Windows.
    command: `pnpm exec vite build --mode e2e --outDir dist-e2e/${serverPort} && pnpm exec vite preview --outDir dist-e2e/${serverPort} --host 127.0.0.1 --port ${serverPort} --strictPort`,
    port: serverPort,
    reuseExistingServer: false,
    timeout: 180_000,
  },
})
