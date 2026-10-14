# Спека: реестр сцен — API и библиотека (issue #43)

- **Issue:** [#43 Add scenes registry: API and library UI](https://github.com/radik-dav/point-cloud-app/issues/43)
- **Дата:** 2026-10-13
- **Статус:** одобрено пользователем (варианты A/A/D/A по развилкам)
- **Зависит от:** #42 (SQLite-хранилище, таблица `scenes` существует и наполняется)

## Контекст и цель

Сцена «живёт» только в браузере: identity — имя файла (`relativePath`). Нужны реестр сцен
на backend и экран библиотеки в UI. Backend **не хранит** сами облака точек — только
аннотации; открытие сцены из библиотеки = повторный выбор того же файла с диска
аннотации подхватываются существующим restore-механизмом при импорте).

Принятые решения (brainstorming):

1. **Открытие сцены:** через повторный выбор файла (вариант A). Backend-хранение облаков —
   будущая отдельная задача (вероятно, в M8), шов заложен (см. ниже).
2. **Идентификатор в API реестра:** числовой `id` (PK таблицы `scenes`). Эндпоинты аннотаций
   остаются на `scene_key` — обратная совместимость.
3. **UI:** отдельный экран библиотеки (вариант D), переключение экранов через zustand без
   роутера. Не модалка и не левая панель — библиотека вырастет (фильтры, статусы в M10).
4. **Несовпадение файла при открытии:** блокируем с понятным toast, остаёмся в библиотеке.
   Переименование/перепривязка — отдельная будущая задача, не побочный эффект открытия.

## Backend

### Новые эндпоинты

- `GET /api/scenes` — `200 OK`, массив `SceneSummary`:

```json
[
  {
    "id": 1,
    "sceneKey": "demo-scene.pcd",
    "fileName": "demo-scene.pcd",
    "format": "pcd",
    "source": "local-file",
    "objectCount": 3,
    "updatedAt": "2026-10-13T12:00:00+00:00"
  }
]
```

Сортировка `updated_at DESC`, пагинации нет (single-user MVP).

- `DELETE /api/scenes/{id}` — числовой id. В одной транзакции: `DELETE FROM annotation_documents
  WHERE scene_id = ?`, затем `DELETE FROM scenes WHERE id = ?` (SQLite не позволяет добавить
  `ON DELETE CASCADE` к существующему FK без пересоздания таблицы — каскад в коде).
  `204 No Content` при успехе, `404 {"error": "Сцена не найдена"}` — если id не существует.

CORS: добавить `Method::DELETE` в allow_methods.

### Миграция `0002_scene_object_count.sql`

```sql
ALTER TABLE annotation_documents ADD COLUMN object_count INTEGER NOT NULL DEFAULT 0;
```

`object_count` вычисляется в Rust при save (`document["objects"]` как массив → len, иначе 0)
и пишется в той же транзакции — список сцен не парсит JSON на каждую строку.

### Изменения в слоях

- `domain/scene.rs`: + `SceneSummary { id, scene_key, file_name, format, source, object_count,
  updated_at }` (serde, camelCase); `SceneSource` — пока единственное значение `"local-file"`,
  строкой (шов под `huggingface`/server в будущем).
- `application/repository.rs`: трейт += `list_scenes() -> Result<Vec<SceneSummary>,
  RepositoryError>` и `delete_scene(id: i64) -> Result<(), RepositoryError>`
  (`NotFound`, если сцены нет).
- `infrastructure/sqlite.rs`: реализации; `save` дополнительно пишет `object_count`.
- `api/handlers/scenes.rs`: `list_scenes`, `delete_scene`; маршруты в `api/mod.rs`.

## Frontend

### Экраны без роутера

- `shared/model/app-view.ts` (или `entities/`): `useAppViewStore` — `{ view: 'library' |
  'editor', openLibrary(), openEditor() }`.
- Старт приложения: `GET /api/scenes`; непустой → `library`, пустой/ошибка сети → `editor`
  (текущее поведение с EmptyState).
- `main.tsx`: по `view` рендерит `SceneLibraryPage` или текущий editor-компоновщик
  (AppHeader/viewer/сайдбар/AppStatusBar).

### Виджет библиотеки (`widgets/scene-library/`)

- Таблица/список строк: имя файла, формат (badge), число объектов, «обновлено»
  (относительное время на русском), действия «Открыть» (IconButton FolderOpen) и «Удалить»
  (IconButton Trash2, danger).
