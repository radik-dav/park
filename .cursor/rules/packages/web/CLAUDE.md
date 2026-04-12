# Frontend Package
Stack: React 19, TypeScript, Zustand v5, TanStack Query v5, Tailwind v4, Shadcn/UI, Vite v6

## Dev
pnpm -F web dev   # http://localhost:5173
pnpm -F web build

## FSD Layer Import Order
pages -> widgets -> features -> entities -> shared

## Key Widgets
- widgets/point-cloud-viewer/  Potree.js + Three.js 3D viewer
- widgets/annotation-panel/   sidebar annotations
- widgets/dataset-browser/    dataset management
- widgets/hf-import-panel/    Hugging Face import UI

## Stores
- useAnnotationStore  entities/annotation/model/
- useProjectStore     entities/project/model/
- useViewerStore      widgets/point-cloud-viewer/model/
- useImportStore      features/import-from-huggingface/model/
