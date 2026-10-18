# План: экспорт nuScenes (issue #55)

**Спека:** `docs/superpowers/specs/2026-10-18-nuscenes-export-design.md` (Approved)
**Ветка:** `55-nuscenes-export` от `main`. Коммиты `#55 <en>`, PR с `Closes #55`, мерж по команде.

## Task 1 — маппер таблиц

**Файлы (создать):**
- `features/export-nuscenes/lib/nuscenes-tokens.ts` — cyrb128 → `token(stableKey): 32-hex`.
- `features/export-nuscenes/lib/nuscenes-category-map.ts` — таблица slug→category +
  `resolveNuscenesCategory(classId, classes)`.
- `features/export-nuscenes/lib/map-to-nuscenes.ts` —
  `mapCuboidsToNuscenesTables(input: { cuboids, classes, sceneKey, fileName, format }): Record<string, unknown[]>`.
  13 таблиц по спеке; кватернион `[cos(yaw/2), 0, 0, sin(yaw/2)]`; size `[sy, sx, sz]`;
  translation — центр как есть; токены детерминированные.

**Тесты** (`map-to-nuscenes.test.ts`): детерминизм/различие токенов, кватернион
(yaw=π/2 → [√2/2,0,0,√2/2], норма 1, отрицательный yaw → отрицательный z),
size-порядок, категории (таблица/кастом label/сырой id), все 13 таблиц,
instance↔annotation связность токенов, пустой список → валидные пустые таблицы.

**Проверка:** `corepack pnpm -F web test` + typecheck.
Коммит: `#55 web: nuscenes tables mapper (tokens, quaternions, categories)`.

## Task 2 — zip + кнопка

**Файлы:**
- `corepack pnpm -F web add fflate`.
- `model/build-nuscenes-zip.ts` — таблицы → `v1.0-pca/<table>.json` → `zipSync` → Uint8Array.
- `ui/export-nuscenes-button.tsx` — «Экспорт nuScenes» → `{scene}_nuscenes.zip`
  (паттерн export-kitti-button: disabled без сцены, Blob download).
- `features/export-nuscenes/index.ts`; кнопка в `app-header.tsx` после ExportKittiButton.

**Тесты** (`export-nuscenes-button.test.tsx`): клик → download с именем и zip-байтами
(мок download-хелпера; zipSync проверяется отдельным unit-тестом: распаковка
`unzipSync` → 13 файлов, JSON парсится).

**Проверка:** `corepack pnpm agent:check`.
Коммит: `#55 web: nuscenes zip export button`.

## Task 3 — доки + финал

- ADR-017: devkit-папка в zip, детерминированные токены, кватернионы без инверсии,
  пустые attribute_tokens, синтетические таблицы.
- `packages/web/AGENTS.md` — features/export-nuscenes + зависимость fflate.
- Прогон: `corepack pnpm agent:check`, `E2E_PORT=5174 corepack pnpm -F web test:e2e`.
- Push, PR `Closes #55`, CI → мерж по команде.

## Риски

- **Валидация devkit'ом** — строгая проверка потребует python + nuscenes-devkit;
  в MVP проверяем структурно (таблицы/поля по доке). Если у пользователя установлен
  devkit — смоук-тест вручную (опционально, не блокер PR).
- fflate — новая зависимость (~8 КБ), лицензия MIT.
