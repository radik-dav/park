import { defineConfig, devices } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Порт можно переопределить (E2E_PORT), если 5173 занят другим dev-сервером.
const port = process.env['E2E_PORT'] ?? '5173'
const baseURL = `http://localhost:${port}`
const isCI = Boolean(process.env['CI'])

// Backend поднимается на отдельном порту с изолированным хранилищем (issue #58):
// все endpoints защищены, без реального API UI не пройдёт дальше экрана логина.
const apiPort = process.env['E2E_API_PORT'] ?? '8091'
const apiStorage = mkdtempSync(join(tmpdir(), 'pca-e2e-storage-'))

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
  webServer: [
    {
      // Холодная cargo-сборка в CI может занять минуты — запас по timeout.
      command: `sh -c "DATABASE_URL=sqlite:${apiStorage}/pca.db STORAGE_PATH=${apiStorage} PORT=${apiPort} PCA_OWNER_PASSWORD=e2e-owner-password PCA_CORS_ORIGINS=${baseURL} PCA_AUTH_COOKIE_SECURE=false cargo run --manifest-path ../../Cargo.toml -p pca-api --bin pca-api"`,
      url: `http://localhost:${apiPort}/api/scenes`,
      reuseExistingServer: !isCI,
      timeout: 600_000,
    },
    {
      command: `sh -c "VITE_ANNOTATION_API_BASE_URL=http://localhost:${apiPort} corepack pnpm dev --strictPort --port ${port}"`,
      url: baseURL,
      reuseExistingServer: !isCI,
      timeout: 120_000,
    },
  ],
})
