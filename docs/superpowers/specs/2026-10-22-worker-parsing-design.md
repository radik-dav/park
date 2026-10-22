# Парсинг в Web Worker: прогресс, отмена, transferable buffers (#110)

Дата: 2026-10-22. Статус: черновик на одобрении.

## Контекст

Парсинг выполняется в main thread: `parsePointCloudFile` в
`packages/web/src/shared/wasm/point-cloud-parser.ts` синхронно вызывает
`parse_point_cloud(fileName, bytes)` — UI фризится на секунды (20M точек ≈ 7 с
после #109). Бинарный контракт #109 (ADR-022) уже отдаёт `Float32Array`,
буфер transferable — препятствий для worker нет.

Текущая цепочка: `usePointCloudFileImport.handleFile` → `parsePointCloudFile(file)`
→ `onSceneParsed`. Статусы overlay: `loading` с фиксированным текстом
«Загрузка файла...»; отмены нет, защита от гонок — `importRequestIdRef`.

## Цели

- UI остаётся отзывчивым во время парсинга любого поддерживаемого файла.
- Прогресс по этапам с RU-текстами в overlay импорта.
- Отмена импорта (кнопка + автоматическая при выборе нового файла).
- Ноль копий буфера позиций на пути worker → main (transferable).

Не-цели: стриминговый рендер частей облака (это #111), прогресс внутри
WASM-парсера по байтам (шов закладываем, реализация — по необходимости),
перенос в worker чего-либо кроме парсинга.

## Решения

### Вариант A (рекомендую): один выделенный worker, File в worker, этапный прогресс

- `new Worker(new URL('./point-cloud-parser.worker.ts', import.meta.url), { type: 'module' })`
  в `shared/wasm` — нативный механизм Vite, WASM-инстанс живёт внутри worker
  (отдельный от main; main-thread WASM больше не грузится вообще).
- В worker передаём сам `File` (structured clone, без копии байт); чтение
  `file.stream()` чанками в worker → процент прочитанного — честный прогресс
  фазы чтения, которая на больших файлах ощутима.
- Прогресс этапный: `reading` (0–100% по байтам) → `parsing` (индетерминантный)
  → `done`. Шов под byte-level прогресс из WASM: парсер сможет присылать
  `{ stage: 'parsing', fraction }` позже без смены протокола.
- Результат: `postMessage({ format, positions }, [positions.buffer])` —
  zero-copy, тип `PointCloudScene` не меняется.
- Отмена: `worker.terminate()` + пересоздание worker на следующий импорт.
  Дёшево и надёжно (не нужна кооперативная отмена в Rust); WASM-инстанс
  в worker грузится ~десятки мс — пересоздание незаметно.

### Вариант B: кооперативная отмена через SharedArrayBuffer/Atomics

Требует COOP/COEP-заголовков, ломает встраивание и dev-проксирование,
усложняет Rust. Не берём.

### Вариант C: comlink/сторонняя обёртка RPC

Лишняя зависимость ради трёх сообщений протокола. Не берём — свой
типизированный протокол (~30 строк) прозрачнее.

## Дизайн

### Протокол сообщений (TS-типы в `shared/wasm/worker-protocol.ts`)

Main → worker: `{ type: 'parse', file: File }`.
Worker → main:

- `{ type: 'progress', stage: 'reading', fraction: number }` — fraction 0..1.
- `{ type: 'progress', stage: 'parsing' }` — индетерминантный.
- `{ type: 'result', format: PointCloudFormat, positions: Float32Array }`
  (transfer `positions.buffer`).
- `{ type: 'error', message: string }` — уже маппированное RU-сообщение
  (маппинг ошибок остаётся тем же `mapUnknownError`, но живёт в worker).

### API для потребителей (сигнатура расширяется, не ломается)

```ts
parsePointCloudFile(
  file: File,
  options?: { onProgress?: (p: ImportProgress) => void },
): Promise<PointCloudScene>
```

`ImportProgress = { stage: 'reading'; fraction: number } | { stage: 'parsing' }`.
Оба вызова (`main.tsx`, `use-point-cloud-file-import`) получают `onProgress`
и пробрасывают в overlay.

### Overlay импорта

- `reading`: «Чтение файла… N%» (детерминантный прогресс-бар).
- `parsing`: «Обработка облака точек…» (спиннер).
- Кнопка «Отмена» на обеих фазах; отмена → статус `idle`, без тоста-ошибки.
- Отмена автоматически при выборе нового файла (существующий `requestId`-guard
  плюс terminate предыдущего worker).

### Точки изменения

- `packages/web/src/shared/wasm/point-cloud-parser.worker.ts` — новый.
- `packages/web/src/shared/wasm/worker-protocol.ts` — типы протокола.
- `packages/web/src/shared/wasm/point-cloud-parser.ts` — фасад над worker
  (singleton с пересозданием после terminate/error).
- `features/import-point-cloud/model/*` — прогресс/отмена в состоянии.
- `main.tsx` — проброс `onProgress` в HF-импорт (там свой overlay-статус).
- `packages/web/e2e/perf.spec.ts` — пересмотр точки замера `firstFrameMs`
  (TODO от #108): сцена появляется асинхронно после worker, замер остаётся
  валидным, но комментарий уточнить.

### Fallback

Если `Worker` недоступен (теоретически) — прежний синхронный путь. Проверка
`typeof Worker !== 'undefined'` в фасаде; тесты jsdom идут по fallback-ветке
(jsdom не имеет Worker), e2e — по worker-ветке.

## Тестирование

- Unit: протокол (мок `postMessage`), маппинг ошибок, отмена (terminate
  вызван, промис rejected с «Импорт отменён»/resolved без сцены),
  пересоздание worker после отмены.
- Unit хука: прогресс проброшен в состояние, отмена сбрасывает статус.
- E2E: критический путь импорта без изменений (порт 5174).
- Замер «после #110» в `docs/perf-benchmark.md` по протоколу #108: importMs
  тот же ±10%, ключевая метрика — отзывчивость UI во время парсинга
  (FPS idle во время импорта 20M: до ~0, после ≈ FPS покоя).

## Риски

- Safari: module workers поддержаны с 15.x, `file.stream()` в worker — с 14.1;
  риск минимален, fallback покрывает.
- Двойной WASM-инстанс (main+worker) исключён: main-ветка грузит WASM только
  в fallback.
- Гонка «отмена во время result» — решается `requestId`-guard'ом, который уже есть.
