# План: экспорт KITTI label files (issue #54)

**Спека:** `docs/superpowers/specs/2026-10-18-kitti-export-design.md` (Approved)
**Ветка:** `54-kitti-export` от `main`. Коммиты `#54 <en>`, PR с `Closes #54`, мерж по команде.

## Task 1 — маппер + маппинг классов

**Файлы (создать):**
- `features/export-kitti/lib/kitti-class-map.ts` — `KITTI_TYPE_BY_CLASS_ID` +
  `resolveKittiType(classId, classes)`: таблица → label → сырой id.
- `features/export-kitti/lib/map-to-kitti.ts` — `mapCuboidsToKitti(cuboids, classes): string`.
  Строка: `type 0.00 0 alpha 0 0 0 0 h w l x y z rotation_y`, числа `toFixed(2)`;
  `z = pz − sz/2`; `rotation_y = normalizeAngle(−yaw_z)` в [-π, π]; `\n`-разделитель,
  без хвостового переноса; пустой список → `''`.

**Тесты** (`map-to-kitti.test.ts`): известный/неизвестный класс (label, сырой id),
z-bottom, знак yaw, нормализация (yaw = π·1.5 → −π/2…; границы ±π), форматирование
`toFixed(2)`, несколько объектов, пустой список, rx/ry игнорируются.

**Проверка:** `corepack pnpm -F web test` + typecheck.
Коммит: `#54 web: kitti label mapper and class mapping`.

## Task 2 — кнопка экспорта в UI

**Файлы:**
- `features/export-kitti/ui/export-kitti-button.tsx` — по образцу
  `export-annotation-button.tsx` (Blob + a[download]); имя `{sceneName}_kitti.txt`
  (санитизация — переиспользовать `build-scene-export-file-name.ts`, если применима,
  иначе свой хелпер по тому же паттерну); disabled без cuboids.
- `features/export-kitti/index.ts` — экспорты.
- `widgets/app-shell/ui/app-header.tsx` — кнопка «Экспорт KITTI» рядом с «Экспорт JSON».

**Тесты** (`export-kitti-button.test.tsx`): клик → download с именем `*_kitti.txt`
и содержимым от маппера; disabled при пустом списке (по образцу теста export-annotation).

**Проверка:** `corepack pnpm agent:check`.
Коммит: `#54 web: kitti export button in header`.

## Task 3 — доки + финал

- ADR-016 в `docs/adr.md`: velodyne-конвенция, z-bottom, `rotation_y = −yaw`,
  заглушки 2D-полей, вертикальность боксов.
- `packages/web/AGENTS.md` — строка про features/export-kitti.
- Прогон: `corepack pnpm agent:check`, `E2E_PORT=5174 corepack pnpm -F web test:e2e`.
- Push, PR `Closes #54`, CI → мерж по команде.

## Риски

- Минимальные: чистая функция + одна кнопка; backend не затрагивается.
- CI-clippy не задействован (Rust не меняется).
