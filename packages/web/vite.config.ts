import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../shared/src'),
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: { port: 5173 },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]three[\\/]/ },
            { name: 'react', test: /node_modules[\\/react(-dom)?[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    // e2e-спеки Playwright живут в packages/web/e2e и прогоняются отдельным раннером
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text'],
      enabled: true, // пороги проверяются на каждом прогоне `pnpm test`
      // Глобальные пороги — чуть ниже текущей базы (issue #143): ловят регрессию,
      // не шумят на колебаниях ±2%. Повышенные пороги — по критичным путям.
      thresholds: {
        statements: 70,
        branches: 70,
        functions: 80,
        lines: 70,
        'src/entities/annotation/**': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/shared/api/**': {
          statements: 95,
          branches: 80,
          functions: 95,
          lines: 95,
        },
        'src/shared/wasm/**': {
          statements: 90,
          branches: 75,
          functions: 95,
          lines: 90,
        },
        'src/features/autosave-annotations/**': {
          statements: 80,
          branches: 75,
          functions: 75,
          lines: 80,
        },
      },
    },
  },
})
