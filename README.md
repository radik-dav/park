# Point Cloud Annotation Platform

Платформа разметки с поддержкой облаков точек (PCD, PLY, LAS/LAZ) и self-hosted сценарием. Монорепозиторий на **pnpm** (workspaces).

## Требования

- [Node.js](https://nodejs.org/) (рекомендуется LTS, актуальная LTS-ветка)
- [pnpm](https://pnpm.io/) — версия зафиксирована в `package.json` (`packageManager`); удобно вызывать через **Corepack**: `corepack enable` и далее `corepack pnpm …`

## Быстрый старт (фронт)

Из корня репозитория:

```bash
corepack pnpm install
corepack pnpm dev
```

Приложение: **http://localhost:5173** (Vite).

## MVP scope

Первый релиз сфокусирован на single-user сценарии разметки одной point cloud сцены 3D-кубоидами. Подробный scope, MVP-фичи и non-goals описаны в [docs/mvp-scope.md](./docs/mvp-scope.md).

Формат JSON-аннотаций (exchange) для MVP, схема и пример: [docs/annotation-schema-v1.md](./docs/annotation-schema-v1.md) · [`docs/schemas/pca-annotation.v1.schema.json`](./docs/schemas/pca-annotation.v1.schema.json) · [`examples/annotation-v1.json`](./examples/annotation-v1.json).

## Скрипты в корне

| Скрипт            | Назначение |
|-------------------|------------|
| `pnpm dev`        | dev-сервер UI (`@pca/web`) |
| `pnpm build`      | сборка веб-части; в `package.json` также задуман шаг **WASM** — см. раздел [Rust / WASM](#rust--wasm) |
| `pnpm typecheck`  | `tsc --noEmit` для `packages/web` |
| `pnpm lint`       | линт во всех пакетах, где определён скрипт `lint` |
| `pnpm format`     | Prettier, пакет `web` |
| `pnpm format:check` | проверка форматирования без записи |
| `pnpm test`       | тесты по workspace (`pnpm -r test`) |

## Пакеты

| Папка            | Содержимое |
|------------------|------------|
| `packages/web`   | React 19, Vite 8, TypeScript, FSD, ESLint/Prettier |
| `packages/shared`| общие TypeScript-типы и утилиты |
| `packages/api`   | **Rust** (Axum) — бэкенд, пока мини-заглушка |
| `packages/wasm`  | **Rust** → **WASM** (парсинг облаков точек) |

`pnpm` workspace сейчас включает **web** и **shared**; `api` и `wasm` подключаются через **Cargo** (см. ниже).

## Бэкенд (Rust, `packages/api`)

```bash
cd packages/api
cargo run
```

Поведение и порты — по мере готовности HTTP-слоя; целевой порт: **8080**.

## Rust / WASM

Сборка из каталога крейта:

```bash
cd packages/wasm
cargo build
```

Скрипт `pnpm build` в корне ориентирован на шаги `pnpm -F wasm build` и `pnpm -F web build`; пакет **wasm** в npm-workspace появится, когда к нему будет добавлен `package.json` / интеграция с pnpm. До этого собирайте **wasm** и **web** отдельно командами выше.

## Архитектура и соглашения

- Ограничения: парсинг облаков точек только через **WASM**; `HF_TOKEN` не попадает на фронт; новые фичи согласовывать с ADR в `docs/`, если принято в команде.

## Переменные окружения (бэкенд, ориентир)

Примеры: `DATABASE_URL`, `STORAGE_PATH`, `HF_TOKEN`, `PORT`, `RUST_LOG`.