- Пустой реестр: EmptyState «Нет размеченных сцен» + кнопка «Выбрать файл» (обычный импорт).
- Кнопка «Выбрать файл» в шапке библиотеки — импорт новой сцены (тот же пайплайн).
- Данные: `features/scene-library/api/scenes-api.ts` (fetch, base URL
  `VITE_ANNOTATION_API_BASE_URL`) + zustand-стор `useSceneLibraryStore` (без TanStack —
  его нет в deps): состояния loading/error/loaded, `refresh()` после delete.

### Открытие сцены (`features/open-scene/`)

- `openScene(scene)`: открывает тот же `<input type="file">`-пайплайн, что и импорт
  (переиспользуем `use-point-cloud-file-import`), но с проверкой: `file.name !==
  scene.sceneKey` → toast «Выбранный файл `x` не соответствует сцене `y`», остаёмся в
  библиотеке. Совпал → обычный импорт (WASM-парсинг, restore аннотаций при совпадении
  scene_key уже встроен в autosave-фичу) → `openEditor()`.

### Удаление сцены (`features/delete-scene/`)

- Модальное подтверждение (примитив `shared/ui/confirm-dialog`, новый): «Удалить сцену
  `demo-scene.pcd` и её аннотации? Это действие нельзя отменить.» — Отмена / Удалить (danger).
- После DELETE → `refresh()` списка + toast «Сцена удалена».
- Если удалили сцену, открытую в редакторе: редактор не трогаем (файл на диске неизменён);
  следующий автосейв пересоздаст запись в реестре — осознанное поведение.

### Шов под server-side источники (будущее, сейчас НЕ реализуем)

- `source: 'local-file'` в `SceneSummary` — константа от backend.
- `features/open-scene` — единственное место, знающее «как получить байты облака»; для
  будущих `source: 'huggingface'`/server здесь появится fetch с backend, библиотека и API
  списка не изменятся.
- Нейминг нейтральный (`scenes`, без «point-cloud» в API реестра) — под будущие типы данных
  (изображения/видео, видение «CVAT/Label Studio, но лучше»).

## Ошибки и UX-копирайт

- Ошибки API на русском: «Сцена не найдена» (404), сетевые — «Не удалось загрузить список
  сцен» / «Не удалось удалить сцену» (toast).
- Несовпадение файла: «Выбранный файл `x` не соответствует сцене `y`».
- Все тексты UI — на русском (правило проекта).

## Тесты

**Backend** (`tests/scenes_api.rs`, integration):
- GET пустой список → `200 []`.
- POST аннотаций ×2 сцены → GET список: 2 записи, поля корректны, сортировка updated_at DESC,
  `objectCount` соответствует документу.
- DELETE существующей → `204`; повторный GET — сцены нет; `GET /api/annotations/{scene_key}`
  → 404 (документ удалён).
- DELETE несуществующей → `404 {"error": "Сцена не найдена"}`.

**Frontend** (vitest):
- `useAppViewStore`: переключение library/editor.
- Библиотека: рендер списка из мока API, пустое состояние, ошибка загрузки.
- open-scene: совпадение имени → вызван импорт + переход в editor; несовпадение → toast,
  импорт не вызван.
- delete-scene: отмена не удаляет; подтверждение → DELETE + refresh + toast.
- e2e критический путь не расширяем (покрытие юнит/integration).

## Документация (в том же PR)

- ADR-010 «Реестр сцен: экран библиотеки, числовой id, строгое сопоставление файла, шов под
  server-side источники» в `docs/adr.md`.
- `packages/api/AGENTS.md` — новые эндпоинты.
- `packages/web/AGENTS.md` — view-switching, виджет scene-library, фичи open-scene/delete-scene.
- Корневой `AGENTS.md` — M6: отметить #43 сделанной (после мержа), убрать «реестр сцен (#43)»
  из «Не реализовано».
- `README.md` — раздел «Интерфейс»: экран библиотеки.

## Не входит (будущие задачи)

- Хранение облаков на backend и открытие server-side сцен в один клик (вероятно, M8).
- Переименование/перепривязка сцены к другому имени файла.
- Пагинация/поиск/фильтры библиотеки, превью сцен.
- Валидация аннотаций по JSON Schema на backend (#44), история ревизий (#45).

## Acceptance criteria (маппинг на issue)

- [ ] Пользователь видит список размеченных сцен и открывает любую (через выбор файла)
- [ ] Удаление сцены удаляет её аннотации (с подтверждением)
- [ ] Тесты API и UI
