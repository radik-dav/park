# pca-wasm — Point cloud парсер (Rust → WASM)

Крейт компилируется в WASM через wasm-pack (`--target web`) и используется фронтом как
`@pca/wasm`. Полный контекст проекта — `../../AGENTS.md`.

## Форматы (фактически поддержаны)

- `.pcd` — только ASCII
- `.ply` — ASCII и binary (little/big-endian), у вершин обязательны `x`, `y`, `z`
- `.las` / `.laz` — LAS 1.0–1.4 и сжатый laszip (крейт `las` 0.9 c фичей `laz`); координаты применяются с учётом scale/offset из заголовка

## Экспорт

`parse_point_cloud(fileName: string, bytes: Uint8Array): PointCloudScene` —
единственный публичный entry point; типы в `packages/wasm/index.d.ts` (ручной файл, коммитится;
сгенерированный `pkg/` — нет).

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
