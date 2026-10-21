# План: perf benchmark — генератор сцен и метрики (issue #108)

**Spec:** `docs/superpowers/specs/2026-10-22-perf-benchmark-design.md` (Approved)
**Date:** 2026-10-22

## Task 1 — Генератор сцен

- `packages/web/scripts/generate-perf-scenes.mjs` (голый Node ESM):
  детерминированный LCG (seed фиксирован константой), сцена = ground plane +
  несколько «зданий»/«деревьев» + шум; записывает `.pcd` ASCII (1M/5M/10M) и
  `.ply` binary LE (5M/10M/20M) в `tmp/perf-scenes/`.
- `tmp/` в `.gitignore`; npm-скрипт `perf:scenes` в packages/web/package.json.
- Проверка: два прогона генератора → sha256 файлов совпадает.

## Task 2 — Perf-спека Playwright

- `packages/web/e2e/perf.spec.ts`: пропуск при `PERF !== '1'`
  (`test.skip` на уровне describe); логин owner → импорт файла → замеры
  (время импорта, `performance.memory.usedJSHeapSize`, FPS avg/p1 в покое и
  при орбите через mouse events, время до первого rAF после сцены).
- Результаты: JSON в `tmp/perf-results/<timestamp>.json` + читаемый вывод.
- npm-скрипт `perf:run` (генератор при отсутствии сцен + `PERF=1` прогон).
- Проверка: без `PERF=1` suite — прежние 2 теста; с `PERF=1` — JSON валиден,
  6 файлов × 4 метрики.

## Task 3 — Протокол и baseline

- `docs/perf-benchmark.md`: инструкция (генерация, запуск, 3 прогона/медиана,
  окно 1280×800, закрыть лишнее), описание метрик, таблица baseline.
- Прогнать на main, заполнить таблицу «до» (указать машину/Chrome).
- Проверка: `corepack pnpm agent:check` зелёный (спека линтится, но скипается).

## Task 4 — PR

- Коммиты `#108 ...`; push; PR `perf: benchmark-база M7 (генератор, метрики,
  baseline) (#108)`, `Closes #108`; CI; мерж по команде.
