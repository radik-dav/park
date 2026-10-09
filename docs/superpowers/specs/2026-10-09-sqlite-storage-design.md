# Спека: миграция хранилища аннотаций на SQLite (sqlx)

- **Issue:** [#42 Migrate annotation storage to SQLite (sqlx)](https://github.com/radik-dav/point-cloud-app/issues/42)
- **Дата:** 2026-10-09
- **Статус:** одобрено пользователем (варианты A/A/A/A по всем развилкам)

## Контекст и цель

Файловое хранилище `{STORAGE_PATH}/annotations/*.json` не масштабируется: реестр сцен (#43),
история ревизий (#45), конкурентность. Переходим на SQLite через sqlx 0.8.
JSON схема v1 остаётся exchange-форматом — REST-контракт не меняется.

Принятые решения (brainstorming):

1. **Стиль sqlx:** runtime-запросы `sqlx::query` + миграции `sqlx::migrate!()`.
   Без compile-time макросов и `.sqlx/`-кэша — CI и локальная сборка не требуют живой БД.
2. **СУБД:** SQLite (WAL). Хранилище прячется за трейт — задел под PostgreSQL в M10.
3. **Схема:** обе таблицы (`scenes` + `annotation_documents`) создаются сейчас;
   сцена upsert'ится из документа при POST. Реестр сцен как API — в #43.
4. **Импорт старых файлов:** отдельный бинарник `import-storage`, явный запуск, идемпотентен.
5. **Ревизии:** только счётчик `revision` (инкремент в транзакции). История версий — #45.

## Архитектура

Облегчённое доменное разделение (без CQRS/hexagonal):

```
packages/api/src/
  main.rs                  # env: DATABASE_URL (sqlite:./storage/pca.db), PORT (8080)
  lib.rs                   # AppState { repo: Arc<dyn AnnotationRepository> }, build_app()
  domain/
    mod.rs
    scene.rs               # Scene { id, scene_key, file_name, format, created_at, updated_at }
    annotation.rs          # AnnotationDocument { scene_id, document: Value, revision, updated_at }
  application/
    mod.rs
    repository.rs          # трейт AnnotationRepository: save(Value) / load(scene_key)
  infrastructure/
    mod.rs
    sqlite.rs              # SqliteAnnotationRepository (sqlx::SqlitePool)
  api/                     # handlers/errors/mod — контракт без изменений
  bin/
    import-storage.rs      # импорт {STORAGE_PATH}/annotations/*.json в SQLite
migrations/
  0001_init.sql            # scenes + annotation_documents
```

Старый `src/storage/annotation_store.rs` (файловое хранилище) удаляется.

## Схема БД (`migrations/0001_init.sql`)

```sql
CREATE TABLE scenes (
    id         INTEGER PRIMARY KEY,
    scene_key  TEXT NOT NULL UNIQUE,   -- scene.sourcePointCloud.relativePath
    file_name  TEXT NOT NULL,          -- последний сегмент пути
    format     TEXT NOT NULL,          -- расширение (pcd/ply/las/laz), lower-case
    created_at TEXT NOT NULL,          -- RFC3339 UTC
    updated_at TEXT NOT NULL
);

CREATE TABLE annotation_documents (
    scene_id   INTEGER PRIMARY KEY REFERENCES scenes(id),
    document   TEXT NOT NULL,          -- JSON документ по схеме v1 (как TEXT)
    revision   INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);
```

## Поведение API (обратная совместимость)

- `POST /api/annotations` — одна транзакция:
  1. извлечь `scene_key` из `scene.sourcePointCloud.relativePath` (пустой/нет → 400,
     сообщение «Отсутствует scene.sourcePointCloud.relativePath», как сейчас);
  2. upsert `scenes` по `scene_key` (обновляя `file_name`, `format`, `updated_at`);
  3. upsert `annotation_documents`: при конфликте `revision = revision + 1`, `updated_at = now`.
  Ответ — сохранённый документ, как сейчас.
- `GET /api/annotations/{scene_id}` — SELECT по `scene_key`; 404, если нет (как сейчас).
- Пул: `SqlitePool`, WAL (`PRAGMA journal_mode=WAL`), `foreign_keys=ON`.
- Миграции применяются при старте сервера и импорт-скрипта (`sqlx::migrate!()`).

## Env и запуск

- `DATABASE_URL` — строка подключения SQLite; по умолчанию `sqlite:./storage/pca.db`.
  Каталог БД создаётся автоматически. `PORT` — без изменений (8080).
- `STORAGE_PATH` из сервера **удаляется**; остаётся только аргументом `--storage-path`
  у импорт-скрипта.
- Frontend не меняется (`VITE_ANNOTATION_API_BASE_URL` и контракт те же).

## Скрипт импорта (`src/bin/import-storage.rs`)

```
cargo run -p pca-api --bin import-storage -- --storage-path ./storage [--database-url sqlite:./storage/pca.db]
```

- Читает `{storage-path}/annotations/*.json`; `scene_key` и метаданные сцены берутся **из самого
  документа** (`scene.sourcePointCloud.relativePath` и далее), имя файла не декодируется.
  Upsert сцены и документа: revision=1 при первом импорте; повторный запуск инкрементирует
  revision — идемпотентность по содержимому не гарантируем, гарантируем отсутствие дублей.
- Печатает отчёт: `imported: N, skipped: M` + по каждому skipped — файл и причина.
- Exit code: 0, даже если часть файлов пропущена (отчёт достаточен); != 0 при фатальных
  ошибках (нет каталога, БД недоступна).

## Ошибки

- `domain`/`infrastructure` ошибки — thiserror, маппятся в `ApiError` (сообщения на русском).
- sqlx-ошибки: `Database` → 500 «Ошибка базы данных: …», без утечки SQL наружу.
- `unwrap`/`expect` в прод-коде запрещены (правило сохраняется).

## Зависимости

- Добавить: `sqlx = { version = "0.8", features = ["runtime-tokio-rustls", "sqlite", "migrate", "chrono"] }`.
- Удалить: `percent-encoding` (нужен был только для кодирования имён файлов; импорт-скрипт
  берёт scene_key из документа).
- `async-trait` уже есть — используется для трейта репозитория.

## Тесты

- `tests/annotations_api.rs` — тот же набор кейсов на SQLite в tempfile
  (`DATABASE_URL=sqlite:{tmp}/test.db`): POST → GET round-trip, 404 на отсутствующую сцену,
  400 на документ без scene_key, инкремент revision при повторном POST.
- `tests/import_storage.rs` — фикстура из 2–3 JSON-файлов (валидные + битый) → прогон
  бинарника (или его логики как функции) → проверка содержимого БД и отчёта.
- Юнит-тесты домена: извлечение scene_key/file_name/format из документа.

## Docker / CI

- `docker/api.Dockerfile` — `ENV STORAGE_PATH=/data/storage` заменяется на
  `ENV DATABASE_URL=sqlite:/data/storage/pca.db`; сборка без изменений.
- `compose.yaml` (корень) — в сервисе `api` env `STORAGE_PATH` → `DATABASE_URL`;
  named volume на `/data/storage` сохраняется (теперь там файл БД).
- CI: `cargo test --workspace` покрывает новое; дополнительных сервисов не нужно.

## Документация (в том же PR)

- `docs/adr.md` — ADR-009 «Хранилище аннотаций: SQLite (sqlx) вместо JSON-файлов»:
  контекст, почему SQLite а не Postgres (single-user MVP, zero-ops; Postgres — задел на M10
  через трейт), последствия (DATABASE_URL, миграции, import-storage).
- Корневой `AGENTS.md` — секция Env (DATABASE_URL вместо STORAGE_PATH), строка packages/api,
  таблица Roadmap (M6 частично реализуется — осторожно: пометить только факт).
- `packages/api/AGENTS.md` — новая структура слоёв, env, команда импорта.
- `README.md` — env и команды backend, абзац про хранение.

## Не входит (другие issue)

- #43 — API/UI реестра сцен (таблица есть, эндпоинтов нет).
- #44 — валидация документа по JSON Schema на backend.
- #45 — история ревизий (есть только счётчик).
- Миграция на PostgreSQL — только задел через трейт.

## Acceptance criteria (маппинг на issue)

- [ ] POST/GET /api/annotations работают поверх SQLite
- [ ] Существующие файлы хранилища мигрируются скриптом `import-storage`
- [ ] Integration-тесты и docker обновлены
- [ ] ADR-009 зафиксирован
