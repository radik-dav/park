# Point Cloud Annotation Platform — Claude Code Guide

Self-hosted инструмент разметки облаков точек 3D-кубоидами. MVP: single-user, одна сцена за раз.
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

- **packages/web** (`@pca/web`) — React 19 + Vite 8 + TS (strict) + Zustand 5 + Three.js. FSD: `entities/`, `features/`, `widgets/`, `shared/`; корневой App — `src/main.tsx`.
- **packages/shared** (`@pca/shared`) — TS-константы (`MAX_POINT_CLOUD_FILE_SIZE_BYTES`).
- **packages/wasm** (`pca-wasm`) — Rust → WASM (wasm-pack). Парсинг `.pcd` (ASCII) и `.ply` (ASCII/binary LE+BE). Экспорт: `parse_point_cloud(fileName, bytes): PointCloudScene`.
- **packages/api** (`pca-api`) — axum 0.8. `POST /api/annotations`, `GET /api/annotations/{scene_id}`; файловое хранилище `{STORAGE_PATH}/annotations/*.json`. Rust workspace, к pnpm не подключён — запуск через `cargo run`.

## Команды

| Команда | Назначение |
|---|---|
| `corepack pnpm dev` | dev-сервер UI |
| `corepack pnpm build` | сборка WASM + web |
| `corepack pnpm typecheck` / `lint` / `test` / `format` | проверки веб-части |
| `cargo test --workspace` | Rust-тесты (api + wasm) |
| `cargo clippy --workspace --all-targets` | линт Rust |
| `cargo fmt --all --check` | форматирование Rust |

## CI и pre-commit

- **CI** (`.github/workflows/ci.yml`): на push в `main` и PR — job'ы `web` (lint+typecheck+test, требует предварительной сборки WASM: vitest резолвит `@pca/wasm`), `rust` (fmt+clippy `-D warnings`+test), `build` (полная wasm+web сборка).
- **Pre-commit**: husky (корень) + lint-staged (`packages/web`) — `eslint --fix` + `prettier --write` по стадированным файлам. lint-staged на v15: системный git 2.18, v17 требует ≥2.32.

## Workflow репозитория

- Одна issue = одна ветка `<номер>-<slug>` → PR в `main` → merge (квитирование «Closes #N» в PR).
- Коммит-месседжи: `#<issue> <что сделано>` (en).
- Правки, затрагивающие описанное в `README.md` (команды, стек, структура), обновлять в том же PR.

## Критичные правила

1. Парсинг облаков точек — только через WASM (`packages/wasm`), никогда в чистом JS.
2. FSD-импорты однонаправленные: `widgets → features → entities → shared`; слои не импорруют «соседей» вверх.
3. Новые фичи согласовываются с ADR в `docs/adr.md`.
4. Тексты UI и пользовательские сообщения об ошибках — на русском.
5. Экспорт/импорт аннотаций — строго по схеме v1.
6. Rust: clippy без warnings, `cargo fmt` обязателен (проверяется CI).

## Env

- Backend: `STORAGE_PATH` (по умолчанию `./storage`), `PORT` (8080).
- Frontend: `VITE_ANNOTATION_API_BASE_URL` (в dev по умолчанию `http://localhost:8080`, в проде — относительный `/api`).

## Roadmap (НЕ реализовано — не описывать как текущее)

- CQRS / hexagonal домен, sqlx/БД (сейчас — файлы JSON).
- Импорт датасетов с HuggingFace (SSE) — спека в `.cursor/rules/030-huggingface.mdc`.
- LAS/LAZ-форматы, прочие типы аннотаций, multi-user, review workflow, Potree/LOD.
