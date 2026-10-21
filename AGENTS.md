# AGENTS.md — Point Cloud Annotation Platform

Контекст для AI-агентов (Codex, Cursor, Claude Code, Zed, Gemini CLI и др.).
Канонические файлы: этот файл (корень) и `packages/*/AGENTS.md`. Не дублировать содержимое
в других файлах-инструкциях — они ссылаются сюда.

Self-hosted инструмент разметки облаков точек 3D-кубоидами. MVP: две роли (owner/annotator), одна сцена за раз.
Обмен аннотациями — JSON по схеме v1: `docs/annotation-schema-v1.md` + `docs/schemas/pca-annotation.v1.schema.json`.

## Quick Start

```bash
corepack pnpm install
corepack pnpm -F wasm build    # обязателен перед первым запуском UI и после правок парсера
corepack pnpm dev              # UI: http://localhost:5173

# backend (отдельный терминал)
cd packages/api && cargo run   # API: http://localhost:8080
```

## Архитектура (текущее состояние)

- **packages/web** (`@pca/web`) — React 19 + Vite 8 + TS (strict) + Zustand 5 + Three.js. FSD: `entities/`, `features/`, `widgets/`, `shared/`; корневой App — `src/main.tsx`. Подробности: `packages/web/AGENTS.md`.
- **packages/shared** (`@pca/shared`) — TS-константы (`MAX_POINT_CLOUD_FILE_SIZE_BYTES` = 512 МБ).
- **packages/wasm** (`pca-wasm`) — Rust → WASM (wasm-pack). Парсинг `.pcd` (ASCII), `.ply` (ASCII/binary LE+BE), `.las`/`.laz` (LAS 1.0–1.4, laszip). Экспорт: `parse_point_cloud(fileName, bytes): { format, positions: Float32Array }` — бинарный контракт (ADR-022), плоский интерлив x,y,z без serde-объектов. Подробности: `packages/wasm/AGENTS.md`.
- **packages/api** (`pca-api`) — axum 0.8 + sqlx (SQLite). `POST /api/annotations`, `GET /api/annotations/{scene_id}`, `GET /api/scenes`, `DELETE /api/scenes/{id}`; хранилище SQLite (`DATABASE_URL`), миграции в `packages/api/migrations/`, импорт старых JSON — `cargo run -p pca-api --bin import-storage`. Rust workspace, к pnpm не подключён — запуск через `cargo run`. Подробности: `packages/api/AGENTS.md`.

## Команды

| Команда | Назначение |
|---|---|
| `corepack pnpm dev` | dev-сервер UI |
| `corepack pnpm build` | сборка WASM + web |
| `corepack pnpm typecheck` / `lint` / `test` / `format` | проверки веб-части |
| `corepack pnpm test:e2e` | e2e Playwright (критический путь); нужен собранный `@pca/wasm`, при первом запуске — `corepack pnpm -F web exec playwright install chromium` |
| `corepack pnpm agent:check` | **обязательная самопроверка перед PR**: format:check + lint + typecheck + test + cargo fmt/clippy/test одной командой (нужен собранный `@pca/wasm`) |
| `cargo test --workspace` | Rust-тесты (api + wasm) |
| `cargo clippy --workspace --all-targets` | линт Rust |
| `cargo fmt --all --check` | форматирование Rust |

## CI и pre-commit

- **CI** (`.github/workflows/ci.yml`): на push в `main` и PR — job'ы `web` (lint+typecheck+test+e2e Playwright, требует предварительной сборки WASM: vitest и dev-сервер резолвят `@pca/wasm`), `rust` (fmt+clippy `-D warnings`+test), `build` (полная wasm+web сборка).
- **Релизы** (`.github/workflows/release.yml`): по тегу `v*` — образ API (`docker/api.Dockerfile`) в GHCR `ghcr.io/radik-dav/point-cloud-app` (теги `X.Y.Z`, `X.Y`, `latest`) + GitHub Release с авто-changelog (`generate_release_notes`).
- **Pre-commit**: husky (корень) + lint-staged (`packages/web`) — `eslint --fix` + `prettier --write` по стадированным файлам. lint-staged на v15: системный git 2.18, v17 требует ≥2.32.

## Workflow репозитория

