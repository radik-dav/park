# UI Redesign: dark-first app-shell — Design Spec

**Issue:** #66
**Дата:** 2026-10-07
**Статус:** Approved (брейншторм с владельцем: вариант A «полный редизайн», стиль «Cursor/Linear dark-first», подход 1 «токены + свои примитивы + lucide-react»)

## Цель

Привести интерфейс аннотатора к лучшим практикам веб-дизайна AI-инструментов (Cursor, Linear): viewer как центр рабочего пространства, токенизированная дизайн-система, иконочные контролы, статус-бар. Меняется только презентационный слой и композиция — сторы, API, автосейв, WASM-парсинг не затрагиваются.

## Проблемы текущего UI (зафиксированы аудитом)

1. Viewer зажат в узкую полосу под панелью импорта, ~60% вьюпорта пустует.
2. Нет дизайн-токенов: `slate-*`/`emerald-*` и `dark:`-дубли размазаны по компонентам.
3. Баг контраста: disabled-кнопка «Добавить бокс» в тёмной теме светло-серая (`disabled:bg-slate-300` без `dark:disabled:*`).
4. Нет иконок; undo/redo, тема, панель — текстовые кнопки.
5. Нет статус-бара: имя сцены, число точек/боксов, статус автосохранения не видны постоянно.
6. Режим TransformControls — `<select>` вместо сегмент-контрола с иконками.

## Layout (app-shell)

Полноэкранная сетка:

```
┌────────────────────────────────────────────────────────────┐
│ Header 48px: название · имя сцены │ undo redo · тема · панель │
├──────────────────────────────────────────────┬─────────────┤
│                                              │  Панель     │
│   VIEWER (Three.js на всю область)           │  360px      │
│   плавающий toolbar: [+ Бокс] [G|R|S]        │  (схлоп.)   │
│   empty-state = dropzone по центру           │  список +   │
│                                              │  свойства   │
├──────────────────────────────────────────────┴─────────────┤
│ Status bar 28px: файл · точки · боксы · статус сохранения  │
└────────────────────────────────────────────────────────────┘
```

- Отдельная панель «Импорт облака точек» сверху **убирается**: dropzone становится empty-state внутри viewer; drag&drop работает на всю область viewer.
- Header: слева название приложения + имя загруженной сцены; справа — `IconButton` undo/redo (с disabled-состояниями), переключатель темы, переключатель правой панели. У иконочных кнопок `title` с текстом и хоткеем.
- Плавающий toolbar поверх viewer (левый верхний угол вьюпорта): кнопка «Добавить бокс» (primary) + `SegmentedControl` режимов translate/rotate/scale с иконками (хоткеи G/R/S сохраняются).
- Правая панель 360px: список аннотаций, свойства выделенного, подсказка горячих клавиш; схлопывается кнопкой в header (поведение как сейчас, но через `Panel`).
- Status bar 28px: имя файла сцены, число точек, число боксов, статус автосохранения (переезжает из сайдбара).
- Desktop-first: ниже брейкпоинта `lg` панель уходит под viewer (текущее поведение колонкой сохраняется).

## Дизайн-токены (Tailwind v4 `@theme`)

В `packages/web/src/index.css` через `@theme` объявляются семантические токены как CSS-переменные; тёмная тема — переопределение переменных в `.dark` (custom-variant уже настроен):

- `--color-bg` — фон приложения
- `--color-surface` — панели, header, status bar
- `--color-surface-raised` — плавающий toolbar, dropdown-состояния
- `--color-border` — тонкие бордеры
- `--color-fg`, `--color-fg-muted` — текст
- `--color-accent`, `--color-accent-hover`, `--color-accent-fg` — primary-действия (emerald, сохраняет текущую идентичность)
- `--color-danger` — ошибки, удаление

Палитра — нейтральная (zinc-подобная), тёмная тема первична. Компоненты используют только семантические токены (`bg-surface`, `text-fg-muted`, `border-border`…); прямые `slate-*`/`dark:`-дубли из компонентов убираются. Базовый радиус `rounded-md`, тени минимальные (только `surface-raised`). Disabled-состояния задаются в примитивах через токены — баг контраста закрывается системно.

