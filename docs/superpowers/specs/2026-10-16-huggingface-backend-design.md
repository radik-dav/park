# Дизайн: HuggingFace backend-клиент + кеш облаков + отдача облака фронту (issue #50)

**Status:** Approved (2026-10-16)
**Scope:** только backend. SSE-прогресс — #51, UI — #52.

## Контекст

Сцена существует, только если есть локальный файл на диске пользователя (ADR-010).
Веха M8 добавляет импорт датасетов с HuggingFace по спеке
`docs/roadmap-huggingface-import.md`. Issue #50 — первый шаг: backend-клиент
(search/tree/download), кеш скачанных облаков и отдача облака фронту, чтобы после
мержа сценарий работал end-to-end (скоуп A, одобрен).

Зафиксированные решения (обсуждены и одобрены):

- **Скоуп A:** #50 включает `GET /api/scenes/{id}/cloud` и регистрацию скачанной
  сцены в реестре — «шов» ADR-010 реализуется здесь, #51/#52 не несут
  инфраструктурной работы.
- **Хранение A:** облака — файлы на диске (`{STORAGE_PATH}/clouds/...`), метаданные —
  в SQLite (миграция 0004). Не BLOB: файлы до 512 МБ, стриминг с FS дешевле,
  кеш чистится независимо от БД.
- **Кеш A (идемпотентность):** повторный импорт того же `(owner, dataset, path)` не
  качает файл — отвечает существующей сценой. Ревизия датасета пиннится на commit SHA
  в момент скачивания: аннотации не «уплывут» из-под сцены при обновлении датасета.

## Архитектура

```
api/handlers/huggingface.rs   # HTTP: search, tree, download
api/handlers/scenes.rs        # += get_scene_cloud
application/huggingface.rs    # оркестрация: validate → resolve revision → download → register
infrastructure/huggingface.rs # трейт HuggingFaceClient + HuggingFaceApiClient (reqwest)
infrastructure/cloud_store.rs # CloudStore: раскладка путей, запись, открытие файла
migrations/0004_scene_clouds.sql
```

Трейт `AnnotationRepository` расширяется методом регистрации сцены с облаком
(`save_scene_cloud`) и чтением `cloud_path`; `SceneSummary` получает реальное
значение `source` из БД (сейчас захардкожено `'local-file'`).

## Эндпоинты

| Метод | Путь | Ответ | Ошибки |
|---|---|---|---|
| GET | `/api/huggingface/search?q={query}&limit=20` | `HfDatasetSummary[]` (`id`, `author`, `downloads`, `tags`, `lastModified`) | 502 HF недоступен |
| GET | `/api/huggingface/datasets/{owner}/{name}/tree?path={path}` | `HfTreeEntry[]` (`path`, `type: file\|dir`, `size`, `importable`) | 404 датасет/путь, 502 |
| POST | `/api/huggingface/download` `{ owner, dataset, path }` | `SceneSummary` (200 — скачано или уже было в кеше) | 404, 413 размер, 422 расширение, 502 |
| GET | `/api/scenes/{id}/cloud` | байты файла (стриминг, `ServeFile`) | 404 нет сцены или сцена local-file |

`importable: true` — только файлы `.pcd/.ply/.las/.laz` (совпадает с WASM-парсером).

## Хранение

**Миграция 0004:**

```sql
ALTER TABLE scenes ADD COLUMN source TEXT NOT NULL DEFAULT 'local-file';
ALTER TABLE scenes ADD COLUMN cloud_path TEXT;
ALTER TABLE scenes ADD COLUMN hf_revision TEXT; -- commit SHA, пиннинг ревизии датасета
```

**Раскладка кеша:** `clouds/{owner}/{dataset}/{path}` — зеркалит структуру
репозитория HF. `cloud_path` в БД — относительный путь внутри `clouds/`.

**Удаление сцены** (`DELETE /api/scenes/{id}`): дополнительно удаляет файл облака,
если `cloud_path` не NULL.

## Правила и безопасность

- `HF_TOKEN` — только env backend, опционален (публичные датасеты работают без
  токена); никогда не попадает в ответы API — покрыто тестом.
- Валидация ДО скачивания: расширение (иначе 422) и размер ≤ `MAX_POINT_CLOUD_FILE_SIZE_BYTES`
  (512 МБ; берётся из tree-метаданных `size` / `lfs.size`, иначе 413).
- Скачивание пиннится: сначала `GET /api/datasets/{owner}/{name}/revision/{ref}` (или
  `?expand[]=` на info) → commit SHA, затем `resolve/{sha}/{path}` (LFS-редиректы
  следует reqwest).
- Сообщения ошибок — на русском (правило проекта).

## Швы под будущее (явное требование)

1. `HuggingFaceClient` — трейт; COPC/S3/иной источник = новая реализация, API не меняется.
2. `CloudStore` — единая точка доступа к байтам облаков; в M7/M8+ расширяется
   отдачей тайлов/чанков без изменения handlers.
3. Раскладка `clouds/{owner}/{dataset}/{path}` — корень для будущих LOD-тайлов
   рядом с исходником.
4. `scenes.source` — открытое множество (`'local-file'` | `'huggingface'` | будущие).
5. `GET .../cloud` через `ServeFile` (tower-http) — поддерживает `Range:` из коробки;
   COPC-стриминг байтовых диапазонов позже не потребует нового эндпоинта.
6. `scenes.hf_revision` — задел под осмысленную фичу «обновить сцену» (M10+).

## Тестирование

- Unit (application, мок `HuggingFaceClient`): оркестрация, идемпотентность,
  отказ по размеру/расширению без обращения к сети.
- Client (wiremock против `HuggingFaceApiClient`): парсинг search/tree, LFS-размер,
  пиннинг SHA в URL скачивания.
- Integration (`tests/huggingface_api.rs`): download → сцена в реестре с
  `source='huggingface'` → `GET /cloud` отдаёт байты; повторный download не качает
  (счётчик вызовов мока); удаление сцены чистит файл; 404/413/422/502; токен не
  утекает в ответы.
- Каскад удаления ревизий (#45) не затрагивается.

## Не входит (YAGNI)

- SSE-прогресс (#51), UI импорта (#52), мультифайловый импорт за один запрос,
  обновление сцены при смене датасета на HF, квоты кеша и его eviction.
