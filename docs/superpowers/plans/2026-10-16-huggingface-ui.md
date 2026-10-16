# План: UI импорта с HuggingFace (issue #52)

**Spec:** `docs/superpowers/specs/2026-10-16-huggingface-ui-design.md` (Approved 2026-10-16)
**Ветка:** `52-huggingface-ui` ← `main`
**Коммиты:** `#52 <en>`

## Task 1: shared/api/base-url.ts + миграция фич

**Files:**
- Create: `packages/web/src/shared/api/base-url.ts`, `packages/web/src/shared/api/index.ts`
- Modify: `features/scene-library/api/scenes-api.ts`, `features/autosave-annotations/api/annotation-api.ts`, `features/delete-scene/api/delete-scene.ts` — удалить локальные копии `getAnnotationApiBaseUrl`, импорт из `@/shared/api`

- [x] Перенести хелпер как есть (dev → `http://localhost:8080`, prod → относительный)
- [x] Мигрировать 3 существующие фичи; прогнать их unit-тесты (моки api-модулей не должны сломаться)

## Task 2: API-клиент и SSE-парсер фичи

**Files:**
- Create: `features/import-from-huggingface/api/huggingface-api.ts`
- Create: `features/import-from-huggingface/lib/parse-sse-stream.ts`
- Create: `features/import-from-huggingface/model/types.ts`

- [x] `types.ts`: `HfDatasetSummary`, `HfTreeEntry`, `ImportEvent` (discriminated union по `type`, зеркало backend JSON)
- [x] `huggingface-api.ts`: `searchHfDatasets(q, limit)`, `fetchHfTree(owner, name, path)` — fetch + `!response.ok` → русские ошибки; base URL из `@/shared/api`
- [x] `parse-sse-stream.ts`: `parseSseStream(response: Response): AsyncGenerator<ImportEvent>` — getReader, TextDecoder {stream:true}, буфер по `\n\n`, строки `data:` → JSON.parse, комментарии `: keep-alive` пропускаются
- [x] `startHfImport(owner, dataset, paths, signal)` → `parseSseStream(fetch(...))`
- [x] Unit-тесты парсера: полные кадры, кадр разорван между чанками, keep-alive, несколько событий в одном чанке, error-событие

## Task 3: zustand-стор диалога

**Files:**
- Create: `features/import-from-huggingface/model/import-from-huggingface-store.ts`

- [x] Состояние по спеке: `isOpen, step, query, datasets, datasetsStatus, treePath, treeEntries, treeStatus, selectedPaths: Set<string>, progress: Record<string, FileProgress>, abortController`
- [x] Действия: `open/close` (close на шаге progress = abort + reset), `search`, `selectDataset`, `navigateTree`, `togglePath` (лимит 50), `startImport` (обработка событий → progress; import_done → refresh реестра + тост), `cancelImport`
- [x] Unit-тесты стора: переходы, маппинг событий (started/progress/completed/error/done), отмена, кеш-Хит (started+completed без progress), лимит 50

## Task 4: UI диалога

**Files:**
- Create: `ui/import-from-huggingface-dialog.tsx`, `ui/dataset-search-step.tsx`, `ui/dataset-tree-step.tsx`, `ui/import-progress-step.tsx`, `ui/import-from-huggingface-button.tsx`, `index.ts`
- Modify: `widgets/scene-library/ui/scene-library-page.tsx` (кнопка в шапку)

- [x] Диалог по образцу ConfirmDialog: fixed overlay, role="dialog" aria-modal, карточка `max-w-2xl`; на шаге progress клик по подложке не закрывает
- [x] Шаг поиска: input (debounce 300 мс + Enter), список датасетов (id, downloads, теги), skeleton/empty-стates
- [x] Шаг дерева: breadcrumbs/назад, каталоги → навигация, файлы: чекбокс только у `importable`, размер в МБ; «Импортировать (N)» disabled при N=0
- [x] Шаг прогресса: строки файлов с баром (`bytes/size`, `size=null` → indeterminate), error-строки красным с message, кнопки «Отмена» (во время) / «Готово» + «Открыть» у done-строк (после import_done)
- [x] Тексты на русском; семантические токены (ADR-008); иконки lucide-react; без `any`
- [x] Component-тесты: happy path поиск→дерево→импорт (мок api), disabled не-importable, отмена вызывает abort

## Task 5: открытие HF-сцены во вьювере

**Files:**
- Create: `features/open-scene/model/open-hf-scene.ts`
- Modify: `features/open-scene/ui/open-scene-button.tsx` (по `source`), `features/scene-library/model/scene-summary.ts` (проверить наличие `source`)

- [x] `openHfScene(scene)`: `GET /api/scenes/{id}/cloud` → Blob → File → `parsePointCloudFile` (WASM) → `applySuccessfulSceneImport` (переиспользовать из import-point-cloud/lib) → `openEditor()`; ошибки → тост
- [x] `OpenSceneButton`: `source === 'huggingface'` → `openHfScene`, иначе текущий путь (expected file)
- [x] Unit-тесты: мок fetch + парсера; выбор ветки по source

## Task 6: документация и проверки

- [x] `docs/adr.md` — ADR-014 (UI импорта: fetch-SSE, открытие через /cloud, shared/api)
- [x] Корневой `AGENTS.md` — M8: «сделано: backend #50, SSE #51, UI #52»
- [x] `packages/web/AGENTS.md` — features += import-from-huggingface, shared += api
- [x] `docs/roadmap-huggingface-import.md` — статус: реализовано полностью
- [x] `README.md` — проверить, не затронуты ли команды/стек (по правилу проекта)
- [x] `corepack pnpm agent:check` (format/lint/typecheck/test) — зелёный
- [x] `E2E_PORT=5174 corepack pnpm -F web test:e2e` — зелёный
- [x] `cargo test --workspace` — регрессия (backend не менялся)
- [x] Self-review по спеке; `gh pr create` (Closes #52) → CI → мерж по команде

## Риски

- `ReadableStream` в jsdom: парсер тестируем на рукодельном reader'е (массив чанков), не на живом fetch.
- Миграция shared/api: моки `vi.mock('../api/...')` адресуют модуль фичи — не ломаются; проверить прогоном.
- Размер диалога дерева на больших датасетах: без пагинации (YAGNI), `tree` отдаёт один каталог за запрос — приемлемо.
