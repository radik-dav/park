# План: SSE-прогресс импорта с HuggingFace (issue #51)

**Spec:** `docs/superpowers/specs/2026-10-16-sse-import-design.md` (Approved 2026-10-16)
**Ветка:** `51-sse-import` ← `main`
**Коммиты:** `#51 <en>`

## Task 1: `ImportEvent` в domain + потоковый метод в трейте

**Files:**
- Modify: `packages/api/src/domain/huggingface.rs`
- Modify: `packages/api/src/infrastructure/huggingface.rs`

- [x] `ImportEvent` — serde tagged enum `#[serde(tag = "type", rename_all = "snake_case")]`:
  `FileStarted { filename, size: Option<u64> }`, `FileProgress { filename, bytes: u64 }`,
  `FileCompleted { filename, scene_id: String }`, `ImportDone { total: u32 }`,
  `Error { filename: Option<String>, message: String }` + unit-тест сериализации
  (точные JSON-строки из спеки).
- [x] Трейт `HuggingFaceClient`: заменить `download_file(...) -> Bytes` на
  `download_file_streaming(...) -> Result<BoxStream<'static, Result<Bytes, HuggingFaceError>>, HuggingFaceError>`
  (`use futures_util::stream::BoxStream`; futures-util уже в дереве зависимостей через axum — проверить, иначе добавить в `Cargo.toml`).
- [x] `HuggingFaceApiClient::download_file_streaming`: `GET {base}/datasets/{owner}/{dataset}/resolve/{revision}/{path}`
  → `error_for_status` (маппинг статусов как в `download_file`) → `.bytes_stream()` →
  `map_err(|_| HuggingFaceError::Upstream)`.
- [x] Обновить wiremock-тесты клиента: потоковое скачивание (несколько чанков → собранные байты совпадают), 404 → `NotFound` до начала стрима.

## Task 2: `CloudStore::write_streaming`

**Files:**
- Modify: `packages/api/src/infrastructure/cloud_store.rs`

- [x] `write_streaming(&self, relative: &Path, stream, on_chunk: impl Fn(u64)) -> Result<u64, CloudStoreError>`:
  пишет в `{path}.part` (create/truncate), на каждый чанк — `write_all` + `on_chunk(total_bytes)`,
  на успех — `tokio::fs::rename(.part → path)`; на любой ошибке — `.part` удаляется.
- [x] `remove_part`/`remove_file` helper, если ещё нет (проверить текущий API CloudStore).
- [x] Unit-тесты: запись 3 чанков → финальный файл совпадает, `.part` не остался;
  ошибка в середине стрима → `.part` удалён, финального файла нет.

## Task 3: оркестрация в `HuggingFaceService`

**Files:**
- Modify: `packages/api/src/application/huggingface.rs`

- [x] Ядро `import_one(owner, dataset, path, revision, events: Option<&mpsc::Sender<ImportEvent>>) -> Result<SceneSummary, ImportError>`:
  существующая логика `download` (валидация, идемпотентность, размер) + потоковая запись
  через `write_streaming` с эмиссией `file_started`/`file_progress`/`file_completed`;
  превышение лимита по факту → прерывание + `TooLarge`; cached-файл → `file_started` + `file_completed` без сети.
  Отправка события вернула Err (receiver дропнут) → отмена: прерывание, `.part` удалён (write_streaming), Err(Cancelled) вверх без записи в реестр.
- [x] `ImportError += Cancelled` (не маппится в HTTP — используется только внутри SSE-задачи).
- [x] `import_many(owner, dataset, paths, tx) -> ()`: пиннинг ревизии один раз
  (`current_revision` до цикла); по каждому пути — `import_one`; ошибка файла →
  `Error { filename, message }` + продолжение; в конце — `ImportDone { total: успешные }`.
- [x] `download(...)` (существующий) — тонкий фасад: `import_one` без sender'а; публичный контракт не меняется.
- [x] Unit-тесты (мок клиента, как в текущих тестах сервиса): полная последовательность
  событий на 2 файла; сумма `file_progress.bytes` == размер файла; ошибка файла →
  `error` + второй файл импортирован; drop receiver → отмена, файла нет, сцены нет;
  cached → без `downloads` у мока.

## Task 4: SSE-хендлер `POST /api/huggingface/import`

**Files:**
- Modify: `packages/api/src/api/handlers/huggingface.rs`
- Modify: `packages/api/src/api/mod.rs` (route)
- Modify: `packages/api/src/api/errors.rs` (400 на пустой paths — проверить, есть ли BadRequest; если нет — добавить)

- [x] `ImportRequest { owner, dataset, paths: Vec<String> }` (camelCase не нужен — snake ok? Нет: проект использует camelCase в DownloadRequest (`rename_all = "camelCase"`) — соблюсти).
- [x] Handler: `paths.is_empty()` → 400; иначе `mpsc::channel(64)` →
  `tokio::spawn(import_many(...))` → `Sse::new(stream)` с
  `keep_alive(KeepAlive::new().interval(Duration::from_secs(15)).text("keep-alive"))`.
  Стрим из receiver через `tokio_stream::wrappers::ReceiverStream` (проверить наличие
  tokio-stream в deps; если нет — добавить с feature `sync`); каждое событие →
  `Ok(Event::default().data(serde_json::to_string(&event)))`.
- [x] Integration-тесты `packages/api/tests/huggingface_api.rs`: POST import (2 файла)
  → читаем SSE-тело целиком, парсим строки `data:` → последовательность событий по спеке;
  пустой `paths` → 400; файл на диске совпадает с байтами мока; `import_done.total` корректен
  при одном падающем файле.

## Task 5: документация

- [x] `docs/adr.md` — ADR-013 (SSE-импорт: потоковое скачивание, отмена по разрыву, формат событий).
- [x] Корневой `AGENTS.md` — roadmap M8: «сделано: backend #50, SSE #51»; Env без изменений.
- [x] `packages/api/AGENTS.md` — эндпоинты += import (SSE), структура += ImportEvent.
- [x] `docs/roadmap-huggingface-import.md` — статус: SSE-прогресс (#51) реализован; уточнения формата (sceneId/filename).
- [x] `README.md` — не затрагивается (команды/стек не меняются).

## Task 6: проверки и PR

- [x] `cargo fmt --all` → `cargo fmt --all --check`
- [x] `cargo clippy --workspace --all-targets -- -D warnings` (помнить: CI-clippy новее — при `double_must_use` на трейте добавить `#[allow]` с комментарием)
- [x] `cargo test --workspace` (все старые + новые)
- [x] `corepack pnpm agent:check` (typecheck/lint/test web не затронуты, но прогнать)
- [x] `E2E_PORT=5174 corepack pnpm -F web test:e2e` (порт 5173 занят — не убивать чужой процесс)
- [x] Self-review по чек-листу спеки: формат событий, отмена, отсутствие `.part`-мусора, утечка токена
- [x] `gh pr create` (Closes #51) → CI → мерж только по команде пользователя

## Риски

- `bytes_stream` + LFS-редиректы: reqwest следует редиректам до тела — стрим открывается после редиректов, ок. Проверить wiremock-тестом с редиректом не будем (нет необходимости — поведение reqwest).
- Отмена между `rename` и `save_scene_cloud`: окно в миллисекунды; файл останется без сцены → повторный import перезапишет. Приемлемо, зафиксировать в ADR.
- Живой HF API не дёргался (#50 lesson): Raw*-структуры не меняются в этом issue, риск не вырос.
