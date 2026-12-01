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
  main.tsx      # корневой App: переключение экранов library/editor + compose app-shell
  shared/       # ui/ (примитивы дизайн-системы), wasm/ (point-cloud-parser), model/ (app-view-store),
                # api/ (base-url: базовый URL backend — единственная точка)
  entities/     # annotation (документ v1/v2 + миграция, image-типы), annotation-class (справочник классов),
                # cuboid-annotation, point-cloud, scene
  features/     # import-point-cloud (сцены 2D/3D), autosave-annotations, export-annotation, keyboard-shortcuts,
                # scene-library, open-scene, delete-scene, theme, import-from-huggingface
  widgets/      # app-shell, point-cloud-viewer, cuboid-annotation, image-viewer (Canvas-редактор), scene-library
```

Импорты только вниз: `widgets → features → entities → shared`. Слоёв `app/`/`pages/` нет
(роутер не используется). Barrel `index.ts` слайса — его публичный API (разрешён).

## Дизайн-система (ADR-008)

- Для отдельного аудита интерфейса по запросу пользователя используй skill `web-design-guidelines`; перед проверкой читай локальный snapshot `.agents/skills/web-design-guidelines/references/command.md`. Это аудит существующего UI, а не замена токенам и компонентам дизайн-системы проекта.
- Для проектирования или улучшения интерфейса используй `ui-ux-pro-max` и его локальную базу/поиск по UX, стилям и React. Результаты — рекомендации: сохраняй семантические токены, компоненты и ограничения ADR-008; не генерируй новую дизайн-систему поверх существующей без запроса пользователя.
- Для новой страницы или явно запрошенного редизайна используй `frontend-design`, чтобы сформировать визуальное направление по предметной области и брифу. Для оценки или полировки существующего интерфейса используй `impeccable`, сохраняя текущую визуальную идентичность при обычной доработке. Эти skills дополняют правила ПАРК, но не отменяют ADR-008 и договорённости пользователя.
- Не включай постоянные hooks Impeccable и не создавай/перезаписывай `PRODUCT.md`, `DESIGN.md` или дизайн-артефакты без явного запроса пользователя. Launcher Impeccable при первом запуске может скачать версионированный engine из GitHub Releases; скачивание проверяется по локальному SHA-256 манифесту.
- Когда пользователь явно просит проверить UI в браузере или воспроизвести интерфейсный дефект, используй `webapp-testing` (Playwright). Сначала читай его инструкции; для запуска dev-сервера соблюдай правила портов `E2E_PORT`/`E2E_API_PORT` выше и передавай helper-скрипту только доверенные команды запуска проекта. В обычных задачах реализации не запускай тесты без запроса пользователя.

- Семантические токены в `src/index.css` (`@theme inline` над `--pca-*`, светлая/тёмная тема
  по классу `.dark` на `<html>`; тёмная — первичная). В компонентах — **только** семантические
  утилиты: `bg-base` / `bg-surface` / `bg-raised` / `border-edge` / `text-fg` / `text-muted` /
  `bg-accent` / `text-accent-fg` / `text-danger`. Прямые цвета палитры (`slate-*` и т.п.)
  и `dark:`-классы в компонентах запрещены.
- Примитивы в `shared/ui/`: Button, IconButton, Kbd, SegmentedControl, Toolbar, Panel,
  StatusBar, EmptyState, Toast, ErrorBoundary. Новые UI-элементы собирать из них.
- Иконки — только `lucide-react`.
- Осторожно с CSS-комментариями: последовательность `*/` внутри `/* ... */` (например, при
  перечислении запрещённых классов) закрывает комментарий досрочно и ломает `@theme` —
  Tailwind молча не сгенерирует утилиты кастомных цветов.

## Ключевые модули

- `widgets/app-shell/` — каркас: AppHeader (переключение library/editor, экспорт, undo/redo, тема, сворачивание сайдбара), AppStatusBar
- `widgets/scene-library/` — экран библиотеки сцен (список реестра, открытие/удаление)
- `widgets/point-cloud-viewer/` — Three.js viewer на весь экран (`OrbitControls`, `Points`+`BufferGeometry`, градиент по Z, `ResizeObserver`) + плавающий ViewerToolbar. LOD (ADR-024/029): `build-lod-view` выбирает full / progressive / legacy-overview; `point-cloud-lod-controller` после первого overview-кадра применяет camera-dependent selection с throttle/trailing; `select-lod-nodes` удерживает render ≤ 2M, а `lod-chunk-cache` — GPU LRU ≤ 4M render-точек с атомарным active/pending commit. Измерение progressive идёт через `nearest-point-on-ray` по полным диапазонам октри без скрытого full-pick; full использует видимые точки, legacy-overview сохраняет скрытый полный `THREE.Points`. Dev-метрики — `window.__PCA_PERF__.getSnapshot()`
- `widgets/image-viewer/` — 2D-просмотр image-сцен (issue #120): Canvas-viewer (`ui/image-viewer.tsx`, трансформы пан/зум — `lib/image-transform.ts`) + `image-annotation-sidebar`; аннотации image-сцен хранятся в документе v2 (`scene.sourceImage`)
- `widgets/cuboid-annotation/` — сайдбар: список, свойства, `TransformControls` (translate/rotate/scale)
- `widgets/image-viewer/` — Canvas image viewer и 2D-редактор (ADR-027): rect/polygon/polyline/point, чистые geometry/hit-testing, отдельная история и runtime-store, toolbar, sidebar с классами и тегами; pan/zoom и draft не входят в snapshot
- `features/scene-library/` — API `/api/scenes` + стор списка сцен
- `features/open-scene/` — открытие сцены из библиотеки: local-file — строгое сопоставление имени файла; huggingface — облако с `GET /api/scenes/{id}/cloud` (ADR-014)
- `features/delete-scene/` — удаление сцены с подтверждением
- `features/import-from-huggingface/` — диалог импорта с HF (поиск → дерево → SSE-прогресс, ADR-013/014); отмена = AbortController
- `features/import-point-cloud/` — импорт point-cloud и image-сцен + overlay поверх viewer (и поверх открытой сцены при повторном импорте), валидация расширений (`.pcd`, `.ply`, `.las`, `.laz`, `.jpg`, `.jpeg`, `.png`, `.webp`); этапный прогресс и отмена для worker-парсинга облаков (ADR-023)
- `features/autosave-annotations/` — debounce-автосейв v2 через HTTP API, статусы, restore v1/v2 с миграцией в памяти при импорте сцены (с авто-регистрацией классов из документа, ADR-015)
- `features/annotation-classes/` — справочник классов (CRUD `/api/classes`, ClassSelect, менеджер классов, палитра/slugify, ADR-015)
- `features/camera-presets/` — пресеты камеры (стор-команд top/front/side, кнопки шапки, ADR-018)
- `features/measure-distance/` — измерение расстояний (режим-переключатель, два клика по облаку, ADR-019)
- `features/export-annotation/` — выгрузка JSON по схеме v2
- `features/export-coco/` — выгрузка image-сцен в COCO JSON (rect/polygon)
- `features/export-yolo/` — выгрузка image-сцен в YOLO zip (rect, `labels/` + `classes.txt`)
- `features/export-kitti/` — выгрузка KITTI label `.txt` (velodyne-конвенция, ADR-016)
- `features/export-nuscenes/` — выгрузка nuScenes zip (13 devkit-таблиц, fflate, ADR-017)
- `features/auth/` — аутентификация (ADR-020): стор {status, user}, LoginView, login/logout/checkSession; регистрирует 401-обработчик в api-client
- `features/review-workflow/` — статусы сцен (ADR-021): review-api, use-review-store (привязка по sceneKey,
  статус из автосейва), матрица `availableReviewActions(status, role)`, StatusBadge, ReviewControls
  (кнопки действий + диалоги отклонения/истории) в шапке редактора и бейдж в библиотеке
- `features/theme/` — переключение светлой/тёмной темы (класс `.dark` на `<html>`)
- `shared/model/app-view-store.ts` — переключение экранов login/library/editor (роутера нет)
- `shared/api/base-url.ts` — базовый URL backend (env `VITE_ANNOTATION_API_BASE_URL`, dev-дефолт localhost:8080)
- `shared/api/api-client.ts` — `apiFetch`: всегда `credentials: 'include'` (сессия — HttpOnly-cookie, ADR-030), режим `unauthorized: 'global' | 'manual'` (global 401 → logout + экран логина, manual — для auth-проверок), единственный файл с прямым fetch (eslint); `shared/api/legacy-auth-token.ts` — единственный доступ к legacy `pca.auth.token` (переходный Bearer, удаляется только после подтверждённой cookie-миграции)
- `shared/wasm/point-cloud-parser.ts` — фасад над Web Worker (ADR-023): `parsePointCloudFile(file, { onProgress? })`, worker singleton с пересозданием после terminate/error, `cancelPointCloudImport`; fallback без Worker — прежний синхронный путь (jsdom). Протокол — `worker-protocol.ts`, сам worker — `point-cloud-parser.worker.ts` (WASM живёт только там + fallback). Бинарный контракт (ADR-022/024/029): `parse_point_cloud` возвращает `{ format, positions, overviewPositions, lodNodes }` (координаты — Float32Array с плоским интерливом x,y,z, transferable; узлы — structured clone). Тип сцены — `entities/point-cloud` (`PointCloudScene` + helper `pointCount`); массивов JS-объектов точек в коде нет.

## Stores (Zustand, один на домен)

- `usePointCloudViewerStore` — widgets/point-cloud-viewer/model/
- `useCuboidAnnotationStore` — widgets/cuboid-annotation/model/ (3D-история через общие snapshot-примитивы)
- `useImageAnnotationStore` — widgets/image-viewer/model/ (2D objects/tags, draft/selection, отдельная история)
- `useAnnotationSaveStatusStore` — features/autosave-annotations/model/
- `useAnnotationClassesStore` — features/annotation-classes/model/ (справочник классов, оптимистичный CRUD)
- `useSceneLibraryStore` — features/scene-library/model/ (список реестра)
- `useDeleteSceneStore` — features/delete-scene/model/ (подтверждение удаления)
- `useExpectedSceneFileStore` — features/open-scene/model/ (ожидаемое имя файла)
- `useImportFromHuggingFaceStore` — features/import-from-huggingface/model/ (wizard: шаг, дерево, выбор, прогресс)
- `useReviewStore` — features/review-workflow/model/ (статус открытой сцены, история, переходы)
- `useAppViewStore` — shared/model/ (экран library/editor)

## Соглашения

- Серверные вызовы — только через `apiFetch` из `shared/api/api-client.ts` (cookie-сессия через `credentials: 'include'`, 401 → logout), в `features/*/api`; прямой fetch — только в самом api-client, не из компонентов. Новый код не читает `pca.auth.token` — legacy-токен доступен только через `shared/api/legacy-auth-token.ts`.
- Ошибки, видимые пользователю, — на русском.
- Naming: файлы kebab-case, компоненты PascalCase.tsx, сторы `use{Name}Store`.
- Тесты требуют собранного `@pca/wasm` (артефакты wasm-pack не коммитятся) — CI собирает wasm перед vitest.
- E2E-порты переопределяются `E2E_PORT` (dev) и `E2E_API_PORT` (API) — при параллельной работе агентов каждому своя пара; перед прогоном убеждаться, что на портах нет чужого dev-сервера (тесты должны идти против кода своего worktree).
- `tsconfig.json` (strict + `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax` и др.) — не ослаблять; `any` и non-null assertion `!` запрещены (`strictTypeChecked`).
- TanStack Query / Shadcn / React Router / Potree не установлены — не использовать до появления в deps.
