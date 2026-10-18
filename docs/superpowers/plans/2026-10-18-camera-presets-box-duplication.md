# План: пресеты камеры и дублирование боксов (issue #56)

**Spec:** `docs/superpowers/specs/2026-10-18-camera-presets-box-duplication-design.md` (Approved, A/A/A)
**Date:** 2026-10-18

## Task 1 — features/camera-presets: стор

- `model/use-camera-presets-store.ts`: zustand-стор
  `pendingPreset: { preset: 'top'|'front'|'side'; seq: number } | null`,
  `requestCameraPreset(preset)` (seq++), `consumeCameraPreset(seq)`.
- `model/use-camera-presets-store.test.ts`: request увеличивает seq и ставит
  preset; повторный тот же preset даёт новый seq; consume обнуляет.
- `index.ts`: экспорт стора и типа `CameraPreset`.

## Task 2 — применение пресета в viewer

- `widgets/point-cloud-viewer/lib/apply-camera-preset.ts`: чистая функция
  `computePresetCameraPosition(preset, target, distance): [x,y,z]`
  (top=`+Z` с эпсилон-сдвигом по Y, front=`-Y`, side=`+X`) + юнит-тест
  (оси, сохранение дистанции, эпсилон у top).
- `ui/point-cloud-viewer.tsx`: в основном `useEffect` подписка
  `useCameraPresetsStore.subscribe` — при новом `seq`: позиция =
  target + нормаль(ось) × `camera.position.distanceTo(controls.target)`,
  `camera.lookAt(target)`, `controls.update()`, `consumeCameraPreset(seq)`.
  Отписка в cleanup.

## Task 3 — кнопки пресетов в шапке

- `features/camera-presets/ui/camera-preset-buttons.tsx`: три `IconButton`
  (`ArrowDownToLine`/`ArrowRightToLine`/`ArrowLeftToLine`), aria-label
  «Вид сверху (7)» / «Вид спереди (1)» / «Вид сбоку (3)» → `requestCameraPreset`.
- `ui/camera-preset-buttons.test.tsx`: клик по каждой ставит верный preset в сторе.
- `widgets/app-shell/ui/app-header.tsx`: `<CameraPresetButtons />` группой
  после undo/redo + `ToolbarDivider`.

## Task 4 — дублирование бокса

- `widgets/cuboid-annotation/lib/compute-duplicate-offset.ts`:
  `(rotation: [number,number,number], scaleX: number) => [dx,dy,dz]` —
  вектор `(scaleX>0 ? scaleX : 1, 0, 0)`, повёрнутый Euler XYZ (THREE).
  Юнит-тесты: нулевой поворот, yaw=90°, fallback при scaleX=0.
- `model/use-cuboid-annotation-store.ts`: `duplicateCuboid(id): string | null` —
  копия с новым id, position + offset, выделяется, пушит историю (как addCuboid);
  `null` если id не найден. Тесты в `use-cuboid-annotation-store.test.ts`:
  offset, новый id, выделение, undo убирает копию.
- `ui/cuboid-annotation-sidebar.tsx`: кнопка «Дублировать» в панели
  «Свойства выделенного» (disabled без выделения).

## Task 5 — хоткеи

- `features/keyboard-shortcuts/model/use-annotation-keyboard-shortcuts.ts`:
  - в ветку модификаторов: `Ctrl/Cmd+D` → `preventDefault` + `duplicateSelected()`;
  - в switch одиночных: `1` → `applyCameraPreset('front')`,
    `3` → `'side'`, `7` → `'top'`.
  - `AnnotationShortcutHandlers` += `duplicateSelected()`, `applyCameraPreset(preset)`.
- Обновить `use-annotation-keyboard-shortcuts.test.ts` (Ctrl+D, 1/3/7, игнор в input).
- `main.tsx`: wiring — `duplicateSelected` → store.selectedId → duplicateCuboid;
  `applyCameraPreset` → `useCameraPresetsStore.getState().requestCameraPreset`.

## Task 6 — документация и ADR

- `keyboard-shortcuts-hint.tsx` (+ его тест): `1`/`3`/`7` — виды камеры,
  `Ctrl+D` — дублировать бокс.
- README таблица «Горячие клавиши»: те же 4 строки.
- `packages/web/AGENTS.md`: строка про `features/camera-presets/`.
- `docs/adr.md`: ADR-018 (стор-канал, Blender-клавиши, offset по локальной X).

## Task 7 — проверки и PR

- `corepack pnpm agent:check`, `E2E_PORT=5174 corepack pnpm -F web test:e2e`.
- Коммиты: `#56 web: ...` по задачам; push; PR `feat: пресеты камеры и
  дублирование боксов (#56)` с `Closes #56`; дождаться CI; мерж по команде.
