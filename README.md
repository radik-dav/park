# Point Cloud Annotation Platform

Платформа разметки с поддержкой облаков точек (PCD, PLY, LAS/LAZ) и self-hosted сценарием. Монорепозиторий на **pnpm** (workspaces).

## Требования

- [Node.js](https://nodejs.org/) (рекомендуется LTS, актуальная LTS-ветка)
- [pnpm](https://pnpm.io/) — версия зафиксирована в `package.json` (`packageManager`); удобно вызывать через **Corepack**: `corepack enable` и далее `corepack pnpm …`

## Быстрый старт (фронт)

Из корня репозитория:

```bash
corepack pnpm install
corepack pnpm -F wasm build
corepack pnpm dev
```

Приложение: **http://localhost:5173** (Vite).  
Шаг сборки WASM обязателен перед первым запуском UI и после изменений в `packages/wasm`.

## Autosave / Restore в dev

HTTP autosave/restore аннотаций работает только при запущенном backend `packages/api`.

- По умолчанию frontend в dev-режиме отправляет запросы аннотаций в `http://localhost:8080/api/...`.
- Backend в dev по CORS принимает frontend только с origin `http://localhost:5173` и `http://127.0.0.1:5173`.
- При необходимости base URL можно переопределить через `VITE_ANNOTATION_API_BASE_URL`, например:

```bash
VITE_ANNOTATION_API_BASE_URL=http://localhost:8080 corepack pnpm -F web dev
```

- Вне dev-режима client использует относительный путь `/api/...`, чтобы не ломать сценарии с reverse proxy.

Минимальная локальная проверка полного flow:

```bash
corepack pnpm install
corepack pnpm -F wasm build

# terminal 1
cd packages/api
cargo run

# terminal 2
corepack pnpm -F web dev
```

После этого откройте `http://localhost:5173`, импортируйте сцену, добавьте/измените cuboid и проверьте, что аннотации сохраняются и восстанавливаются через backend на `http://localhost:8080`.

## Docker Compose (локальный dev)

Весь стек одной командой (требуется Docker):

```bash
docker compose up --build
```

Поднимаются три сервиса:

| Сервис | Назначение | URL |
|--------|------------|-----|
| `web` | Vite dev server с hot reload | http://localhost:5173 |
| `api` | Rust/Axum backend (прод-сборка в контейнере) | http://localhost:8080 |
| `wasm-builder` | one-shot сборка `@pca/wasm` перед стартом `web` | — |

- Аннотации хранятся в `./storage/annotations` (bind-mount в контейнер `api`).
- Порты настраиваются через `.env` (см. `.env.example`): `WEB_PORT`, `API_PORT`, опционально `VITE_ANNOTATION_API_BASE_URL`.
- Hot reload работает для кода фронтенда автоматически (bind-mount + HMR). Изменения парсера WASM требуют перезапуска `wasm-builder`: `docker compose up wasm-builder`; правки backend — `docker compose up --build api`.
- Первая сборка занимает несколько минут (тулчейн Rust + wasm-pack в dev-образе); кеши Docker и named volumes (`cargo-registry`, `wasm-target`, `node-modules`) ускоряют последующие запуски.
- При совместном использовании host- и container-режимов учитывайте, что `pnpm install` внутри контейнера создаёт linux-бинарники; при возврате к host-режиму выполните `corepack pnpm install` заново.

Импорт в браузере: **PCD только ASCII**. **PLY** — ASCII и **binary** (little/big-endian), у вершин должны быть поля координат `x`, `y`, `z` (перед или после дополнительных scalar-свойств). **LAS/LAZ** (LAS 1.0–1.4 и сжатый laszip) — читаются WASM-парсером целиком, координаты применяются с учётом scale/offset из заголовка. Крупные облака чаще в binary PLY; без пересборки WASM после правок парсера вы можете увидеть устаревший лимит размера или ошибку парсинга.

## MVP scope

Первый релиз сфокусирован на single-user сценарии разметки одной point cloud сцены 3D-кубоидами. Подробный scope, MVP-фичи и non-goals описаны в [docs/mvp-scope.md](./docs/mvp-scope.md).

Формат JSON-аннотаций (exchange) для MVP, схема и пример: [docs/annotation-schema-v1.md](./docs/annotation-schema-v1.md) · [`docs/schemas/pca-annotation.v1.schema.json`](./docs/schemas/pca-annotation.v1.schema.json) · [`examples/annotation-v1.json`](./examples/annotation-v1.json).

## Скрипты в корне

| Скрипт            | Назначение |
|-------------------|------------|
| `pnpm dev`        | dev-сервер UI (`@pca/web`) |
| `pnpm build`      | сборка **WASM** (`@pca/wasm`) и веб-части (`@pca/web`) |
| `pnpm typecheck`  | `tsc --noEmit` для `packages/web` |
| `pnpm lint`       | линт во всех пакетах, где определён скрипт `lint` |
| `pnpm format`     | Prettier, пакет `web` |
| `pnpm format:check` | проверка форматирования без записи |
| `pnpm test`       | тесты по workspace (`pnpm -r test`) |

## Pre-commit hook

При `pnpm install` автоматически активируется **husky** (скрипт `prepare`).
Перед каждым коммитом `lint-staged` прогоняет по стадированным файлам `packages/web`:

- `eslint --fix` для `*.ts` / `*.tsx`;
- `prettier --write` для `*.ts` / `*.tsx` / `*.css` / `*.mjs`.

Продакшн-сборка веб-части разделяет чанки: `react` и `three` выносятся в отдельные
кэшируемые файлы (`build.rolldownOptions.output.codeSplitting` в `packages/web/vite.config.ts`).

## Пакеты

| Папка            | Содержимое |
|------------------|------------|
| `packages/web`   | React 19, Vite 8, TypeScript, FSD, ESLint/Prettier |
| `packages/shared`| общие TypeScript-типы и утилиты |
| `packages/api`   | **Rust** (Axum) — HTTP API для сохранения и загрузки JSON-аннотаций сцен |
| `packages/wasm`  | **Rust** → **WASM** (парсинг point cloud-файлов `.pcd` / `.ply`) |

`pnpm` workspace включает **web**, **shared** и **wasm**; `api` подключается через **Cargo**.

## Бэкенд (Rust, `packages/api`)

```bash
cd packages/api
cargo run
```

По умолчанию сервер слушает `http://localhost:8080` и использует `STORAGE_PATH=./storage`.
Для dev CORS разрешены только `http://localhost:5173` и `http://127.0.0.1:5173`.

Для сквозной проверки autosave/restore UI ожидает backend именно по `http://localhost:8080`, если не задан `VITE_ANNOTATION_API_BASE_URL`.

MVP API аннотаций:

- `POST /api/annotations` — сохранить JSON-документ аннотаций сцены;
- `GET /api/annotations/:scene_id` — загрузить ранее сохранённый JSON-документ;
- файлы сохраняются в `STORAGE_PATH/annotations`.

## Rust / WASM

Сборка WASM-пакета из корня репозитория:

```bash
corepack pnpm -F wasm build
```

Альтернатива для unit-тестов Rust-парсера:

```bash
cd packages/wasm
cargo test -p pca-wasm
```

## Импорт point cloud в UI (MVP)

- Веб-приложение поддерживает выбор файла через drag&drop и через стандартный file picker.
- Поддерживаются: `.pcd` (ASCII), `.ply` (ASCII и binary), `.las`/`.laz` (LAS 1.0–1.4, laszip).
- Во время обработки показываются состояния: загрузка, успех, ошибка.
- Парсинг выполняется только в `packages/wasm` (Rust/WASM), после успешного парсинга сцена передаётся в viewer и визуализируется через Three.js.

### Интерфейс (тема и лейаут)

- **Тёмная тема включена по умолчанию**; переключатель в шапке меняет тему без перезагрузки, выбор сохраняется в localStorage.
- Лейаут адаптивный (Flexbox): на широких экранах вьювер и сайдбар рядом, контейнер до 1920px без горизонтального скролла.
- Боковая панель аннотаций сворачивается кнопкой **«Скрыть панель»** — вьювер занимает всю ширину.

### Горячие клавиши

Действуют вне полей ввода и без модификаторов (Ctrl/Cmd/Alt); подсказка со списком — внизу сайдбара.

| Клавиша | Действие |
|---------|----------|
| `N` | Добавить новый cuboid (по центру bbox сцены) |
| `Delete` / `Backspace` | Удалить выбранный cuboid |
| `G` | Режим перемещения (translate) |
| `R` | Режим вращения (rotate) |
| `S` | Режим масштабирования (scale) |
| `Escape` | Снять выделение |

### 3D viewer (Three.js)

- Сцена с камерой, рендерером (`WebGLRenderer`), освещением (ambient + hemisphere + directional) и **`OrbitControls`** (вращение ЛКМ, панорамирование ПКМ, масштаб колёсиком).
- Облако — `Points` с `BufferGeometry`: атрибуты **`position`** и **`color`** (градиент по высоте Z: низ — синий, верх — красный).
- Размер canvas подстраивается под контейнер через **`ResizeObserver`**.
- Целевая производительность **≥30 FPS для ~1M точек** на типичном GPU зависит от железа; проверяйте вручную в DevTools (**Performance**/FPS) после импорта большого файла.

### Cuboid (3D bounding box)

- Добавление бокса — кнопка **«Добавить бокс»** в боковой панели (после загрузки облака).- Редактирование — **TransformControls**: перемещение, вращение, масштаб (режим выбирается в сайдбаре).
- Выделение — короткий ЛКМ по боксу или выбор в списке в сайдбаре; выделенный бокс подсвечен цветом рёбер.
- Свойства (позиция, масштаб, углы в градусах, класс) редактируются в сайдбаре.
- При загрузке нового облака или ошибке импорта список боксов сбрасывается.

## Архитектура и соглашения

- Ограничения: парсинг облаков точек только через **WASM**; `HF_TOKEN` не попадает на фронт; новые фичи согласовывать с ADR в `docs/`, если принято в команде.

## Переменные окружения (бэкенд, ориентир)

Примеры: `DATABASE_URL`, `STORAGE_PATH`, `HF_TOKEN`, `PORT`, `RUST_LOG`.
