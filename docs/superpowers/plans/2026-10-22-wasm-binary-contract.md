# План: бинарный контракт WASM↔JS (issue #109)

**Spec:** `docs/superpowers/specs/2026-10-22-wasm-binary-contract-design.md` (Approved)
**Date:** 2026-10-22

## Task 1 — Rust: плоский Vec<f32> в парсерах

- `PointCloudScene` → `{ format: String, positions: Vec<f32> }` (интерлив
  xyz); все парсеры (pcd ascii, ply ascii/binary LE+BE, las/laz) наполняют
  плоский вектор; `PointCloudPoint` уходит из горячего пути.
- Юниты крейта: кратность len % 3, содержимое на маленьких фикстурах всех
  форматов (те же ожидания, что у текущих тестов, но на плоском массиве).

## Task 2 — Экспорт {format, positions: Float32Array}

- `parse_point_cloud` собирает `js_sys::Object`: `format` + `positions`
  (JS-owned `Float32Array`, один memcpy из wasm-памяти); ошибки — как сейчас
  (RU-строки через JsValue).
- Удалить `serde-wasm-bindgen` из Cargo.toml и serde-derive со сцены.
- `corepack pnpm -F wasm build`; `cargo test -p pca-wasm` зелёный.

## Task 3 — Web: тип и потребители

- `entities/point-cloud`: `PointCloudScene = { format: string; positions:
  Float32Array }` + helper `pointCount(scene)`.
- viewer: `BufferAttribute(sceneData.positions, 3)` без промежуточного
  копирования; цвета — из positions как сейчас.
- status-bar, compute-bbox-center и остальные потребители — на новый тип;
  фикстуры тестов — Float32Array.
- `corepack pnpm typecheck/lint/test` зелёные; e2e (`E2E_PORT=5174`) зелёный,
  «Точек: 5350» на месте.

## Task 4 — ADR-022 и доки

- ADR-022 в `docs/adr.md` (массив объектов → плоский Float32Array, JS-owned
  буфер + transferable-шов, отказ от zero-copy view и serde-Vec<f32>).
- `packages/wasm/AGENTS.md`, `packages/web/AGENTS.md` — новый контракт.
- ПРИМЕЧАНИЕ: строку «после #109» в docs/perf-benchmark.md НЕ заполнять —
  harness #108 разрабатывается параллельно; замер делается после мержа обоих.

## Task 5 — PR

- Коммиты `#109 ...`; push; PR `perf: бинарный контракт WASM↔JS — Float32Array
  вместо serde-объектов (#109)`, `Closes #109`; CI; мерж по команде.
