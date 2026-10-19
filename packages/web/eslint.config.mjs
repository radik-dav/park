import eslint from '@eslint/js'
import prettierRecommended from 'eslint-plugin-prettier/recommended'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  {
    ignores: [
      'dist',
      'node_modules',
      'eslint.config.mjs',
      'prettier.config.mjs',
      'playwright-report',
      'test-results',
      'blob-report',
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  ...tseslint.configs.stylisticTypeChecked,
  {
    files: ['**/*.{js,mjs,cjs}'],
    ...tseslint.configs.disableTypeChecked,
  },
  reactHooks.configs.flat.recommended,
  reactRefresh.configs.vite,
  {
    files: ['src/main.tsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
  // Форсирование правил AGENTS.md (не полагаться на прозу):
  // 1. Серверные вызовы — только через shared/api/api-client.ts (apiFetch);
  //    прямой fetch — только в самом api-client.
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/shared/api/**'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          name: 'fetch',
          message:
            'fetch() разрешён только в shared/api/api-client.ts; вызовы API — через apiFetch — см. packages/web/AGENTS.md, «Соглашения».',
        },
      ],
    },
  },
  // 2. Пакеты, сознательно не входящие в стек (packages/web/AGENTS.md), не подключать
  //    до появления в deps и отдельного ADR.
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@tanstack/react-query',
              message: 'TanStack Query не входит в стек — см. packages/web/AGENTS.md.',
            },
            {
              name: 'react-router',
              message: 'React Router не входит в стек (роутера нет) — см. packages/web/AGENTS.md.',
            },
            {
              name: 'react-router-dom',
              message: 'React Router не входит в стек (роутера нет) — см. packages/web/AGENTS.md.',
            },
            {
              name: 'potree',
              message: 'Potree не входит в стек (LOD в roadmap M7) — см. packages/web/AGENTS.md.',
            },
          ],
        },
      ],
    },
  },
  prettierRecommended
)
