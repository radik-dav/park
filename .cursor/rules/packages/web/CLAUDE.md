# Frontend Package (@pca/web)
Stack: React 19, TypeScript (strict), Zustand v5, Tailwind v4, Vite v8, vitest

## Dev
```bash
corepack pnpm -F web dev      # http://localhost:5173
corepack pnpm -F wasm build   # обязательно перед dev/test после чистого install
corepack pnpm -F web test     # vitest
corepack pnpm -F web typecheck
```

## FSD Layer Import Order
widgets → features → entities → shared (слоёв app/pages нет)

## Ключевые модули (фактические)
- `widgets/point-cloud-viewer/` — Three.js viewer (`OrbitControls`, `Points`+`BufferGeometry`, градиент по Z, `ResizeObserver`)
- `widgets/cuboid-annotation/` — сайдбар: список, свойства, `TransformControls` (translate/rotate/scale)
- `features/import-point-cloud/` — drag&drop/file picker, состояния импорта
- `features/autosave-annotations/` — debounce-автосейв через HTTP API, статусы, restore при импорте сцены
- `features/export-annotation/` — выгрузка JSON по схеме v1
- `shared/wasm/point-cloud-parser.ts` — обёртка над `@pca/wasm`

## Stores (Zustand)
- `usePointCloudViewerStore` — widgets/point-cloud-viewer/model/
- `useCuboidAnnotationStore` — widgets/cuboid-annotation/model/
- `useAnnotationSaveStatusStore` — features/autosave-annotations/model/

## Заметки
- Тесты требуют собранного `@pca/wasm` (артефакты wasm-pack не коммитятся) — поэтому CI собирает wasm перед vitest
- TanStack Query / Shadcn / React Router / Potree не установлены
