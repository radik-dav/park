# План: справочник классов с цветами (issue #53)

**Спека:** `docs/superpowers/specs/2026-10-17-class-definitions-design.md` (Approved)
**Ветка:** `53-class-definitions` от `main`
**Коммиты:** `#53 <что сделано>` (en), PR с `Closes #53`. Мерж — только по команде.

## Task 1 — Backend: таблица + CRUD классов

**Файлы:**
- создать `packages/api/migrations/0005_class_definitions.sql`
- `packages/api/src/application/repository.rs` — трейт += методы классов
- `packages/api/src/infrastructure/sqlite/annotation-repository.rs` (или соседний) — реализация
- `packages/api/src/api/handlers/` — `classes.rs` (list/create/update/delete)
- `packages/api/src/api/mod.rs` — роуты

**Миграция** (по спеке, идемпотентный seed INSERT OR IGNORE):
car `#3b82f6`, pedestrian `#ef4444`, cyclist `#f59e0b`, truck `#8b5cf6`, van `#10b981`, misc `#6b7280`.

**Трейт `AnnotationRepository` +=:**
```rust
async fn list_classes(&self) -> Result<Vec<ClassDefinition>, RepositoryError>;
async fn create_class(&self, class: &ClassDefinition) -> Result<(), RepositoryError>; // 409 на дубликате
async fn update_class(&self, id: &str, label: &str, color: &str) -> Result<bool, RepositoryError>;
async fn delete_class(&self, id: &str) -> Result<bool, RepositoryError>;
```

**Эндпоинты** (по таблице из спеки): GET `/api/classes`, POST `/api/classes` (201),
PUT `/api/classes/{id}`, DELETE `/api/classes/{id}` (204).
Валидация: slug `^[a-z0-9][a-z0-9-]*$`, color `^#[0-9a-fA-F]{6}$` → 422;
дубликат label/id → 409 (Conflict — добавить вариант в ApiError, если нет);
id не задан при POST → сгенерировать slug из label (ascii), иначе `class-{uuid8}`.

**Тесты:** CRUD roundtrip; дубликат label → 409; невалидные slug/color → 422;
seed существует после миграции; повторный прогон миграций не дублирует;
DELETE не трогает документы аннотаций.

**Проверка:** `cargo fmt --all` → `cargo fmt --all --check` →
`cargo clippy --workspace --all-targets -- -D warnings` → `cargo test --workspace`.
Коммит: `#53 backend: class definitions table and CRUD endpoints`.

## Task 2 — Frontend entities: типы и переименование className → classId

**Файлы:**
- создать `packages/web/src/entities/annotation-class/model/types.ts` —
  `ClassDefinition { id: string; label: string; color: string }`, `index.ts`
- `packages/web/src/entities/cuboid-annotation/model/types.ts` — `className` → `classId`
- `packages/web/src/entities/cuboid-annotation/lib/create-default-cuboid.ts` —
  дефолт `classId: 'car'` (есть в seed)
- пройтись по всем использованиям `className` (смысловым, не CSS):
  `widgets/cuboid-annotation/model/use-cuboid-annotation-store.ts` (+test),
  `updateCuboidClass` → принимает classId, тесты `create-default-cuboid.test.ts` и др.

**Проверка:** `corepack pnpm typecheck` зелёный — это и есть карта всех мест.
Коммит: `#53 web: rename annotation className to classId`.

## Task 3 — Frontend feature: annotation-classes (api + store + lib)

**Файлы (создать):**
```
features/annotation-classes/
  api/classes-api.ts          # listClasses/createClass/updateClass/deleteClass через buildApiUrl
  model/annotation-classes-store.ts  # zustand: classes, status('idle'|'loading'|'ready'|'error'),
                              # refresh/create/update/delete; getClassById selector
  lib/palette.ts              # PALETTE: readonly string[]; colorForClassId(id): детерминированно hash→index
  lib/slugify.ts              # label → slug (ascii lower, пробелы→'-'), иначе class-{uuid8}
  index.ts
```

**Поведение стора:** `refresh()` вызывается при старте приложения (в `main.tsx` или
app-shell) и после импорта документов; оптимистичные create/update/delete с откатом
по ошибке + тост (паттерн существующих сторов).

**Тесты:** slugify (ascii/кириллица/спецсимволы/длина), palette (детерминизм,
различимость первых N), стор (refresh заполняет, create оптимистика + откат).

**Проверка:** `corepack pnpm typecheck && corepack pnpm -F web test`.
Коммит: `#53 web: annotation classes feature (api, store, palette, slugify)`.

## Task 4 — Маппинг документа v1 (export + restore)

