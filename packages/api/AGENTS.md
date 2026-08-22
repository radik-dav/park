# pca-api — Backend (Rust)

Stack: Rust 2024, axum 0.8, tokio, serde, thiserror 2, tower-http (cors), tracing.
Полный контекст проекта — `../../AGENTS.md`.

## Run

```bash
cd packages/api && cargo run   # http://localhost:8080
cargo test -p pca-api          # integration-тесты (tests/annotations_api.rs)
cargo clippy --workspace --all-targets -- -D warnings
cargo fmt --all --check
```

## Структура (фактическая; CQRS/hexagonal-слоёв нет)

```
src/
  main.rs               # env: STORAGE_PATH (./storage), PORT (8080)
  lib.rs                # AppState { storage_root }, build_app()
  api/mod.rs            # router + CORS (localhost:5173 / 127.0.0.1:5173)
  api/errors.rs         # ApiError -> HTTP (сообщения на русском)
  api/handlers/annotations.rs
  storage/annotation_store.rs   # JSON-файлы в {STORAGE_PATH}/annotations/
```

## API (MVP)

- `POST /api/annotations` — сохранить документ (scene_id из `scene.sourcePointCloud.relativePath`)
- `GET /api/annotations/{scene_id}` — загрузить (404, если нет)

## Добавить endpoint

1. handler в `src/api/handlers/` (или расширить annotations.rs)
2. маршрут + CORS-методы в `src/api/mod.rs`
3. логика хранилища в `src/storage/`
4. integration-тест в `tests/`

## Style

- thiserror; сообщения пользовательских ошибок — на русском
- Не `unwrap()`/`expect()` в прод-коде; ошибки — через `?` c маппингом в ApiError
- `DATABASE_URL`/`HF_TOKEN` не используются (БД и HuggingFace-клиента нет; cargo watch не установлен)
