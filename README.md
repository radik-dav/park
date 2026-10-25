# Point Cloud Annotation Platform

[![CI](https://github.com/radik-dav/point-cloud-app/actions/workflows/ci.yml/badge.svg)](https://github.com/radik-dav/point-cloud-app/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

Self-hosted инструмент разметки облаков точек 3D-кубоидами: локальный запуск, тёмная тема по умолчанию, автосохранение аннотаций на backend и экспорт разметки в JSON по формализованной схеме.

![Обзор приложения: 3D-вьювер с облаком точек, выделенный cuboid, панель аннотаций](docs/assets/app-overview.png)

## Возможности (MVP)

- **Импорт облаков точек**: `.pcd` (ASCII), `.ply` (ASCII и binary little/big-endian), `.las`/`.laz` (LAS 1.0–1.4, включая сжатый laszip) — drag&drop или файловый пикер, до 512 МБ.
- **3D-просмотр**: Three.js (`OrbitControls`: вращение ЛКМ, панорамирование ПКМ, зум колёсиком), цвет точек — градиент по высоте Z.
- **Cuboid-аннотации**: создание, выбор, удаление; перемещение/вращение/масштаб мышью (`TransformControls`) или численно в сайдбаре; классы объектов текстом.
- **Горячие клавиши** для всех частых действий (таблица ниже).
- **Автосохранение и восстановление**: аннотации автоматически уходят на backend и подхватываются при повторном открытии той же сцены.
- **Экспорт** аннотаций в JSON по схеме [v2](./docs/annotation-schema-v2.md) и в форматы KITTI / nuScenes.
- **Review workflow**: у каждой сцены статус разметки — черновик / на ревью / принята; owner принимает, отклоняет (с обязательным комментарием) и переоткрывает, история переходов сохраняется.
- **Устойчивость**: error boundary, toast-уведомления об ошибках, приложение продолжает работать при недоступном backend.
- Два аккаунта-роли (owner / annotator), сессионная аутентификация; одна сцена за раз.

## Быстрый старт

### Вариант 1 — API из готового релиза (без сборки)

При пуше тега `v*` образ API автоматически публикуется в GHCR (см. [«Релизы»](#релизы)):

```bash
mkdir -p storage
docker run -d --name pca-api \
  -p 8080:8080 \
  -v "$(pwd)/storage:/data/storage" \
  ghcr.io/radik-dav/point-cloud-app:latest
```

Доступны теги версии (`v0.1.0` → `0.1.0`, `0.1`) и `latest`. UI распространяется из исходников —
запустите фронтенд одним из способов ниже; в dev-режиме он шлёт аннотации на `http://localhost:8080`.

### Вариант 2 — Docker Compose (весь стек одной командой)

Требуется только Docker:

```bash
git clone https://github.com/radik-dav/point-cloud-app.git
cd point-cloud-app
docker compose up --build
```

| Сервис | URL |
|---|---|
| Веб-приложение (Vite, hot reload) | http://localhost:5173 |
| API аннотаций (Rust/Axum) | http://localhost:8080 |

Аннотации и реестр сцен хранятся в SQLite (`./storage/pca.db`). Миграция из старого файлового хранилища: `cargo run -p pca-api --bin import-storage -- --storage-path ./storage`. Порты настраиваются через `.env` (см. `.env.example`). Первая сборка занимает несколько минут.

### Вариант 3 — ручной dev-режим

Нужны Node.js LTS, pnpm (Corepack), Rust и [wasm-pack](https://rustwasm.github.io/wasm-pack/installer/):

```bash
corepack pnpm install
corepack pnpm -F wasm build   # обязательно перед первым запуском UI

# terminal 1 — backend
cd packages/api && cargo run

# terminal 2 — frontend
corepack pnpm dev
```

Приложение: **http://localhost:5173**. В dev-режиме фронтенд отправляет запросы аннотаций на `http://localhost:8080` (переопределяется через `VITE_ANNOTATION_API_BASE_URL`).

## Урок: разметка сцены за 5 минут

1. **Запустите приложение** любым способом выше и откройте http://localhost:5173.
2. **Загрузите облако**: нажмите «Выбрать файл» (или перетащите файл в пунктирную зону) и выберите `examples/demo-scene.pcd` из этого репозитория — синтетическая сцена с «зданием», «деревом» и «машиной». Подойдёт и любой ваш `.pcd`/`.ply`/`.las`/`.laz`.
3. **Осмотритесь**: вращайте сцену ЛКМ, панорамируйте ПКМ, приближайте колёсиком. Цвет точек показывает высоту: синий — низ, красный — верх.
4. **Добавьте бокс**: нажмите `N` (или кнопку «Добавить бокс» в сайдбаре). Бокс появится в центре сцены и выделится подсветкой рёбер.
5. **Разместите бокс на объекте**: режим манипулятора — `G` (перемещение), `R` (вращение), `S` (масштаб) или выберите режим в сайдбаре; тяните цветные оси манипулятора. Точные значения позиции/размеров/углов можно ввести численно в блоке «Свойства выделенного», там же задайте класс, например `Машина`.
6. **Проверьте автосохранение**: статус «Сохранено» в сайдбаре означает, что аннотации ушли на backend. Перезагрузите страницу, снова загрузите тот же файл — разметка восстановится.
7. **Экспортируйте результат**: кнопка «Экспорт JSON» скачает документ аннотаций по схеме [v2](./docs/annotation-schema-v2.md) (структура — [`docs/schemas/pca-annotation.v2.schema.json`](./docs/schemas/pca-annotation.v2.schema.json), пример — [`examples/annotation-v2.json`](./examples/annotation-v2.json)). Чтение документов v1 поддерживается с миграцией в памяти.
8. **Удалите ненужное**: выделите бокс в списке и нажмите `Delete` (или кнопку «Удалить» в строке).

### Горячие клавиши

Действуют вне полей ввода и без модификаторов (Ctrl/Cmd/Alt); подсказка со списком — внизу сайдбара.

| Клавиша | Действие |
|---------|----------|
| `N` | Добавить новый cuboid (по центру bbox сцены) |
| `Ctrl+D` (`Cmd+D`) | Дублировать выбранный cuboid (копия рядом) |
| `Delete` / `Backspace` | Удалить выбранный cuboid |
| `G` | Режим перемещения (translate) |
| `R` | Режим вращения (rotate) |
| `S` | Режим масштабирования (scale) |
| `1` | Вид спереди |
| `3` | Вид сбоку |
| `7` | Вид сверху |
| `M` | Режим измерения (два клика по облаку → расстояние) |
| `Escape` | Сброс измерения / снять выделение |
| `Ctrl+Z` (`Cmd+Z`) | Отменить последнее действие |
| `Ctrl+Shift+Z` / `Ctrl+Y` | Повторить отменённое |

### Интерфейс

- **Тёмная тема по умолчанию**; переключатель в шапке меняет тему без перезагрузки, выбор сохраняется в localStorage.
- Лейаут в стиле IDE: шапка, 3D-вьювер на всю рабочую область с плавающей панелью инструментов, сайдбар аннотаций справа, статус-бар снизу.
- Боковая панель аннотаций сворачивается кнопкой **«Скрыть панель»**.
- **Библиотека сцен**: при запуске (если реестр непуст) или по кнопке в шапке показывает размеченные сцены; открытие сцены — выбором того же файла с диска, удаление — с подтверждением.

## Аутентификация

API и UI закрыты: все endpoints, кроме `POST /api/auth/login`, требуют сессионный токен (`Authorization: Bearer`). При первом старте с пустой базой создаётся bootstrap-пользователь **owner**:

- задайте `PCA_OWNER_PASSWORD` (и опционально `PCA_OWNER_USERNAME`, по умолчанию `owner`) **до** первого запуска;
- если пароль не задан, он генерируется и печатается в лог API один раз — сменить его можно только пересоздав пользователя, поэтому для реального развёртывания задавайте явно.

Owner управляет аккаунтами аннотаторов через API (`GET/POST /api/users`); роли: `owner` (всё + управление пользователями) и `annotator` (разметка). Авторство аннотаций проставляется сервером из сессии (`export.annotator`), клиенту не доверяем. Токен живёт 30 дней и хранится в localStorage; кнопка выхода — в шапке приложения.

## Review workflow

У каждой сцены в реестре есть статус разметки: **черновик** → **на ревью** → **принята** (плюс возвраты в черновик при отклонении и переоткрытии). Бейдж статуса виден в библиотеке сцен и в шапке редактора.

- **annotator** размечает и отправляет черновик на ревью (кнопка в шапке редактора);
- **owner** принимает сцену или отклоняет её с обязательным комментарием (сцена возвращается в черновик), может переоткрыть принятую;
- любая правка разметки не-черновика **автоматически** возвращает сцену в черновик — принятое решение всегда относится к актуальной разметке;
- все переходы пишутся в историю (`GET /api/scenes/{id}/review-events`, диалог «История статусов» в шапке): кто, когда, откуда-куда, комментарий, пометка «авто».

API: `POST /api/scenes/{id}/status` (`{to, comment?}`). Недопустимый переход — 422, отклонение без комментария — 400, недостаточно прав — 403.

## Архитектура

Монорепозиторий: **pnpm workspaces** (web, shared, wasm) + **Cargo workspace** (api, wasm).

| Пакет | Стек | Назначение |
|---|---|---|
| `packages/web` | React 19, Vite 8, TS strict, Zustand 5, Tailwind 4, Three.js | UI: импорт, 3D-вьювер, панель аннотаций (FSD) |
| `packages/shared` | TypeScript | Общие константы (лимит размера файла) |
| `packages/wasm` | Rust → WASM (wasm-pack) | Парсинг `.pcd` / `.ply` / `.las` / `.laz` |
| `packages/api` | Rust, Axum 8, sqlx (SQLite) | REST API: auth (`POST /api/auth/login`, `logout`, `GET /api/auth/me`, `GET/POST /api/users`), `POST /api/annotations`, `GET /api/annotations/{scene_id}`, `GET /api/annotations/{scene_id}/revisions[/{n}]`, `GET /api/scenes`, `GET /api/scenes/{id}/cloud`, `DELETE /api/scenes/{id}`, review (`POST /api/scenes/{id}/status`, `GET /api/scenes/{id}/review-events`), `GET /api/huggingface/search`, `GET /api/huggingface/datasets/{owner}/{name}/tree`, `POST /api/huggingface/download`; хранилище SQLite + кеш облаков на FS |

**Парсинг облаков точек выполняется только на стороне браузера в WebAssembly-модуле** (`packages/wasm`, крейты на Rust): PCD/PLY парсятся вручную, LAS/LAZ — через крейт `las` c поддержкой laszip-декомпрессии. Благодаря WASM тяжёлые файлы (до 512 МБ) не блокируют UI и не требуют пересылки на сервер для отображения. После правок парсера пересобирайте модуль: `corepack pnpm -F wasm build`.

## Разработка

| Скрипт | Назначение |
|---|---|
| `corepack pnpm dev` | dev-сервер UI |
| `corepack pnpm build` | сборка WASM + web |
| `corepack pnpm typecheck` / `lint` / `test` / `format` | проверки веб-части |
| `corepack pnpm test:e2e` | e2e-тесты Playwright по критическому пути (нужен собранный `@pca/wasm`; при первом запуске — `corepack pnpm -F web exec playwright install chromium`) |
| `cargo test --workspace` | Rust-тесты (api + wasm) |
| `cargo clippy --workspace --all-targets` / `cargo fmt --all --check` | линт и форматирование Rust |

- **CI** (GitHub Actions): на push в `main` и PR — job'ы `web` (lint+typecheck+test+e2e), `rust` (fmt+clippy+test), `build` (полная сборка).
- **Релизы** (GitHub Actions, `release.yml`): по тегу `v*` — публикация образа API в GHCR (`ghcr.io/radik-dav/point-cloud-app`) и GitHub Release с авто-changelog (см. [«Релизы»](#релизы)).
- **Pre-commit**: husky + lint-staged — `eslint --fix` и `prettier --write` по стадированным файлам.
- Контекст для AI-агентов: [`AGENTS.md`](./AGENTS.md) (корень) и `packages/*/AGENTS.md`.
- Решения по архитектуре фиксируются ADR: [`docs/adr.md`](./docs/adr.md). Scope MVP: [`docs/mvp-scope.md`](./docs/mvp-scope.md).

### Релизы

Чтобы выпустить релиз, достаточно запушить тег:

```bash
git tag v0.1.0
git push origin v0.1.0
```

Workflow `release.yml` соберёт образ API (`docker/api.Dockerfile`) и опубликует его в `ghcr.io/radik-dav/point-cloud-app` с тегами `0.1.0`, `0.1` и `latest`, а также создаст GitHub Release с авто-changelog из коммитов. После первого релиза сделайте пакет публичным (GitHub → Packages → пакет → Package settings → Change visibility), чтобы образ качался без авторизации.

### Переменные окружения

| Переменная | Где | По умолчанию | Назначение |
|---|---|---|---|
| `DATABASE_URL` | api | `sqlite:./storage/pca.db` | Строка подключения SQLite (файл БД с аннотациями и сценами) |
| `PORT` | api | `8080` | Порт backend |
| `PCA_OWNER_USERNAME` | api | `owner` | Имя bootstrap-пользователя owner (при первом старте с пустой БД) |
| `PCA_OWNER_PASSWORD` | api | сгенерированный (печатается в лог один раз) | Пароль bootstrap owner — задавайте явно для реального развёртывания |
| `PCA_CORS_ORIGINS` | api | `http://localhost:5173, http://127.0.0.1:5173` | CORS-allowlist origin'ов UI (через запятую) |
| `VITE_ANNOTATION_API_BASE_URL` | web | `http://localhost:8080` в dev | Base URL API аннотаций |

## Лицензия

[MIT](./LICENSE)