- Одна issue = одна ветка `<номер>-<slug>` → PR в `main` → merge (квитирование «Closes #N» в PR).
- Коммит-месседжи: `#<issue> <что сделано>` (en); docs-правки без issue — `docs: <что>`.
- Правки, затрагивающие описанное в `README.md` (команды, стек, структура), обновлять в том же PR.

## Критичные правила

1. Парсинг облаков точек — только через WASM (`packages/wasm`), никогда в чистом JS.
2. FSD-импорты однонаправленные: `widgets → features → entities → shared`; слои не импортируют «соседей» вверх.
3. Новые фичи согласовываются с ADR в `docs/adr.md`.
4. Тексты UI и пользовательские сообщения об ошибках — на русском.
5. Экспорт/импорт аннотаций — строго по схеме v1.
6. Rust: clippy без warnings, `cargo fmt` обязателен (проверяется CI).
7. No `any` в TypeScript.

### Как правила форсируются (не полагаться на прозу)

- **Перед PR** агент обязан прогнать `corepack pnpm agent:check` до зелёного — это машинный definition of done.
- `unwrap()`/`expect()` в прод-коде Rust запрещены workspace-lints (`[workspace.lints.clippy]` в корневом `Cargo.toml`); в тестах — явный `#![allow(clippy::unwrap_used, clippy::expect_used)]` в тестовом модуле.
- `fetch()` вне `features/*/api` и импорт пакетов вне стека (TanStack Query, React Router, Potree) запрещены правилами `no-restricted-globals`/`no-restricted-imports` в `packages/web/eslint.config.mjs`.
- No `any` / no non-null assertion `!` форсируются `typescript-eslint` `strictTypeChecked`.
- PR оформляется по шаблону `.github/PULL_REQUEST_TEMPLATE.md`; чек-лист в нём обязателен.

## Env

- Backend: `DATABASE_URL` (по умолчанию `sqlite:./storage/pca.db`), `PORT` (8080), `ANNOTATION_REVISION_LIMIT` (по умолчанию 50; 0 = безлимит), `STORAGE_PATH` (по умолчанию `./storage`; `clouds/` — кеш облаков), `HF_TOKEN` (опционально), `PCA_OWNER_USERNAME`/`PCA_OWNER_PASSWORD` (bootstrap owner при первом старте; пароль не задан → генерируется и печатается в лог один раз), `PCA_CORS_ORIGINS` (CORS-allowlist через запятую; дефолт `http://localhost:5173, http://127.0.0.1:5173`).
- Frontend: `VITE_ANNOTATION_API_BASE_URL` (в dev по умолчанию `http://localhost:8080`, в проде — относительный `/api`).

## Аутентификация (ADR-020)

Все endpoints, кроме `POST /api/auth/login`, требуют `Authorization: Bearer <token>` (сессии в SQLite, TTL 30 дней). Роли: `owner` (всё + `GET/POST /api/users`) и `annotator`. Авторство аннотаций проставляет сервер (`export.annotator` из сессии). Web: вызовы API только через `apiFetch` (`shared/api/api-client.ts`), экран логина — `features/auth`. Шов под OIDC заложен (`users.external_subject`, nullable `password_hash`).

## Review workflow (ADR-021)

У сцены статус разметки: `draft` → `in_review` → `approved` (отклонение/переоткрытие → `draft`). Annotator отправляет на ревью; owner принимает, отклоняет (комментарий обязателен) и переоткрывает. Любое сохранение не-draft сцены в той же транзакции сбрасывает статус в `draft` (авто-событие в истории). Endpoints: `POST /api/scenes/{id}/status`, `GET /api/scenes/{id}/review-events`; web — `features/review-workflow`.

## Roadmap (НЕ реализовано — не описывать как текущее)

План развития ведётся вехами M5–M10 в GitHub Issues (M1–M4 закрыты):

| Веха | Тема |
|---|---|
| [M5](https://github.com/radik-dav/point-cloud-app/milestone/5) | Надёжность и качество базы (undo/redo, e2e, релизы) |
| [M6](https://github.com/radik-dav/point-cloud-app/milestone/6) | Сцены и хранение: SQLite (#42), реестр сцен (#43), валидация документов (#44), ревизии (#45) — сделано |
| [M7](https://github.com/radik-dav/point-cloud-app/milestone/7) | Производительность больших облаков (Worker, LOD) |
| [M8](https://github.com/radik-dav/point-cloud-app/milestone/8) | Импорт с HuggingFace — сделано: backend #50, SSE #51, UI #52 |
| [M9](https://github.com/radik-dav/point-cloud-app/milestone/9) | Классы с цветами (#53), экспорт KITTI (#56) и nuScenes (#57) — сделано |
| [M10](https://github.com/radik-dav/point-cloud-app/milestone/10) | Multi-user (#58), review workflow (#59) — сделано |

Не реализовано сейчас: прочие типы аннотаций (кроме cuboid), Potree/LOD (M7), CQRS.