**Файлы:**
- `features/export-annotation/model/map-to-annotation-v1.ts` (+test):
  `AnnotationV1` += `classDefinitions: readonly ClassDefinitionValue[]`;
  `object.class = { id: cuboid.classId }` если класс есть в справочнике,
  иначе fallback `{ label: cuboid.classId }` (защита); в `classDefinitions` —
  только использованные классы (id, label, color). Вход `MapToAnnotationV1Input`
  += `classes: readonly ClassDefinition[]`.
- `features/export-annotation/model/map-cuboids-to-scene-export.ts` — то же для
  сценария экспорта сцены (если там дублируется маппинг — проверить).
- `features/autosave-annotations/model/map-annotation-v1-to-cuboids.ts` (+test):
  `class.id` → `classId` как есть; `class.label` → вернуть маркер
  (например `classLabel`), авто-регистрация делает вызывающий (restore),
  т.к. маппер чистый.
- `features/autosave-annotations/model/restore-scene-annotations.ts` (+test):
  при загрузке — собрать неизвестные label/id, авто-регистрировать через стор
  (label → slugify + palette color; документные classDefinitions без глобальной
  записи — регистрировать с их цветом), затем подставить classId.

**Тесты:** export пишет `{id}` + встроенные classDefinitions; fallback `{label}`;
restore id → classId; restore label → создан класс, cuboid ссылается на него.

**Проверка:** `corepack pnpm -F web test`.
Коммит: `#53 web: annotation v1 mapping with class ids and definitions`.

## Task 5 — UI: ClassSelect, менеджер классов, цвета

**Файлы (создать/изменить):**
- создать `features/annotation-classes/ui/class-select.tsx` — dropdown: цветной
  маркер + label, пункт «+ Новый класс» (inline-форма: label, цвет из palette,
  create → select). A11y: `aria-label`, клавиатура.
- создать `features/annotation-classes/ui/classes-manager-dialog.tsx` — по образцу
  существующих диалогов (ConfirmDialog): таблица классов (маркер, label, color-input,
  удалить с подтверждением + предупреждение «существующие аннотации сохранят снимок
  класса»), добавление нового. Тексты на русском.
- `widgets/cuboid-annotation/ui/cuboid-annotation-sidebar.tsx` — текстовый input
  класса → `ClassSelect`; рядом кнопка «Классы…» → менеджер.
- `widgets/cuboid-annotation/ui/cuboid-annotation-list-panel.tsx` — цветной маркер
  + label класса у каждого пункта.
- `widgets/point-cloud-viewer/ui/point-cloud-viewer.tsx` — цвет рёбер кубоида =
  цвет класса (при создании `LineBasicMaterial` и при смене classId — обновлять);
  выделенный — текущий `EDGE_COLOR_SELECTED` поверх (поведение выделения не менять).
  Неизвестный classId → `EDGE_COLOR_REST` (fallback).

**Тесты (component):** ClassSelect выбор и «+ Новый класс»; сайдбар показывает
цвет класса; менеджер: добавить/удалить; list-panel маркеры.

**Проверка:** `corepack pnpm agent:check` (lint+typecheck+test+format).
Коммит: `#53 web: class select, classes manager dialog, class colors`.

## Task 6 — Документация

- `docs/adr.md` — ADR-015: справочник классов в backend, стабильные slug-id,
  classId в аннотации, авто-регистрация label.
- `docs/annotation-schema-v1.md` — пример с `classDefinitions` и `class: {id}`
  (если ещё нет).
- `packages/web/AGENTS.md` / `packages/api/AGENTS.md` — новая фича/эндпоинты, если
  там перечисляются features/endpoints.
- Корневой `AGENTS.md` — только если меняется описанное в нём (M9 отмечать не надо —
  roadmap в issues).

**Проверка:** prettier по .md (`corepack pnpm format` / lint-staged).
Коммит: `#53 docs: ADR-015 class definitions`.

## Task 7 — Финальные проверки и PR

1. `corepack pnpm agent:check` — зелёный.
2. `E2E_PORT=5174 corepack pnpm -F web test:e2e` — критический путь зелёный
   (5173 занят чужим сервером — не трогать).
3. `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace` — зелёные.
4. Ручной smoke: dev-сервер + `cargo run`, добавить бокс → выбрать класс → цвет
   рёбер меняется; «Классы…» → добавить свой класс; сохранить → перезагрузить →
   классы на месте. Серверы остановить после проверки.
5. Push, PR с `Closes #53`, дождаться CI. Мерж — по команде пользователя.

## Риски

- **Тесты с `className`:** много упоминаний в `use-cuboid-annotation-store.test.ts` и
  др. — переименование механическое, typecheck покажет всё.
- **Старые сохранённые документы в SQLite** имеют `class: {label}` — restore
  авто-регистрирует (Task 4), регрессия покрыта тестом.
- **CI-clippy строже локального** — прогонять clippy перед push.
- **husky/lint-staged** гоняет eslint+prettier по стейджу, включая .md.
