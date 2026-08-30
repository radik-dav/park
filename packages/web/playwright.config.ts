import { defineConfig, devices } from '@playwright/test'

const baseURL = 'http://localhost:5173'
const isCI = Boolean(process.env['CI'])

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'corepack pnpm dev --strictPort',
    url: baseURL,
    reuseExistingServer: !isCI,
    timeout: 120_000,
  },
})
