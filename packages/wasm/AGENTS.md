# pca-wasm — Point cloud парсер (Rust → WASM)

Крейт компилируется в WASM через wasm-pack (`--target web`) и используется фронтом как
`@pca/wasm`. Полный контекст проекта — `../../AGENTS.md`.

## Форматы (фактически поддержаны)

- `.pcd` — только ASCII
- `.ply` — ASCII и binary (little/big-endian), у вершин обязательны `x`, `y`, `z`
- `.las` / `.laz` — LAS 1.0–1.4 и сжатый laszip (крейт `las` 0.9 c фичей `laz`); координаты применяются с учётом scale/offset из заголовка

## Экспорт

`parse_point_cloud(fileName: string, bytes: Uint8Array): { format, positions, overviewPositions, lodNodes }` —
единственный публичный entry point; типы в `packages/wasm/index.d.ts` (ручной файл, коммитится;
сгенерированный `pkg/` — нет). Оба координатных буфера — JS-owned `Float32Array`, transferable
(worker #110 передаёт их без копий); `lodNodes` передаётся structured clone.

## Контракт (ADR-022, ADR-024, ADR-029)

- Сцена — `{ format, positions, overviewPositions, lodNodes }`: координаты плоским интерливом
  `x,y,z,x,y,z,…`, число точек = `positions.len() / 3` (кратность трём проверяется тестами).
- На границе собирается `js_sys::Object`: буферы — **JS-owned** `Float32Array`
  (`new_with_length` + `copy_from`, один memcpy из wasm-памяти). Zero-copy view + `mem::forget`
  запрещены: view живёт, пока жив wasm-модуль, и утекал бы на каждую сцену.
- `overviewPositions` — обзорный LOD (ADR-024, `src/overview.rs`): октри (глубина ≤ 10, лист ≤ 512),
  стратифицированная выборка ≤ `POINT_CLOUD_OVERVIEW_POINT_BUDGET` = 2M (зеркало константы в
  `packages/shared/src/constants.ts`), квоты по объёму листьев + waterfilling-раздача остатка
  (O(L) на итерацию, итераций единицы — регрессионные тесты на кластерных сценах), экстремумы
  всегда включены (bbox обзора = полному), детерминизм. Сцены ≤ бюджета: обзор и `lodNodes` пусты,
  октри не строится.
- `lodNodes` (ADR-029, `src/lod.rs`) — pre-order иерархия того же октри. Каждый узел содержит
  `center`, `halfSize`, `offset`, `pointCount`, `renderPointCount`, `subtreePointCount`, `children`.
  Consuming-конвертация забирает у внутреннего узла до 4096 равномерно выбранных точек из remaining-
  листьев; собственные диапазоны всех узлов не пересекаются и покрывают исходные точки ровно один раз.
  `center`/`halfSize` вычисляются через f64 и округляются наружу: bbox каждого узла строго содержит
  все точки поддерева, включая large-offset сцены.
- Viewer рендерит только префикс `[offset, offset + renderPointCount)` общего переупорядоченного
  `positions`; nearest-search использует полный `[offset, offset + pointCount)`. У oversized-
  терминала равномерная render-выборка до 2M подготавливается в WASM, отдельного sampled buffer нет.
- Порядок памяти: исходный Vec, октри и index-векторы освобождаются до JS-owned positions; полный
  Rust Vec удаляется сразу после memcpy и до выделения JS-owned overview. Одновременно существует
  не более двух полных копий positions. WASM linear-memory и nullable worker-heap передаются отдельно
  от сцены как diagnostics для `tmp/perf-results` (worker heap `null` означает отсутствие API).
- `PointCloudPoint` вне горячего пути — только построчный ascii-парсинг и тесты.
- `serde-wasm-bindgen` не используется и не добавляется обратно.

## Сборка и тесты

```bash
corepack pnpm -F wasm build   # wasm-pack build --target web --out-dir pkg --release
cargo test -p pca-wasm
```

Пересборка обязательна после правок парсера, иначе фронт использует устаревший `pkg/`.
Тесты для LAS/LAZ генерируют файлы in-memory тем же крейтом (`las::Writer`, для LAZ —
compressed point format) — внешние фикстуры не нужны.

## Инварианты

- Лимит размера: `MAX_FILE_SIZE_BYTES` = 512 МБ, синхронизирован с `packages/shared/src/constants.ts`
- Ошибки (`ParseError`) маппятся в русскоязычные сообщения в `parse_error_to_js`
- Крейт должен собираться под `wasm32-unknown-unknown` (проверять при добавлении зависимостей)
- `Reader` крейта `las` требует `'static` источник — буфер копируется в `Vec`
