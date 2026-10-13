# SQLite Storage Migration Implementation Plan

> **For agentic workers:** этот план исполняется inline в текущей сессии (сабагенты запрещены клиентской инструкцией). Шаги используют checkbox (`- [ ]`) для трекинга. Каждый таск завершается зелёными проверками и коммитом.

**Goal:** Перевести хранение аннотаций `pca-api` с JSON-файлов на SQLite (sqlx) по спеке `docs/superpowers/specs/2026-10-09-sqlite-storage-design.md` (issue #42), сохранив REST-контракт.

**Architecture:** Облегчённое разделение domain/application/infrastructure: handlers зависят от трейта `AnnotationRepository`, реализация — `SqliteAnnotationRepository` (sqlx 0.8, runtime-запросы, миграции `sqlx::migrate!()`). Таблицы `scenes` + `annotation_documents` (счётчик `revision`). Импорт старых файлов — бинарник `import-storage`.

**Tech Stack:** Rust 2024, axum 0.8, sqlx 0.8 (sqlite, runtime-tokio-rustls, migrate, chrono), chrono, thiserror 2.

## Global Constraints

- clippy без warnings (`cargo clippy --workspace --all-targets -- -D warnings`), `cargo fmt` обязателен.
- Не `unwrap()`/`expect()` в прод-коде (workspace-lints); в тестах — допустимы (`#![allow(clippy::unwrap_used, clippy::expect_used)]`).
- Сообщения пользовательских ошибок — на русском; внутренние детали (SQL, пути) не утекают в HTTP-ответы.
- REST-контракт неизменен: `POST /api/annotations`, `GET /api/annotations/{scene_id}`, те же статусы и тела ошибок.
- Runtime-запросы `sqlx::query`, никаких compile-time макросов `query!` и `.sqlx/`-кэша.
- Коммит-месседжи: `#42 <что сделано>` (en).
- НЕ использовать `cmd | grep` перед `git commit` в одной цепочке — grep маскирует exit code падающих тестов.
- JSON схема аннотаций v1 не меняется; frontend не трогаем.

---

### Task 1: Зависимость sqlx, миграция 0001, connect()-хелпер

**Files:**
- Modify: `packages/api/Cargo.toml`
- Create: `packages/api/migrations/0001_init.sql`
- Create: `packages/api/src/infrastructure/mod.rs`
- Create: `packages/api/src/infrastructure/sqlite.rs`
- Modify: `packages/api/src/lib.rs` (подключить модули `application`, `domain`, `infrastructure`; `storage` пока оставить)
- Test: юнит-тесты в `packages/api/src/infrastructure/sqlite.rs` (mod tests)

**Interfaces:**
- Produces: `infrastructure::sqlite::connect(database_url: &str) -> Result<SqlitePool, RepositoryError>` — применяет миграции. `RepositoryError` пока живёт в `infrastructure/sqlite.rs`; в Task 3 переедет в `application/repository.rs` (в Task 3 импорты поправим).

- [ ] **Step 1: Добавить sqlx в `packages/api/Cargo.toml`**

В секцию `[dependencies]` добавить (алфавитный порядок: после `serde_json`):

```toml
sqlx = { version = "0.8", features = ["runtime-tokio-rustls", "sqlite", "migrate", "chrono"] }
```

- [ ] **Step 2: Создать `packages/api/migrations/0001_init.sql`**

```sql
-- Сцены: по одной на sourcePointCloud.relativePath (issue #42).
CREATE TABLE scenes (
    id         INTEGER PRIMARY KEY,
    scene_key  TEXT NOT NULL UNIQUE,
    file_name  TEXT NOT NULL,
    format     TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Документ аннотаций: JSON схемы v1 как TEXT, счётчик ревизий (задел под #45).
CREATE TABLE annotation_documents (
    scene_id   INTEGER PRIMARY KEY REFERENCES scenes (id),
    document   TEXT NOT NULL,
    revision   INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);
```

- [ ] **Step 3: Создать `packages/api/src/infrastructure/mod.rs`**

```rust
pub mod sqlite;
```

- [ ] **Step 4: Создать `packages/api/src/infrastructure/sqlite.rs` с тестом**

```rust
use std::str::FromStr;

use sqlx::{
    SqlitePool,
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions},
};

/// Ошибки хранилища аннотаций (в Task 3 тип переедет в application::repository;
/// здесь определён один раз и далее реэкспортируется).
#[derive(Debug, thiserror::Error)]
pub enum RepositoryError {
    #[error("Отсутствует scene.sourcePointCloud.relativePath")]
    MissingSceneId,
    #[error("Аннотации для сцены не найдены")]
    NotFound,
    #[error("Не удалось сериализовать JSON аннотаций: {0}")]
    Serialize(serde_json::Error),
    #[error("Не удалось десериализовать JSON аннотаций: {0}")]
    Deserialize(serde_json::Error),
    #[error("Ошибка файловой системы: {0}")]
    Io(#[from] std::io::Error),
    #[error("Ошибка базы данных: {0}")]
    Database(#[from] sqlx::Error),
    #[error("Не удалось применить миграции: {0}")]
    Migrate(#[from] sqlx::migrate::MigrateError),
}

/// Открывает (при необходимости создаёт) SQLite-пул и применяет миграции.
/// WAL + foreign_keys — см. спеку 2026-10-09-sqlite-storage-design.md.
pub async fn connect(database_url: &str) -> Result<SqlitePool, RepositoryError> {
    let options = SqliteConnectOptions::from_str(database_url)?
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .foreign_keys(true);

    let pool = SqlitePoolOptions::new()
        .max_connections(5)
        .connect_with(options)
        .await?;

    sqlx::migrate!("./migrations").run(&pool).await?;

    Ok(pool)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[tokio::test]
    async fn connect_creates_schema() {
        let dir = tempfile::tempdir().expect("tempdir");
        let url = format!("sqlite:{}", dir.path().join("test.db").display());

        let pool = connect(&url).await.expect("connect");

        let scenes: (i64,) = sqlx::query_as(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'scenes'",
        )
        .fetch_one(&pool)
        .await
        .expect("query scenes");
        let documents: (i64,) = sqlx::query_as(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'annotation_documents'",
        )
        .fetch_one(&pool)
        .await
        .expect("query documents");

        assert_eq!(scenes.0, 1, "таблица scenes должна существовать");
        assert_eq!(documents.0, 1, "таблица annotation_documents должна существовать");

        // Повторный connect (миграции идемпотентны).
        connect(&url).await.expect("reconnect");
    }
}
```

В `[dev-dependencies]` `packages/api/Cargo.toml` `tempfile` уже есть — ок.

- [ ] **Step 5: Подключить модули в `packages/api/src/lib.rs`**

Заменить первые две строки:

```rust
pub mod api;
pub mod storage;
```

на:

```rust
pub mod api;
pub mod domain;
pub mod infrastructure;
pub mod storage;
```

(`storage` будет удалён в Task 4; `application` добавится в Task 3.)

- [ ] **Step 6: Создать заглушку `packages/api/src/domain/mod.rs`**

```rust
pub mod scene;
```

И пустой пока `packages/api/src/domain/scene.rs` наполним в Task 2 — чтобы Step 6 компилировался, создать `scene.rs` с единственной строкой-комментарием:

```rust
// Доменные типы сцен — наполняется в Task 2.
```

- [ ] **Step 7: Прогнать тест**

Run: `cargo test -p pca-api infrastructure::sqlite`
Expected: PASS (`connect_creates_schema`)

- [ ] **Step 8: Проверки и коммит**

Run: `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: всё зелёное

```bash
git add packages/api/Cargo.toml packages/api/migrations packages/api/src/infrastructure packages/api/src/domain packages/api/src/lib.rs Cargo.lock
git commit -m "#42 Add sqlx with init migration and connect helper"
```

---

### Task 2: Домен — извлечение метаданных сцены из документа

**Files:**
- Modify: `packages/api/src/domain/scene.rs`
- Test: юнит-тесты в том же файле (mod tests)

**Interfaces:**
- Consumes: ничего из новых тасков.
- Produces: `domain::scene::SceneMeta { scene_key: String, file_name: String, format: String }`, `domain::scene::extract_scene_meta(document: &serde_json::Value) -> Option<SceneMeta>` — используется в Task 3 (репозиторий) и Task 6 (импорт).

- [ ] **Step 1: Написать `packages/api/src/domain/scene.rs` с тестами (TDD: сначала тесты падают — файла нет; пишем сразу реализацию + тесты, затем прогоняем)**

```rust
use serde_json::Value;

/// Метаданные сцены, извлечённые из JSON-документа аннотаций (схема v1).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SceneMeta {
    /// Ключ сцены: `scene.sourcePointCloud.relativePath`.
    pub scene_key: String,
    /// Имя файла — последний сегмент пути (`scenes/demo.pcd` → `demo.pcd`).
    pub file_name: String,
    /// Формат облака: из `sourcePointCloud.format`, иначе расширение файла (lower-case).
    pub format: String,
}