## Компоненты `shared/ui`

Новые примитивы (FSD: `shared/ui/<name>/`, barrel `index.ts`):

| Компонент | Назначение |
|---|---|
| `Button` | variants: primary / secondary / ghost; sizes: sm / md; корректный disabled в обеих темах |
| `IconButton` | иконка + `title` (текст + хоткей); variants как у Button |
| `SegmentedControl` | переключатель режимов G/R/S с иконками |
| `Toolbar`, `ToolbarDivider` | header и плавающий toolbar |
| `Panel` | правая панель (заголовок + контент) |
| `StatusBar`, `StatusBarItem` | нижняя строка состояния |
| `EmptyState` | dropzone в центре viewer (иконка, заголовок, форматы, кнопка выбора файла) |
| `Kbd` | оформление горячих клавиш (используется в подсказке и title) |

Иконки — `lucide-react` (tree-shakeable): `Box, Plus, Move3d, Rotate3d, Scale3d, Undo2, Redo2, Sun, Moon, PanelRight, PanelRightClose, UploadCloud, Trash2` и т.п.

## Структура по FSD

- `shared/ui/*` — примитивы выше.
- `widgets/app-shell/` — новый widget: `AppHeader`, `AppStatusBar` (композиция Toolbar/StatusBar, читает сторы viewer/cuboid/save-status).
- `widgets/point-cloud-viewer/ui/` — viewer получает плавающий toolbar (`ViewerToolbar`) и рендерит `EmptyState` при отсутствии сцены.
- `features/import-point-cloud/ui/` — панель переписывается в dropzone-overlay (`EmptyState` + обработчики drag&drop на контейнер viewer); логика импорта не меняется.
- `features/theme/ui/theme-toggle-button.tsx` — переезжает на `IconButton`.
- `widgets/cuboid-annotation/ui/` — сайдбар переезжает в `Panel`; `<select>` режимов удаляется (режим теперь на viewer toolbar); кнопки «Отменить/Повторить» убираются из сайдбара в header; `AnnotationSaveStatus` уходит из сайдбара в status bar.
- `main.tsx` — композиция app-shell: header, viewer + панель, status bar.

## Ошибки и состояния

- Toast (`shared/ui/toast`) остаётся каналом ошибок сети/парсинга; рестайлится на токены.
- Ошибка импорта дополнительно отображается в `EmptyState` (красный текст под dropzone), drag&drop остаётся активным для повторной попытки.
- Все интерактивные элементы: hover / focus-visible / disabled из токенов. Тексты — на русском (правило №4).

## Тестирование

- Vitest + Testing Library на примитивы: variants, disabled, рендер иконок, переключение `SegmentedControl`.
- Обновление e2e критического пути (`packages/web/e2e`): селекторы импорта (dropzone в viewer) и кнопки «Добавить бокс» (viewer toolbar); сценарий импорт → бокс → экспорт остаётся зелёным.
- Ручная проверка обеих тем скриншотами (Playwright) перед PR.

## Регламент репозитория

- **ADR-008** в `docs/adr.md`: app-shell, дизайн-токены, зависимость `lucide-react`.
- `AGENTS.md` (структура `shared/ui`, widget `app-shell`) и `README.md` (если меняется описание UI) — в том же PR.
- Коммиты по этапам: токены → примитивы → app-shell → viewer/dropzone → e2e; перед пушем — `agent:check` (или эквивалентный набор команд, пока PR #65 не влит).
- Тексты UI — на русском; no `any`; импорты FSD однонаправленные (`widgets → features → entities → shared`).

## Не входит в объём (YAGNI)

- Radix/shadcn и прочие UI-киты (запрещены AGENTS.md до отдельного решения).
- Мобильная адаптация beyond текущего column-fallback.
- Новые функции (command palette, настройки, многосценность) — только редизайн существующих.
- Изменение сторов, схемы аннотаций, API.
