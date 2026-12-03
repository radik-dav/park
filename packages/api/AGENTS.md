# pca-api — Backend (Rust)

Stack: Rust 2024, axum 0.8, sqlx 0.9.1 (SQLite, crates.io), tokio, serde, thiserror 2, tower-http (cors), tracing.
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
                        # STORAGE_PATH (./storage; clouds/ — кеш облаков), HF_TOKEN (опционально),
                        # PCA_OWNER_USERNAME / PCA_OWNER_PASSWORD (bootstrap owner), PCA_CORS_ORIGINS (CORS/Origin-allowlist),
                        # PCA_AUTH_COOKIE_SECURE (Secure-флаг cookie, дефолт true; false — только HTTP LAN),
                        # PCA_SQLITE_BUSY_TIMEOUT_MS (ожидание занятой SQLite, дефолт 5000),
                        # PCA_MAX_CLOUD_FILE_SIZE_BYTES (лимит импорта HF, байт; дефолт 512 МБ)
  lib.rs                # AppState { repo, auth, huggingface, cloud_store, security }, async build_app(database_url, revision_limit, storage_path, hf_token, owner_bootstrap, max_cloud_file_size_bytes, security)
  domain/               # scene.rs: SceneMeta, extract_scene_meta; huggingface.rs: HfDatasetSummary, HfTreeEntry, ImportEvent;
                        # user.rs: User, Role (owner/annotator)
  application/          # repository.rs: трейт AnnotationRepository, RepositoryError;
                        # auth.rs: трейт AuthRepository, AuthError, hash_password/verify_password (argon2id), issue_token, sha256_hex;
                        # validation.rs: валидация документов по схемам v1/v2 (jsonschema, выбор по formatVersion);
                        # huggingface.rs: HuggingFaceService (оркестрация импорта, import_one/import_many)
  infrastructure/       # sqlite.rs (SqliteAnnotationRepository: AnnotationRepository + AuthRepository), import.rs (import_storage_dir),
                        # huggingface.rs (трейт HuggingFaceClient + reqwest, download_file_streaming),
                        # cloud_store.rs (CloudStore, write_streaming: .part + rename)
  api/                  # router + CORS, errors (ApiError), auth_extractor.rs (AuthUser, RequireOwner),
                        # security.rs (SecurityConfig: строгий разбор PCA_AUTH_COOKIE_SECURE/PCA_CORS_ORIGINS, cors_layer,
                        # ensure_allowed_origin — Origin-проверка cookie-mutations),
                        # handlers/{auth,annotations,classes,revisions,scenes,huggingface}.rs
  bin/import-storage.rs # одноразовый импорт {STORAGE_PATH}/annotations/*.json
migrations/             # sqlx-миграции (0001_init.sql … 0008_revoke_pre_cookie_sessions.sql), применяются при старте
```

## Аутентификация (ADR-020/ADR-030, issue #58, #149)

- Все маршруты, кроме `POST /api/auth/login`, требуют сессию — extractor
  `AuthUser` (401) читает HttpOnly-cookie `park_session` (Bearer удалён, #149);
  `RequireOwner` для `GET/POST /api/users` (403 annotator).
- Cookie: HttpOnly, SameSite=Strict, Path=/, Secure по умолчанию
  (`PCA_AUTH_COOKIE_SECURE=false` — единственный явный HTTP-mode, с warn).
  Cookie-mutations проверяют Origin по строгому allowlist `PCA_CORS_ORIGINS`
  после проверки сессии (`ensure_allowed_origin`; logout исключён). Все
  `/api/auth/*` отдают `Cache-Control: no-store`.
- Env валидируется один раз в `main` в `SecurityConfig`
  (`api/security.rs`: `cookie_secure`, `allowed_origins`, `cors_layer`);
  handlers env не читают.
- `users` (password_hash argon2id, nullable; `external_subject` — шов OIDC) и `sessions`
  (sha256 токена, TTL 30 дней, FK cascade). Миграция `0008` один раз отзывает
  pre-upgrade сессии при cookie-only обновлении. Bootstrap owner при пустой таблице users.
- `save_annotations` перезаписывает `export.annotator` из сессии (серверное авторство).
- Новые защищённые handlers: первый параметр `_auth: AuthUser` (или `RequireOwner`).

## API (MVP)

- `POST /api/auth/login` `{ username, password }` → `{ user }` + `Set-Cookie: park_session` (HttpOnly, SameSite=Strict, Secure по `PCA_AUTH_COOKIE_SECURE`) — единственный открытый endpoint (401 «Неверное имя пользователя или пароль»)
- `POST /api/auth/logout` — инвалидация сессии и очистка cookie (200 при отсутствии/истёкшей сессии; сбой БД → 5xx; Origin не проверяется; anonymous-запрос с чужим Origin — без очищающего Set-Cookie)
- `GET /api/auth/me` → `{ user }` — текущий пользователь по cookie
- `GET /api/users` / `POST /api/users` `{ username, password, role? }` — управление аккаунтами (только owner; 403 annotator, 409 дубликат, 400 невалидная роль)
- `POST /api/annotations` — сохранить документ (scene_id из `scene.sourcePointCloud.relativePath` или `scene.sourceImage.relativePath`;
  upsert сцены + документа в одной транзакции, инкремент `revision`; документ валидируется по
  схеме v1 или v2 по `formatVersion` — невалидный отклоняется 422 с перечнем нарушений, модуль `application/validation.rs`;
  `export.annotator` перезаписывается из сессии; автосброс не-draft статуса сцены в `draft`,
  ответ += `sceneStatus`)
- `GET /api/annotations/{scene_id}` — загрузить (404, если нет)
- `GET /api/scenes` — реестр сцен (SceneSummary[] + поля `kind` (`point_cloud`/`image`) и `status`, сортировка updated_at DESC)
- `DELETE /api/scenes/{id}` — удалить сцену и её аннотации (204; 404, если нет)
- `POST /api/scenes/{id}/status` `{ to, comment? }` → 201 `{ status, event }` — review workflow (ADR-021):
  annotator только `draft → in_review`; reject требует comment (400); 403 роль; 404 сцена; 422 недопустимый переход
- `GET /api/scenes/{id}/review-events` → `{ events }` — история статусов (DESC; auto=1 — автосброс при правке не-draft сцены, он же в транзакции save_annotations)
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
