import { defineConfig, devices } from '@playwright/test'

// Порт можно переопределить (E2E_PORT), если 5173 занят другим dev-сервером.
const port = process.env['E2E_PORT'] ?? '5173'
const baseURL = `http://localhost:${port}`
const isCI = Boolean(process.env['CI'])

// Backend поднимается на отдельном порту с изолированным хранилищем (issue #58):
// все endpoints защищены, без реального API UI не пройдёт дальше экрана логина.
const apiPort = process.env['E2E_API_PORT'] ?? '8091'
const apiStorage = process.env['PARK_E2E_STORAGE']
const password = process.env['PARK_E2E_PASSWORD']
if (!apiStorage || !password) throw new Error('Start tests with pnpm test:e2e')

export default defineConfig({
  testDir: './e2e',
  outputDir: `${apiStorage}/results`,
  timeout: 30_000,
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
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
      command: 'cargo run --manifest-path ../../Cargo.toml -p pca-api --bin pca-api',
      env: {
        DATABASE_URL: `sqlite:${apiStorage}/pca.db`,
        STORAGE_PATH: apiStorage,
        PORT: apiPort,
        PCA_OWNER_USERNAME: 'owner',
        PCA_OWNER_PASSWORD: password,
        PCA_CORS_ORIGINS: baseURL,
        PCA_AUTH_COOKIE_SECURE: 'false',
      },
      url: `http://localhost:${apiPort}/api/scenes`,
      reuseExistingServer: false,
      timeout: 600_000,
    },
    {
      command: `sh -c "VITE_ANNOTATION_API_BASE_URL=http://localhost:${apiPort} corepack pnpm dev --strictPort --port ${port}"`,
      url: baseURL,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
})