/// Извлекает метаданные сцены из документа; `None`, если нет/пустой `relativePath`.
pub fn extract_scene_meta(document: &Value) -> Option<SceneMeta> {
    let source = document.get("scene")?.get("sourcePointCloud")?;
    let scene_key = source.get("relativePath")?.as_str()?.trim();
    if scene_key.is_empty() {
        return None;
    }

    let file_name = scene_key
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(scene_key)
        .to_string();

    let format = source
        .get("format")
        .and_then(Value::as_str)
        .map(str::to_lowercase)
        .or_else(|| {
            file_name
                .rsplit_once('.')
                .map(|(_, extension)| extension.to_lowercase())
        })
        .unwrap_or_else(|| "unknown".to_string());

    Some(SceneMeta {
        scene_key: scene_key.to_string(),
        file_name,
        format,
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use serde_json::json;

    #[test]
    fn extracts_meta_from_document() {
        let document = json!({
            "scene": {
                "sourcePointCloud": { "relativePath": "scenes/demo.PCD", "format": "pcd" }
            }
        });

        let meta = extract_scene_meta(&document).expect("meta");

        assert_eq!(meta.scene_key, "scenes/demo.PCD");
        assert_eq!(meta.file_name, "demo.PCD");
        assert_eq!(meta.format, "pcd");
    }

    #[test]
    fn falls_back_to_extension_for_format() {
        let document = json!({
            "scene": { "sourcePointCloud": { "relativePath": "data/scan.laz" } }
        });

        let meta = extract_scene_meta(&document).expect("meta");

        assert_eq!(meta.format, "laz");
    }

    #[test]
    fn handles_windows_separators() {
        let document = json!({
            "scene": { "sourcePointCloud": { "relativePath": "C:\\data\\scan.ply" } }
        });

        let meta = extract_scene_meta(&document).expect("meta");

        assert_eq!(meta.file_name, "scan.ply");
    }

    #[test]
    fn returns_none_without_relative_path() {
        let document = json!({ "scene": { "sourcePointCloud": { "format": "pcd" } } });
        assert!(extract_scene_meta(&document).is_none());

        let empty = json!({ "scene": { "sourcePointCloud": { "relativePath": "  " } } });
        assert!(extract_scene_meta(&empty).is_none());
    }
}
```

- [ ] **Step 2: Прогнать тесты**

Run: `cargo test -p pca-api domain::scene`
Expected: PASS (4 теста)

- [ ] **Step 3: Проверки и коммит**

Run: `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`

```bash
git add packages/api/src/domain
git commit -m "#42 Add domain SceneMeta extraction from annotation document"
```

---

### Task 3: Трейт AnnotationRepository + SqliteAnnotationRepository

**Files:**
- Create: `packages/api/src/application/mod.rs`
- Create: `packages/api/src/application/repository.rs`
- Modify: `packages/api/src/infrastructure/sqlite.rs` (удалить определение `RepositoryError` — переезжает в application; добавить реализацию трейта)
- Modify: `packages/api/src/lib.rs` (добавить `pub mod application;`)
- Test: юнит-тесты в `packages/api/src/infrastructure/sqlite.rs` (mod tests — расширить)

**Interfaces:**
- Consumes: `infrastructure::sqlite::connect` (Task 1), `domain::scene::extract_scene_meta` (Task 2).
- Produces: `application::repository::{AnnotationRepository, RepositoryError}`; `infrastructure::sqlite::SqliteAnnotationRepository` (реализует трейт). Используется в Task 4 (handlers/AppState) и Task 6 (импорт).

- [ ] **Step 1: Создать `packages/api/src/application/mod.rs`**

```rust
pub mod repository;
```

- [ ] **Step 2: Создать `packages/api/src/application/repository.rs`**

```rust
pub use async_trait::async_trait;
use serde_json::Value;

/// Ошибки хранилища аннотаций.
#[derive(Debug, thiserror::Error)]
pub enum RepositoryError {
    #[error("Отсутствует scene.sourcePointCloud.relativePath")]
    MissingSceneId,
    #[error("Аннотации для сцены не найдены")]
    NotFound,
    #[error("Не удалось сериализовать JSON аннотаций: {0}")]
    Serialize(serde_json::Error),
    #[error("Не удалось десериализовать JSON аннотаций: {0}")]
    Deserialize(serde_json::Error),
    #[error("Ошибка файловой системы: {0}")]
    Io(#[from] std::io::Error),
    #[error("Ошибка базы данных: {0}")]
    Database(#[from] sqlx::Error),
    #[error("Не удалось применить миграции: {0}")]
    Migrate(#[from] sqlx::migrate::MigrateError),
}

/// Порт хранилища аннотаций (спека: задел под PostgreSQL в M10).
#[async_trait]
pub trait AnnotationRepository: Send + Sync {
    /// Сохраняет документ: upsert сцены + upsert документа с инкрементом revision.
    async fn save(&self, document: &Value) -> Result<Value, RepositoryError>;
    /// Загружает документ по ключу сцены (`scene.sourcePointCloud.relativePath`).
    async fn load(&self, scene_key: &str) -> Result<Value, RepositoryError>;
}
```

- [ ] **Step 3: В `packages/api/src/lib.rs` добавить модуль application**

```rust
pub mod api;
pub mod application;
pub mod domain;
pub mod infrastructure;
pub mod storage;
```

- [ ] **Step 4: Переписать `packages/api/src/infrastructure/sqlite.rs`**

Полное новое содержимое (определение `RepositoryError` отсюда убираем — импортируем; добавляем репозиторий и тесты):

```rust
use std::str::FromStr;

use chrono::Utc;
use serde_json::Value;
use sqlx::{
    SqlitePool,
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions},
};

use crate::application::repository::{AnnotationRepository, RepositoryError, async_trait};
use crate::domain::scene::extract_scene_meta;

/// Открывает (при необходимости создаёт) SQLite-пул и применяет миграции.
/// WAL + foreign_keys — см. спеку 2026-10-09-sqlite-storage-design.md.
pub async fn connect(database_url: &str) -> Result<SqlitePool, RepositoryError> {
    let options = SqliteConnectOptions::from_str(database_url)?
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .foreign_keys(true);

    let pool = SqlitePoolOptions::new()
        .max_connections(5)
        .connect_with(options)
        .await?;

    sqlx::migrate!("./migrations").run(&pool).await?;

    Ok(pool)
}

/// SQLite-реализация `AnnotationRepository` (sqlx, runtime-запросы).
#[derive(Clone, Debug)]
pub struct SqliteAnnotationRepository {
    pool: SqlitePool,
}

impl SqliteAnnotationRepository {
    /// Подключается к БД по URL (`sqlite:./storage/pca.db`), применяет миграции.
    pub async fn connect(database_url: &str) -> Result<Self, RepositoryError> {
        Ok(Self {
            pool: connect(database_url).await?,
        })
    }
}

#[async_trait]
impl AnnotationRepository for SqliteAnnotationRepository {
    async fn save(&self, document: &Value) -> Result<Value, RepositoryError> {
        let meta = extract_scene_meta(document).ok_or(RepositoryError::MissingSceneId)?;
        let document_json = serde_json::to_string(document).map_err(RepositoryError::Serialize)?;
        let now = Utc::now().to_rfc3339();

        let mut tx = self.pool.begin().await?;

        sqlx::query(
            "INSERT INTO scenes (scene_key, file_name, format, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?4)
             ON CONFLICT(scene_key) DO UPDATE SET
                 file_name = excluded.file_name,
                 format = excluded.format,
                 updated_at = excluded.updated_at",
        )
        .bind(&meta.scene_key)
        .bind(&meta.file_name)
        .bind(&meta.format)
        .bind(&now)
        .execute(&mut *tx)
        .await?;

        let scene_id: i64 = sqlx::query_scalar("SELECT id FROM scenes WHERE scene_key = ?1")
            .bind(&meta.scene_key)
            .fetch_one(&mut *tx)
            .await?;

        sqlx::query(
            "INSERT INTO annotation_documents (scene_id, document, revision, updated_at)
             VALUES (?1, ?2, 1, ?3)
             ON CONFLICT(scene_id) DO UPDATE SET
                 document = excluded.document,
                 revision = annotation_documents.revision + 1,
                 updated_at = excluded.updated_at",
        )
        .bind(scene_id)
        .bind(&document_json)
        .bind(&now)
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;

        Ok(document.clone())
    }

    async fn load(&self, scene_key: &str) -> Result<Value, RepositoryError> {
        let row: Option<(String,)> = sqlx::query_as(
            "SELECT d.document
             FROM annotation_documents d
             JOIN scenes s ON s.id = d.scene_id
             WHERE s.scene_key = ?1",
        )
        .bind(scene_key)
        .fetch_optional(&self.pool)
        .await?;

        let (document_json,) = row.ok_or(RepositoryError::NotFound)?;

        serde_json::from_str(&document_json).map_err(RepositoryError::Deserialize)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use serde_json::json;

    fn sample_document(relative_path: &str) -> Value {
        json!({
            "formatVersion": "1.0.0",
            "scene": {
                "id": relative_path,
                "name": relative_path,
                "sourcePointCloud": {
                    "relativePath": relative_path,
                    "format": "pcd"
                },
                "metadata": { "lengthUnit": "m", "upAxis": "z" }
            },
            "objects": []
        })
    }

    async fn test_repo(dir: &tempfile::TempDir) -> SqliteAnnotationRepository {
        let url = format!("sqlite:{}", dir.path().join("test.db").display());
        SqliteAnnotationRepository::connect(&url).await.expect("connect")
    }

    #[tokio::test]
    async fn connect_creates_schema() {
        let dir = tempfile::tempdir().expect("tempdir");
        let url = format!("sqlite:{}", dir.path().join("test.db").display());

        let pool = connect(&url).await.expect("connect");

        let scenes: (i64,) = sqlx::query_as(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'scenes'",
        )
        .fetch_one(&pool)
        .await
        .expect("query scenes");
        let documents: (i64,) = sqlx::query_as(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'annotation_documents'",
        )
        .fetch_one(&pool)
        .await
        .expect("query documents");

        assert_eq!(scenes.0, 1, "таблица scenes должна существовать");
        assert_eq!(documents.0, 1, "таблица annotation_documents должна существовать");

        connect(&url).await.expect("reconnect (миграции идемпотентны)");
    }

    #[tokio::test]
    async fn save_then_load_roundtrip() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;
        let document = sample_document("scene-a.pcd");

        let saved = repo.save(&document).await.expect("save");
        assert_eq!(saved, document);

        let loaded = repo.load("scene-a.pcd").await.expect("load");
        assert_eq!(loaded, document);
    }

    #[tokio::test]
    async fn save_twice_increments_revision() {
        let dir = tempfile::tempdir().expect("tempdir");
        let url = format!("sqlite:{}", dir.path().join("test.db").display());
        let repo = SqliteAnnotationRepository::connect(&url).await.expect("connect");

        repo.save(&sample_document("scene-a.pcd")).await.expect("save 1");
        repo.save(&sample_document("scene-a.pcd")).await.expect("save 2");

        let pool = connect(&url).await.expect("pool");
        let (revision,): (i64,) =
            sqlx::query_as("SELECT revision FROM annotation_documents")
                .fetch_one(&pool)
                .await
                .expect("select revision");

        assert_eq!(revision, 2, "каждый save инкрементирует revision");
    }

    #[tokio::test]
    async fn load_unknown_scene_returns_not_found() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        let error = repo.load("missing.pcd").await.expect_err("must fail");

        assert!(matches!(error, RepositoryError::NotFound));
    }

    #[tokio::test]
    async fn save_without_scene_key_returns_missing_scene_id() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;
        let broken = json!({ "scene": { "sourcePointCloud": { "format": "pcd" } } });

        let error = repo.save(&broken).await.expect_err("must fail");

        assert!(matches!(error, RepositoryError::MissingSceneId));
    }
}
```

- [ ] **Step 5: Прогнать тесты**

Run: `cargo test -p pca-api`
Expected: PASS (все: sqlite repo, domain, старые integration — они пока на файловом storage, код которого ещё жив)

- [ ] **Step 6: Проверки и коммит**

Run: `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`

```bash
git add packages/api/src/application packages/api/src/infrastructure packages/api/src/lib.rs
git commit -m "#42 Add AnnotationRepository trait with SQLite implementation"
```

---

### Task 4: Переподключение API на репозиторий, удаление файлового storage

**Files:**
- Modify: `packages/api/src/lib.rs` (AppState + async build_app, удалить `pub mod storage;`)
- Modify: `packages/api/src/api/errors.rs` (`From<RepositoryError>` вместо `From<AnnotationStoreError>`)
- Modify: `packages/api/src/api/handlers/annotations.rs` (вызовы через `state.repo`)
- Delete: `packages/api/src/storage/` (`mod.rs`, `annotation_store.rs`)
- Modify: `packages/api/Cargo.toml` (удалить `percent-encoding`; добавить `async-trait` в dev-dependencies)
- Test: `packages/api/tests/annotations_api.rs` (async build_app с tempfile SQLite; тест 500 — на stub-репозитории; новый тест инкремента revision через HTTP)

**Interfaces:**
- Consumes: `AnnotationRepository`, `RepositoryError`, `SqliteAnnotationRepository` (Task 3).
- Produces: `pca_api::build_app(database_url: &str) -> Result<Router, RepositoryError>` (async) и `pca_api::api::router(AppState)` — используются в main.rs (Task 5) и тестах.

- [ ] **Step 1: Обновить `packages/api/Cargo.toml`**

Удалить строку `percent-encoding = "2"` из `[dependencies]`.
В `[dev-dependencies]` добавить:

```toml
async-trait = "0.1"
```

- [ ] **Step 2: Новое содержимое `packages/api/src/lib.rs`**

```rust
pub mod api;
pub mod application;
pub mod domain;
pub mod infrastructure;

use std::sync::Arc;

use axum::Router;

use application::repository::{AnnotationRepository, RepositoryError};
use infrastructure::sqlite::SqliteAnnotationRepository;

#[derive(Clone)]
pub struct AppState {
    pub repo: Arc<dyn AnnotationRepository>,
}

/// Собирает приложение: подключается к SQLite по `database_url`, применяет миграции.
pub async fn build_app(database_url: &str) -> Result<Router, RepositoryError> {
    let repo = SqliteAnnotationRepository::connect(database_url).await?;
    let state = AppState {
        repo: Arc::new(repo),
    };

    Ok(api::router(state))
}
```

- [ ] **Step 3: `packages/api/src/api/errors.rs` — заменить From-impl**

Заменить `use crate::storage::annotation_store::AnnotationStoreError;` на:

```rust
use crate::application::repository::RepositoryError;
```

И заменить весь `impl From<AnnotationStoreError> for ApiError { ... }` на:

```rust
impl From<RepositoryError> for ApiError {
    fn from(value: RepositoryError) -> Self {
        match value {
            RepositoryError::MissingSceneId => {
                Self::BadRequest("Отсутствует scene.sourcePointCloud.relativePath".to_string())
            }
            RepositoryError::NotFound => {
                Self::NotFound("Аннотации для сцены не найдены".to_string())
            }
            other => {
                error!(error = %other, "Ошибка хранилища аннотаций");
                Self::Internal
            }
        }
    }
}
```

- [ ] **Step 4: Новое содержимое `packages/api/src/api/handlers/annotations.rs`**

```rust
use axum::{
    Json,
    extract::rejection::JsonRejection,
    extract::{Path, State},
};
use serde_json::Value;

use crate::{AppState, api::errors::ApiError};

pub async fn save_annotations(
    State(state): State<AppState>,
    document: Result<Json<Value>, JsonRejection>,
) -> Result<Json<Value>, ApiError> {
    let Json(document) = document.map_err(ApiError::from)?;
    let saved = state.repo.save(&document).await?;

    Ok(Json(saved))
}

pub async fn get_annotations(
    State(state): State<AppState>,
    Path(scene_id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let loaded = state.repo.load(&scene_id).await?;

    Ok(Json(loaded))
}
```

- [ ] **Step 5: Удалить файловое хранилище**

```bash
rm -r packages/api/src/storage
```

- [ ] **Step 6: Обновить `packages/api/tests/annotations_api.rs`**

Изменения по существу:

1. Хелпер для app поверх tempfile SQLite (вставить после `use`-блока):

```rust
async fn test_app(dir: &tempfile::TempDir) -> axum::Router {
    let url = format!("sqlite:{}", dir.path().join("test.db").display());
    pca_api::build_app(&url).await.expect("build app")
}
```

2. Во всех тестах заменить `let app = build_app(dir.path().to_path_buf());` на `let app = test_app(&dir).await;` (импорт `use pca_api::build_app;` убрать).
3. Тест `post_internal_error_returns_stable_message` переписать на stub-репозитории (старое «занятое имя файла» не работает с SQLite):

```rust
#[tokio::test]
async fn post_internal_error_returns_stable_message() {
    struct FailingRepository;

    #[async_trait::async_trait]
    impl pca_api::application::repository::AnnotationRepository for FailingRepository {
        async fn save(
            &self,
            _document: &Value,
        ) -> Result<Value, pca_api::application::repository::RepositoryError> {
            Err(pca_api::application::repository::RepositoryError::Serialize(
                serde_json::from_str::<i32>("\"строка вместо числа\"").unwrap_err(),
            ))
        }

        async fn load(
            &self,
            _scene_key: &str,
        ) -> Result<Value, pca_api::application::repository::RepositoryError> {
            unreachable!("в этом тесте вызывается только save")
        }
    }

    let state = pca_api::AppState {
        repo: std::sync::Arc::new(FailingRepository),
    };
    let app = pca_api::api::router(state);
    let payload = sample_document("scene-a.pcd");

    let response = app
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .body(Body::from(payload.to_string()))
                .expect("request"),
        )
        .await
        .expect("response");

    let status = response.status();
    let body = response_body_text(response).await;

    assert_eq!(
        status,
        StatusCode::INTERNAL_SERVER_ERROR,
        "expected internal storage failure to return 500, got {status} with body: {body}"
    );
    assert_json_body(
        &body,
        &json!({
            "error": "Внутренняя ошибка сервера",
        }),
        "POST /api/annotations should hide internal failure details",
    );
    assert!(
        !body.contains("строка вместо числа"),
        "response body should not leak internal error details: {body}"
    );
}
```

4. Удалить `use std::fs;` (больше не нужен) и `tempdir`-хелпер для «occupied».
5. Добавить новый тест инкремента revision через HTTP:

```rust
#[tokio::test]
async fn post_twice_increments_revision() {
    let dir = tempdir().expect("tempdir");
    let database_url = format!("sqlite:{}", dir.path().join("test.db").display());
    let app = pca_api::build_app(&database_url).await.expect("build app");
    let payload = sample_document("scene-a.pcd");

    for attempt in 1..=2 {
        let response = app
            .clone()
            .oneshot(
                Request::post("/api/annotations")
                    .header("content-type", "application/json")
                    .body(Body::from(payload.to_string()))
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(
            response.status(),
            StatusCode::OK,
            "attempt {attempt}: expected POST to succeed"
        );
    }

    let pool = sqlx::SqlitePool::connect(&database_url)
        .await
        .expect("connect pool");
    let (revision,): (i64,) = sqlx::query_as("SELECT revision FROM annotation_documents")
        .fetch_one(&pool)
        .await
        .expect("select revision");

    assert_eq!(revision, 2, "каждый POST инкрементирует revision");
}
```

6. В `[dev-dependencies]` `packages/api/Cargo.toml` добавить `sqlx` с теми же features (нужен в тесте выше):

```toml
sqlx = { version = "0.8", features = ["runtime-tokio-rustls", "sqlite"] }
```

- [ ] **Step 7: Прогнать тесты**

Run: `cargo test -p pca-api`
Expected: PASS (unit + integration, включая revision-тест)

- [ ] **Step 8: Проверки и коммит**

Run: `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`

```bash
git add -A packages/api Cargo.toml Cargo.lock
git commit -m "#42 Wire API handlers to AnnotationRepository, drop file storage"
```

---

### Task 5: main.rs — DATABASE_URL вместо STORAGE_PATH

**Files:**
- Modify: `packages/api/src/main.rs`
- Test: ручная проверка запуска (шаг 3) + существующие integration-тесты зелёные

**Interfaces:**
- Consumes: `build_app(database_url: &str)` (Task 4).

- [ ] **Step 1: Новое содержимое `packages/api/src/main.rs`**

```rust
use std::{env, net::SocketAddr, path::Path};

use pca_api::build_app;

const DEFAULT_DATABASE_URL: &str = "sqlite:./storage/pca.db";

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt::init();

    let database_url = env::var("DATABASE_URL").unwrap_or_else(|_| DEFAULT_DATABASE_URL.to_string());

    // sqlx не создаёт каталоги — создаём родителя файла БД сами.
    if let Some(parent) = database_url
        .strip_prefix("sqlite:")
        .and_then(|path| Path::new(path).parent())
        .filter(|parent| !parent.as_os_str().is_empty())
    {
        tokio::fs::create_dir_all(parent).await?;
    }

    let port = env::var("PORT")
        .ok()
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(8080);

    let app = build_app(&database_url).await?;
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port))).await?;
    axum::serve(listener, app).await?;

    Ok(())
}
```

- [ ] **Step 2: Прогнать проверки**

Run: `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: зелёное

