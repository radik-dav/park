# План: инструмент измерения расстояний (issue #57)

**Spec:** `docs/superpowers/specs/2026-10-19-distance-measurement-design.md` (Approved, A/A/A)
**Date:** 2026-10-19

## Task 1 — features/measure-distance: стор

- `model/use-measure-distance-store.ts`:
  `isActive`, `pointA: [number,number,number] | null`,
  `pointB: [number,number,number] | null`,
  `toggleMeasureMode()` (выключение очищает точки),
  `setMeasurePoint(point)` (нет A → A; нет B → B; иначе A=point, B=null),
  `resetMeasurement()` (точки в null, режим остаётся).
- Юнит-тесты стора (переходы точек, toggle, reset).
- `lib/format-distance.ts`: `(meters) => '2.35 м'` (≥100 м — целые,
  <0.01 — экспонента `3 мм`-стилем нет; фикс: 2 знака, ≥100 → 0 знаков) + тесты.
- `index.ts`.

## Task 2 — viewer: клики по облаку

- В `point-cloud-viewer.tsx`:
  - `raycaster.params.Points.threshold = max(radius/100, 1e-3)`;
  - в pointerup-ветке ПЕРЕД выделением боксов: если
    `useMeasureDistanceStore.getState().isActive` и не drag — raycast по
    `points`, берём `intersection.point` ближайшего хита → `setMeasurePoint`,
    return (выделение пропускаем);
  - курсор `crosshair` на `renderer.domElement` по подписке на isActive.

## Task 3 — viewer: визуал измерения

- Группа `measureLayer`: `THREE.Line` (LineBasicMaterial, accent 0x22d3ee,
  depthTest false) + 2 сферы-маркера (SphereGeometry radius =
  boundingRadius/200, MeshBasicMaterial accent); пересоздание по стору
  (подписка рядом с reconcile-подписками), dispose в cleanup.
- HTML-overlay: div в relative-контейнере компонента; каждый кадр render-цикла
  проецируем midpoint A/B через camera → style.left/top (`translate(-50%,-100%)`);
  скрыт, пока нет обеих точек или режим выключен; значение `formatDistance`.
- Тестовая доступность: `data-testid="measure-distance-label"`.

## Task 4 — кнопка и хоткеи

- `features/measure-distance/ui/measure-distance-button.tsx`: `IconButton`
  (lucide `Ruler`), `aria-pressed` по isActive, label «Измерение (M)» →
  `toggleMeasureMode`; в шапку группой с пресетами камеры (после них).
- Тест кнопки (toggle стора).
- `use-annotation-keyboard-shortcuts.ts`: `M` → `toggleMeasureMode()`;
  `Escape` → сначала `escapeMeasureMode()` (вернёт true, если поглотил:
  были точки → reset; не было → выключить режим; режим выключен → false,
  тогда clearSelection). Handlers += `toggleMeasureMode`, `escapeMeasureMode`.
- main.tsx wiring к стору измерений; тесты хука (M, приоритет Esc).

## Task 5 — документация и ADR

- Подсказка + её тест: `M` — режим измерения. README-таблица: `M`.
- `packages/web/AGENTS.md`: `features/measure-distance/`.
- ADR-019 в `docs/adr.md`.

## Task 6 — проверки и PR

- `corepack pnpm agent:check`, `E2E_PORT=5174 corepack pnpm -F web test:e2e`.
- Коммиты `#56`-стилем с `#57`, push, PR `feat: измерение расстояний (#57)`,
  `Closes #57`, CI, мерж по команде.
