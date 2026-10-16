# Дизайн: UI импорта с HuggingFace (issue #52)

**Status:** Approved (2026-10-16)
**Scope:** только frontend (`packages/web`). Backend готов (#50, #51, ADR-012/013).

## Контекст

Backend даёт полный контур: `search`, `tree`, синхронный `download`, SSE-стрим
`POST /api/huggingface/import` (отмена = разрыв соединения) и раздачу облаков
`GET /api/scenes/{id}/cloud`. UI импорта нет — `features/import-from-huggingface/`
не существует. Текущее «открытие сцены из реестра» = повторный выбор локального
файла (`useExpectedSceneFileStore`), что для HF-сцен бессмысленно.

Зафиксированные решения (обсуждены и одобрены, варианты A/A/A):

- **Размещение (A):** кнопка «Импорт с HuggingFace» в шапке `SceneLibraryPage`,
  wizard-диалог: поиск → дерево файлов → прогресс. Импорт создаёт сцены в реестре —
  вход живёт рядом с реестром.
- **Открытие HF-сцены (A):** для `source='huggingface'` кнопка «Открыть» качает облако
  с `GET /api/scenes/{id}/cloud` → WASM-парсинг → вьювер, без выбора локального файла.
  В диалоге после `import_done` у успешных файлов — кнопка «Открыть» (sceneId уже
  в событии). Полный круг UX, критерий issue покрыт.
- **shared/api (A):** `getAnnotationApiBaseUrl` выносится в `shared/api/base-url.ts`,
  все четыре фичи (scene-library, autosave-annotations, delete-scene,
  import-from-huggingface) переводятся на него. Четвёртый дубль — порог.

## Архитектура (FSD)

```
shared/api/base-url.ts                    # getAnnotationApiBaseUrl() — единая точка
features/import-from-huggingface/
  index.ts                                # public API: ImportFromHuggingFaceButton, Dialog
  api/huggingface-api.ts                  # searchHfDatasets, fetchHfTree, startHfImport (SSE)
  lib/parse-sse-stream.ts                 # fetch ReadableStream → AsyncIterable<ImportEvent>
  model/types.ts                          # HfDatasetSummary, HfTreeEntry, ImportEvent (зеркало backend)
  model/import-from-huggingface-store.ts  # zustand: isOpen, step, query, datasets, tree,
                                          #   selectedPaths, progress: Map<path, FileProgress>, abort
  ui/import-from-huggingface-button.tsx   # кнопка в шапку SceneLibraryPage
  ui/import-from-huggingface-dialog.tsx   # overlay по образцу ConfirmDialog (max-w-2xl)
  ui/dataset-search-step.tsx              # поиск: input + список датасетов
  ui/dataset-tree-step.tsx                # дерево: навигация по каталогам, чекбоксы importable
  ui/import-progress-step.tsx             # прогресс-бары, ошибки, «Открыть»/«Отмена»
features/open-scene/
  model/open-hf-scene.ts                  # fetch /api/scenes/{id}/cloud → Blob → WASM → setScene
  ui/open-scene-button.tsx                # source='huggingface' → openHfScene, иначе старый путь
widgets/scene-library/ui/scene-library-page.tsx  # += ImportFromHuggingFaceButton в шапку
```

Импорты строго вниз по FSD; `widgets/scene-library` использует public API фичи.

## Потоки

**Импорт (wizard):**
1. Поиск: `GET /search?q=…&limit=20` (debounce 300 мс, submit по Enter). Датасет → шаг 2.
2. Дерево: `GET /datasets/{owner}/{name}/tree?path=…`; навигация по `type:'dir'`,
   чекбоксы на `importable: true` файлах; «Импортировать (N)» → шаг 3.
3. Прогресс: `POST /import { owner, dataset, paths }` через `fetch` + ReadableStream;
   события обновляют `progress` в сторе. `file_progress.bytes/size` → бар; `size: null`
   → неопределённый индикатор. `error` → красная строка с `message`. Отмена — кнопка
   → `AbortController.abort()` (backend чистит `.part`, ADR-013).
4. `import_done { total }` → `useSceneLibraryStore.refresh()` + тост
   «Импортировано N из M» (или «Ничего не импортировано» при total=0). Успешные файлы
   получают кнопку «Открыть» (sceneId из `file_completed`).

**Открытие HF-сцены:** `GET /api/scenes/{id}/cloud` → `Blob` → `parsePointCloudFile`
(WASM, правило №1) → `applySuccessfulSceneImport` (тот же путь, что локальный импорт:
сброс cuboid-разметки, setScene, autosave suppression) → `openEditor()`. Ошибки — тост.

## Состояние диалога (zustand-стор)

```ts
step: 'search' | 'tree' | 'progress'
progress: Record<path, { status: 'pending'|'loading'|'done'|'error', bytes: number,
                        size: number | null, sceneId?: number, message?: string }>
abortController: AbortController | null
```

Правила: повторное открытие диалога — сброс до `search`; закрытие во время импорта =
отмена (abort); диалог не закрывается по клику на подложку на шаге `progress`
(только явная «Отмена»/«Готово») — защита от случайной отмены.

## Правила и ограничения

- SSE — только `fetch` + `response.body.getReader()` + ручной парсинг `data:`-кадров
  (буфер по `\n\n`, `TextDecoder {stream:true}`, keep-alive-комментарии пропускаются).
  `EventSource` не поддерживает POST.
- Тексты UI и ошибок — на русском (правило проекта).
- Стили — Tailwind, только семантические токены (ADR-008): bg-base/surface/raised,
  text-fg/muted, bg-accent, text-danger. Новый диалог — по образцу ConfirmDialog.
- Иконки — lucide-react. Без `any`. Парсинг облаков — только WASM.
- Лимит 50 файлов на импорт (ориентир roadmap) — дублируем в UI: чекбоксы сверх лимита
  блокируются с подсказкой; backend валидирует независимо.

## Швы под будущее

1. `parse-sse-stream.ts` — generic-парсер событий; переиспользуется для любых
   SSE-эндпоинтов (прогресс парсинга, M7).
2. `openHfScene` — точка, где позже появится выбор LOD/тайлов вместо полного файла.
3. `shared/api` — база для будущего query-клиента (кэширование/ретраи), если появится.
4. Стор диалога держит `progress` как Record — легко добавить повторный импорт
   упавших файлов (кнопка «Повторить» на error-строке; отложено, YAGNI).

## Тестирование

- Unit: `parse-sse-stream` (чанки, разорванные кадры, keep-alive, error-событие);
  стор (переходы шагов, маппинг событий в progress, отмена, reset);
  `openHfScene` (мок fetch + WASM-парсера).
- Component (testing-library): диалог — поиск → выбор датасета → дерево → выбор файлов
  (не-importable disabled) → прогресс (мок `startHfImport` async-генератором) → тост;
  кнопка в шапке библиотеки.
- Регрессия: существующие тесты фич на `shared/api`-миграции (моки модулей не ломаются —
  мокируется api-модуль фичи, а не fetch).
- e2e: критический путь не меняется; отдельный e2e для HF-импорта — отложено
  (нужен мок backend; кандидат на M9).

## Не входит (YAGNI)

- Повторный импорт упавших файлов, мультисортировка/фильтры поиска, пагинация дерева,
  отображение `source` в реестре (бейдж), e2e с живым backend, переподключение SSE.