- [ ] **Step 3: Ручная проверка запуска (smoke)**

```bash
rm -rf /tmp/pca-smoke && cd packages/api && DATABASE_URL=sqlite:/tmp/pca-smoke/pca.db cargo run & sleep 5
curl -s -X POST http://localhost:8080/api/annotations -H 'content-type: application/json' \
  -d '{"formatVersion":"1.0.0","scene":{"id":"s.pcd","name":"s.pcd","sourcePointCloud":{"relativePath":"s.pcd","format":"pcd"},"metadata":{"lengthUnit":"m","upAxis":"z"}},"objects":[]}'
curl -s http://localhost:8080/api/annotations/s.pcd
kill %1
```

Expected: POST и GET возвращают JSON документа; файл `/tmp/pca-smoke/pca.db` существует. Завершить процесс сервера (kill), ничего не оставлять в фоне.

- [ ] **Step 4: Коммит**

```bash
git add packages/api/src/main.rs
git commit -m "#42 Switch server env from STORAGE_PATH to DATABASE_URL"
```

---

### Task 6: Бинарник import-storage

**Files:**
- Create: `packages/api/src/infrastructure/import.rs` (логика, тестируемая)
- Modify: `packages/api/src/infrastructure/mod.rs` (+ `pub mod import;`)
- Create: `packages/api/src/bin/import-storage.rs` (тонкая обёртка: аргументы, отчёт, exit code)
- Test: `packages/api/tests/import_storage.rs` + регистрация в `packages/api/Cargo.toml` ([[test]])

