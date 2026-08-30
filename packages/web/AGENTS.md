# @pca/web — Frontend

Stack: React 19, TypeScript (strict), Zustand v5, Tailwind v4, Vite v8, vitest.
Полный контекст проекта — `../../AGENTS.md`.

## Dev

```bash
corepack pnpm -F web dev      # http://localhost:5173
corepack pnpm -F wasm build   # обязательно перед dev/test после чистого install
corepack pnpm -F web test     # vitest
corepack pnpm -F web test:e2e # Playwright: критический путь (импорт → бокс → экспорт); поднимает dev-сервер сам
corepack pnpm -F web typecheck
```

## FSD (фактическая)

```
src/
  main.tsx      # корневой App: compose панелей, viewer, сайдбара
  shared/       # wasm-обёртка (point-cloud-parser)
  entities/     # cuboid-annotation, point-cloud (типы + мелкая логика)
  features/     # import-point-cloud, autosave-annotations, export-annotation
  widgets/      # point-cloud-viewer, cuboid-annotation
```

Импорты только вниз: `widgets → features → entities → shared`. Слоёв `app/`/`pages/` нет
(роутер не используется). Barrel `index.ts` слайса — его публичный API (разрешён).

## Ключевые модули

- `widgets/point-cloud-viewer/` — Three.js viewer (`OrbitControls`, `Points`+`BufferGeometry`, градиент по Z, `ResizeObserver`)
- `widgets/cuboid-annotation/` — сайдбар: список, свойства, `TransformControls` (translate/rotate/scale)
- `features/import-point-cloud/` — drag&drop/file picker, валидация расширений (`.pcd`, `.ply`, `.las`, `.laz`), состояния импорта
- `features/autosave-annotations/` — debounce-автосейв через HTTP API, статусы, restore при импорте сцены
- `features/export-annotation/` — выгрузка JSON по схеме v1
- `shared/wasm/point-cloud-parser.ts` — обёртка над `@pca/wasm`

## Stores (Zustand, один на домен)

- `usePointCloudViewerStore` — widgets/point-cloud-viewer/model/
- `useCuboidAnnotationStore` — widgets/cuboid-annotation/model/
- `useAnnotationSaveStatusStore` — features/autosave-annotations/model/

## Соглашения

- Серверные вызовы — только в `features/*/api` (fetch, base URL `VITE_ANNOTATION_API_BASE_URL`), не из компонентов.
- Ошибки, видимые пользователю, — на русском.
- Naming: файлы kebab-case, компоненты PascalCase.tsx, сторы `use{Name}Store`.
- Тесты требуют собранного `@pca/wasm` (артефакты wasm-pack не коммитятся) — CI собирает wasm перед vitest.
- TanStack Query / Shadcn / React Router / Potree не установлены — не использовать до появления в deps.
