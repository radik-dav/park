# pca-api — Backend (Rust)

Stack: Rust 2024, axum 0.8, sqlx 0.8 (SQLite), tokio, serde, thiserror 2, tower-http (cors), tracing.
Полный контекст проекта — `../../AGENTS.md`.

## Run

```bash
cd packages/api && cargo run   # http://localhost:8080
cargo test -p pca-api          # integration-тесты (tests/annotations_api.rs, tests/import_storage.rs)
cargo clippy --workspace --all-targets -- -D warnings
cargo fmt --all --check
cargo run -p pca-api --bin import-storage -- --storage-path ./storage  # одноразовый импорт JSON-хранилища в SQLite
```

## Структура (domain/application/infrastructure, без CQRS)

```
src/
  main.rs               # env: DATABASE_URL (sqlite:./storage/pca.db), PORT (8080), ANNOTATION_REVISION_LIMIT (50; 0 = безлимит),
                        # STORAGE_PATH (./storage; clouds/ — кеш облаков), HF_TOKEN (опционально)
  lib.rs                # AppState { repo, huggingface, cloud_store }, async build_app(database_url, revision_limit, storage_path, hf_token)
  domain/               # scene.rs: SceneMeta, extract_scene_meta; huggingface.rs: HfDatasetSummary, HfTreeEntry, ImportEvent
  application/          # repository.rs: трейт AnnotationRepository, RepositoryError;
                        # validation.rs: валидация документов по схеме v1 (jsonschema);
                        # huggingface.rs: HuggingFaceService (оркестрация импорта, import_one/import_many)
  infrastructure/       # sqlite.rs (SqliteAnnotationRepository), import.rs (import_storage_dir),
                        # huggingface.rs (трейт HuggingFaceClient + reqwest, download_file_streaming),
                        # cloud_store.rs (CloudStore, write_streaming: .part + rename)
  api/                  # router + CORS, errors (ApiError), handlers/{annotations,classes,revisions,scenes,huggingface}.rs
  bin/import-storage.rs # одноразовый импорт {STORAGE_PATH}/annotations/*.json
migrations/             # sqlx-миграции (0001_init.sql … 0005_class_definitions.sql), применяются при старте
```

## API (MVP)

- `POST /api/annotations` — сохранить документ (scene_id из `scene.sourcePointCloud.relativePath`;
  upsert сцены + документа в одной транзакции, инкремент `revision`; документ валидируется по
  схеме v1 — невалидный отклоняется 422 с перечнем нарушений, модуль `application/validation.rs`)
- `GET /api/annotations/{scene_id}` — загрузить (404, если нет)
- `GET /api/scenes` — реестр сцен (SceneSummary[], сортировка updated_at DESC)
- `DELETE /api/scenes/{id}` — удалить сцену и её аннотации (204; 404, если нет)
- `GET /api/annotations/{scene_id}/revisions` — история ревизий (RevisionSummary[], revision DESC)
- `GET /api/annotations/{scene_id}/revisions/{n}` — документ ревизии (404 «Ревизия не найдена»)
- `GET /api/huggingface/search?q=&limit=` — поиск датасетов HF (прокси; токен только backend)
- `GET /api/huggingface/datasets/{owner}/{name}/tree?path=` — дерево файлов (importable: pcd/ply/las/laz)
- `POST /api/huggingface/download` `{ owner, dataset, path }` → SceneSummary (идемпотентно; 404/413/422/502)
- `POST /api/huggingface/import` `{ owner, dataset, paths[] }` → SSE-стрим `ImportEvent`
  (`file_started/file_progress/file_completed/import_done/error`, ADR-013; отмена — разрыв соединения; 400 на пустой `paths`)
- `GET /api/scenes/{id}/cloud` — байты кешированного облака (ServeFile, Range; 404 — local-file)
- `GET /api/classes` — справочник классов (ClassDefinition[], сортировка label ASC; ADR-015)
- `POST /api/classes` `{ id?, label, color }` — создать класс (201; 409 дубликат id/label, 422 валидация slug/цвета; без id — генерируется из label)
- `PUT /api/classes/{id}` `{ label, color }` — править label/цвет (404; 409 дубликат label; slug неизменяем)
- `DELETE /api/classes/{id}` — удалить класс (204; 404; документы аннотаций не затрагиваются)

## Добавить endpoint

1. handler в `src/api/handlers/` (или расширить annotations.rs)
2. маршрут + CORS-методы в `src/api/mod.rs`
3. логика хранилища — через трейт `AnnotationRepository` (реализация в `src/infrastructure/`)
4. integration-тест в `tests/`

## Style

- thiserror; сообщения пользовательских ошибок — на русском
- Не `unwrap()`/`expect()` в прод-коде; ошибки — через `?` c маппингом в ApiError
- `DATABASE_URL` — строка подключения SQLite; `HF_TOKEN` — опциональный токен HF (только Authorization-заголовок, в ответы не попадает); cargo watch не установлен. Runtime-запросы sqlx (без `query!`-макросов и `.sqlx/`-кэша)