**Interfaces:**
- Consumes: `AnnotationRepository`, `SqliteAnnotationRepository`, `extract_scene_meta` (Tasks 2–3).
- Produces: `infrastructure::import::{ImportReport, import_storage_dir}`; бинарь `import-storage`.

- [ ] **Step 1: `packages/api/src/infrastructure/mod.rs`**

```rust
pub mod import;
pub mod sqlite;
```

- [ ] **Step 2: Создать `packages/api/src/infrastructure/import.rs`**

```rust
use std::path::{Path, PathBuf};

use serde_json::Value;

use crate::application::repository::{AnnotationRepository, RepositoryError};

/// Итог импорта файлового хранилища в SQLite.
#[derive(Debug, Default)]
pub struct ImportReport {
    pub imported: usize,
    /// (файл, причина пропуска).
    pub skipped: Vec<(PathBuf, String)>,
}

/// Импортирует `{dir}/annotations/*.json` в репозиторий.
/// Ключ сцены и метаданные берутся из самого документа (имя файла не декодируется).
/// Повторный запуск не создаёт дублей (upsert), но инкрементирует revision.
pub async fn import_storage_dir(
    repo: &dyn AnnotationRepository,
    dir: &Path,
) -> Result<ImportReport, RepositoryError> {
    let annotations_dir = dir.join("annotations");
    let mut entries = tokio::fs::read_dir(&annotations_dir).await?;

    let mut report = ImportReport::default();
    while let Some(entry) = entries.next_entry().await? {
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("json") {
            continue;
        }

        match import_file(repo, &path).await {
            Ok(()) => report.imported += 1,
            Err(reason) => report.skipped.push((path, reason)),
        }
    }

    Ok(report)
}

async fn import_file(repo: &dyn AnnotationRepository, path: &Path) -> Result<(), String> {
    let bytes = tokio::fs::read(path)
        .await
        .map_err(|error| format!("не удалось прочитать файл: {error}"))?;
    let document: Value =
        serde_json::from_slice(&bytes).map_err(|error| format!("невалидный JSON: {error}"))?;

    repo.save(&document)
        .await
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use crate::infrastructure::sqlite::SqliteAnnotationRepository;
    use serde_json::json;

    fn sample_document(relative_path: &str) -> Value {
        json!({
            "formatVersion": "1.0.0",
            "scene": {
                "id": relative_path,
                "name": relative_path,
                "sourcePointCloud": { "relativePath": relative_path, "format": "pcd" },
                "metadata": { "lengthUnit": "m", "upAxis": "z" }
            },
            "objects": []
        })
    }

    #[tokio::test]
    async fn imports_valid_files_and_reports_skipped() {
        let storage = tempfile::tempdir().expect("storage tempdir");
        let annotations = storage.path().join("annotations");
        tokio::fs::create_dir_all(&annotations).await.expect("mkdir");

        let document = sample_document("scene-a.pcd");
        tokio::fs::write(
            annotations.join("scene-a.pcd.json"),
            document.to_string(),
        )
        .await
        .expect("write valid");
        tokio::fs::write(annotations.join("broken.json"), "{ не json")
            .await
            .expect("write broken");
        tokio::fs::write(annotations.join("ignored.txt"), "не json-файл")
            .await
            .expect("write non-json");

        let db = tempfile::tempdir().expect("db tempdir");
        let url = format!("sqlite:{}", db.path().join("imported.db").display());
        let repo = SqliteAnnotationRepository::connect(&url).await.expect("connect");

        let report = import_storage_dir(&repo, storage.path())
            .await
            .expect("import");

        assert_eq!(report.imported, 1, "один валидный файл импортирован");
        assert_eq!(report.skipped.len(), 1, "один битый файл пропущен");
        assert!(
            report.skipped[0].0.ends_with("broken.json"),
            "пропущен именно broken.json: {:?}",
            report.skipped
        );

        let loaded = repo.load("scene-a.pcd").await.expect("load");
        assert_eq!(loaded, document);
    }
}
```

- [ ] **Step 3: Создать `packages/api/src/bin/import-storage.rs`**

```rust
use std::{env, path::PathBuf, process::ExitCode};

use pca_api::infrastructure::{import::import_storage_dir, sqlite::SqliteAnnotationRepository};

const DEFAULT_DATABASE_URL: &str = "sqlite:./storage/pca.db";

fn parse_args() -> Result<(PathBuf, String), String> {
    let mut storage_path = PathBuf::from("./storage");
    let mut database_url = DEFAULT_DATABASE_URL.to_string();

    let mut args = env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--storage-path" => {
                let value = args.next().ok_or("--storage-path требует значение")?;
                storage_path = PathBuf::from(value);
            }
            "--database-url" => {
                let value = args.next().ok_or("--database-url требует значение")?;
                database_url = value;
            }
            other => return Err(format!("неизвестный аргумент: {other}")),
        }
    }

    Ok((storage_path, database_url))
}

/// Одноразовый импорт файлового хранилища аннотаций в SQLite (issue #42).
#[tokio::main]
async fn main() -> ExitCode {
    let (storage_path, database_url) = match parse_args() {
        Ok(parsed) => parsed,
        Err(error) => {
            eprintln!("Ошибка аргументов: {error}");
            eprintln!(
                "Использование: import-storage [--storage-path ./storage] [--database-url {DEFAULT_DATABASE_URL}]"
            );
            return ExitCode::from(2);
        }
    };

    let repo = match SqliteAnnotationRepository::connect(&database_url).await {
        Ok(repo) => repo,
        Err(error) => {
            eprintln!("Не удалось подключиться к базе данных: {error}");
            return ExitCode::FAILURE;
        }
    };

    match import_storage_dir(&repo, &storage_path).await {
        Ok(report) => {
            println!(
                "Импортировано: {}, пропущено: {}",
                report.imported,
                report.skipped.len()
            );
            for (path, reason) in &report.skipped {
                println!("  пропущен {}: {reason}", path.display());
            }
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("Не удалось импортировать хранилище: {error}");
            ExitCode::FAILURE
        }
    }
}
```

- [ ] **Step 4: Зарегистрировать integration-тест в `packages/api/Cargo.toml`**

После существующего `[[test]]` блока добавить:

```toml
[[test]]
name = "import_storage"
path = "tests/import_storage.rs"
```

И создать `packages/api/tests/import_storage.rs`:

```rust
// Интеграционный тест импорта: unwrap/expect допустимы.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use pca_api::infrastructure::{import::import_storage_dir, sqlite::SqliteAnnotationRepository};
use serde_json::{Value, json};

fn sample_document(relative_path: &str) -> Value {
    json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": relative_path,
            "name": relative_path,
            "sourcePointCloud": { "relativePath": relative_path, "format": "pcd" },
            "metadata": { "lengthUnit": "m", "upAxis": "z" }
        },
        "objects": []
    })
}

#[tokio::test]
async fn import_is_repeatable_without_duplicates() {
    let storage = tempfile::tempdir().expect("storage tempdir");
    let annotations = storage.path().join("annotations");
    std::fs::create_dir_all(&annotations).expect("mkdir");
    let document = sample_document("scenes/scene-a.pcd");
    std::fs::write(
        annotations.join("scenes%2Fscene-a.pcd.json"),
        document.to_string(),
    )
    .expect("write fixture");

    let db = tempfile::tempdir().expect("db tempdir");
    let url = format!("sqlite:{}", db.path().join("pca.db").display());
    let repo = SqliteAnnotationRepository::connect(&url).await.expect("connect");

    let first = import_storage_dir(&repo, storage.path()).await.expect("import 1");
    let second = import_storage_dir(&repo, storage.path()).await.expect("import 2");

    assert_eq!(first.imported, 1);
    assert_eq!(second.imported, 1, "повторный импорт — upsert, не ошибка");
    assert!(second.skipped.is_empty());

    let loaded = repo.load("scenes/scene-a.pcd").await.expect("load");
    assert_eq!(loaded, document, "scene_key взят из документа, не из имени файла");
}
```

- [ ] **Step 5: Прогнать тесты и проверки**

Run: `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: зелёное

- [ ] **Step 6: Ручная проверка бинарника**

```bash
rm -rf /tmp/pca-import-smoke && mkdir -p /tmp/pca-import-smoke/annotations
cp examples/annotation-v1.json /tmp/pca-import-smoke/annotations/scene.json
cd packages/api && cargo run --bin import-storage -- \
  --storage-path /tmp/pca-import-smoke --database-url sqlite:/tmp/pca-import-smoke/pca.db
```

Expected: вывод `Импортировано: 1, пропущено: 0` (если `examples/annotation-v1.json` содержит валидный `relativePath`; иначе — осмысленный skip с причиной). Если примера нет/невалиден — сгенерировать JSON из `sample_document` выше.

- [ ] **Step 7: Коммит**

```bash
git add packages/api/src/infrastructure/import.rs packages/api/src/infrastructure/mod.rs packages/api/src/bin packages/api/tests/import_storage.rs packages/api/Cargo.toml
git commit -m "#42 Add import-storage binary for legacy JSON storage migration"
```

---

### Task 7: Docker, ADR-009, документация, финальные проверки и PR

**Files:**
- Modify: `docker/api.Dockerfile`
- Modify: `compose.yaml`
- Modify: `docs/adr.md` (добавить ADR-009 в конец)
- Modify: `AGENTS.md` (строка packages/api + секция Env)
- Modify: `packages/api/AGENTS.md` (структура, env, команда импорта)
- Modify: `README.md` (env-таблица, docker-команды, абзац про хранение)

- [ ] **Step 1: `docker/api.Dockerfile`** — заменить

```dockerfile
ENV STORAGE_PATH=/data/storage \
    PORT=8080
```

на:

```dockerfile
ENV DATABASE_URL=sqlite:///data/storage/pca.db \
    PORT=8080
```

- [ ] **Step 2: `compose.yaml`** — в сервисе `api` заменить

```yaml
    environment:
      STORAGE_PATH: /data/storage
      PORT: 8080
```

на:

```yaml
    environment:
      DATABASE_URL: sqlite:///data/storage/pca.db
      PORT: 8080
```

(volume `./storage:/data/storage` остаётся — теперь там файл БД.)

- [ ] **Step 3: ADR-009 — дописать в конец `docs/adr.md`**

```markdown
---

## ADR-009: Хранилище аннотаций — SQLite (sqlx) вместо JSON-файлов

**Status:** Accepted  
**Date:** 2026-10-09  

### Context

Файловое хранилище `{STORAGE_PATH}/annotations/*.json` не масштабируется: реестр сцен
(issue #43), история ревизий (#45), конкурентность. Нужна транзакционная запись и запросы
по метаданным. MVP — single-user, self-hosted; multi-user — не раньше M10.

### Decision

SQLite через sqlx 0.8 (runtime-запросы, миграции `sqlx::migrate!()`, WAL, foreign_keys).
Схема: `scenes` (scene_key UNIQUE = relativePath, метаданные) + `annotation_documents`
(document TEXT — JSON схемы v1, счётчик revision). Хранилище за трейтом
`AnnotationRepository` (domain/application/infrastructure, без CQRS).
`DATABASE_URL` заменяет `STORAGE_PATH` (по умолчанию `sqlite:./storage/pca.db`).
Существующие JSON-файлы мигрируются бинарником `import-storage`.
REST-контракт `POST/GET /api/annotations` не меняется.

### Consequences

- ✅ Транзакционный upsert сцены + документа; счётчик revision — задел под #45.
- ✅ Zero-ops: БД — файл, docker compose без дополнительных сервисов.
- ✅ Трейт-абстракция: переход на PostgreSQL в M10 локализован в infrastructure.
- ⚠️ Single-writer SQLite — достаточно для MVP, ограничение для multi-user (M10).
- ⚠️ Старые JSON-файлы не подхватываются автоматически — нужен запуск `import-storage`.
```

- [ ] **Step 4: Корневой `AGENTS.md`**

Строку про packages/api заменить на:

```markdown
- **packages/api** (`pca-api`) — axum 0.8 + sqlx (SQLite). `POST /api/annotations`, `GET /api/annotations/{scene_id}`; хранилище SQLite (`DATABASE_URL`), миграции в `migrations/`, импорт старых JSON — `cargo run -p pca-api --bin import-storage`. Rust workspace, к pnpm не подключён — запуск через `cargo run`. Подробности: `packages/api/AGENTS.md`.
```

Секцию Env:

```markdown
- Backend: `DATABASE_URL` (по умолчанию `sqlite:./storage/pca.db`), `PORT` (8080).
```

И в roadmap-таблице M6 пометить: в таблице «Roadmap (НЕ реализовано)» строку M6 уточнить — «M6 частично: хранилище SQLite (#42) сделано; реестр сцен (#43), валидация (#44), ревизии (#45) — нет». Секцию «Не реализовано сейчас: БД (сейчас — файлы JSON)…» поправить: убрать «БД (сейчас — файлы JSON)», остальное оставить.

- [ ] **Step 5: `packages/api/AGENTS.md`**

Обновить секции (точные замены):

Заголовок стека: `Stack: Rust 2024, axum 0.8, sqlx 0.8 (SQLite), tokio, serde, thiserror 2, tower-http (cors), tracing.`

Run-секция — добавить строку про импорт:

```bash
cargo run -p pca-api --bin import-storage -- --storage-path ./storage  # одноразовый импорт JSON-хранилища в SQLite
```

Секцию «Структура» заменить на:

```
src/
  main.rs               # env: DATABASE_URL (sqlite:./storage/pca.db), PORT (8080)
  lib.rs                # AppState { repo: Arc<dyn AnnotationRepository> }, async build_app(database_url)
  domain/               # scene.rs: SceneMeta, extract_scene_meta
  application/          # repository.rs: трейт AnnotationRepository, RepositoryError
  infrastructure/       # sqlite.rs (SqliteAnnotationRepository), import.rs (import_storage_dir)
  api/                  # router + CORS, errors (ApiError), handlers/annotations.rs
  bin/import-storage.rs # одноразовый импорт {STORAGE_PATH}/annotations/*.json
migrations/             # sqlx-миграции (0001_init.sql), применяются при старте
```

Секция Style: заменить строку про `DATABASE_URL`/`HF_TOKEN` на:
`- `DATABASE_URL` — строка подключения SQLite; `HF_TOKEN` не используется (HuggingFace-клиента нет; cargo watch не установлен). Runtime-запросы sqlx (без `query!`-макросов и `.sqlx/`-кэша).`

- [ ] **Step 6: `README.md`**

1. Строку 149 таблицы env заменить на:

```markdown
| `DATABASE_URL` | api | `sqlite:./storage/pca.db` | Строка подключения SQLite (файл БД с аннотациями и сценами) |
```

2. Строку 53 «Аннотации сохраняются в `./storage/annotations`.» заменить на:
«Аннотации и реестр сцен хранятся в SQLite (`./storage/pca.db`). Миграция из старого файлового хранилища: `cargo run -p pca-api --bin import-storage -- --storage-path ./storage`.»

3. Блок docker run (строки 28–31) — volume остаётся (`-v "$(pwd)/storage:/data/storage"`), env в команде, если есть `STORAGE_PATH`, заменить на `DATABASE_URL=sqlite:///data/storage/pca.db`.

- [ ] **Step 7: Полные проверки из корня**

Run:
```bash
corepack pnpm format:check && corepack pnpm lint && corepack pnpm typecheck && corepack pnpm test && corepack pnpm -F web test:e2e && cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```
Expected: всё зелёное (веб не затронут, но проверяем по регламенту)

- [ ] **Step 8: Коммит, push, PR**

```bash
git add docker/api.Dockerfile compose.yaml docs/adr.md AGENTS.md packages/api/AGENTS.md README.md docs/superpowers/plans/2026-10-09-sqlite-storage.md
git commit -m "#42 Update docker env, add ADR-009, refresh docs for SQLite storage"
git push -u origin 42-sqlite-storage
```

PR через `gh pr create` с «Closes #42», телом по шаблону `.github/PULL_REQUEST_TEMPLATE.md`
(что сделано / чек-лист проверок / заметки). Дождаться зелёного CI (`gh pr checks --watch`),
сообщить пользователю, мерж — по его команде.

---

## Self-review плана (проведён автором)

- Спека покрыта: sqlx A-вариант (Task 1), обе таблицы (Task 1), трейт (Task 3), контракт и ошибки (Task 4), DATABASE_URL (Task 5), import-storage (Task 6), ADR/docker/docs (Task 7). Не-цели (#43/#44/#45) не реализуются.
- Типы согласованы: `RepositoryError` определён один раз (Task 3, `application::repository`), в Task 1 временно в sqlite.rs с пометкой о переезде — в Task 3 Step 4 файл переписывается целиком, старое определение удаляется.
- `SceneMeta`/`extract_scene_meta` используются в Task 3 и Task 6 с одинаковыми сигнатурами.
- Placeholder'ов нет: весь код приведён полностью.
