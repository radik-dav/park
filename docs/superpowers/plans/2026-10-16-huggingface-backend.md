# HuggingFace Backend (issue #50) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Backend-клиент HuggingFace (search/tree/download), кеш облаков на диске, регистрация сцен с `source='huggingface'` и отдача облака фронту через `GET /api/scenes/{id}/cloud`.

**Architecture:** По слоям api: `infrastructure/huggingface.rs` (трейт `HuggingFaceClient` + reqwest-реализация), `infrastructure/cloud_store.rs` (`CloudStore` — файлы в `{STORAGE_PATH}/clouds/`), `application/huggingface.rs` (`HuggingFaceService` — оркестрация), handlers + маршруты. Спека: `docs/superpowers/specs/2026-10-16-huggingface-backend-design.md`.

**Tech Stack:** Rust 2024, axum 0.8, sqlx 0.8 (SQLite), reqwest 0.12, tower-http 0.6 (`fs` — ServeFile), wiremock 0.6 (dev).

## Global Constraints

- Парсинг облаков — только WASM (здесь не применимо, backend облака не парсит).
- Пользовательские сообщения ошибок — на русском.
- Rust: clippy без warnings (`-D warnings`), `cargo fmt` обязателен.
- `HF_TOKEN` — только на backend; не должен появляться ни в одном ответе API (тест).
- Лимит размера облака: `MAX_CLOUD_FILE_SIZE_BYTES = 512 * 1024 * 1024` (как `MAX_POINT_CLOUD_FILE_SIZE_BYTES` в `@pca/shared`).
- Импортируемые расширения: `.pcd`, `.ply`, `.las`, `.laz`.
- Коммит-месседжи: `#50 <en>`. Проверки отдельными командами: `cargo fmt --all` → `cargo fmt --all --check` → `cargo clippy --workspace --all-targets -- -D warnings` → `cargo test --workspace`.
- Мерж PR — только по команде пользователя.

---

### Task 1 (backend): миграция 0004 + репозиторий сцен с облаком

**Files:**
- Create: `packages/api/migrations/0004_scene_clouds.sql`
- Modify: `packages/api/src/domain/scene.rs` (константа источника)
- Modify: `packages/api/src/application/repository.rs` (3 новых метода, новая сигнатура delete)
- Modify: `packages/api/src/infrastructure/sqlite.rs` (реализации + source из БД + тесты)
- Modify: `packages/api/src/api/handlers/scenes.rs` (игнорировать возврат delete_scene до Task 5)
- Modify: `packages/api/tests/annotations_api.rs` (FailingRepository: стабы новых методов)

**Interfaces:**
- Consumes: существующий трейт `AnnotationRepository`.
- Produces:
  - `pub const SCENE_SOURCE_HUGGINGFACE: &str = "huggingface"` (domain/scene.rs)
  - `AnnotationRepository::save_scene_cloud(&self, scene_key: &str, file_name: &str, format: &str, cloud_path: &str, hf_revision: &str) -> Result<SceneSummary, RepositoryError>`
  - `AnnotationRepository::find_scene_by_key(&self, scene_key: &str) -> Result<Option<SceneSummary>, RepositoryError>`
  - `AnnotationRepository::scene_cloud_path(&self, id: i64) -> Result<Option<String>, RepositoryError>`
  - `AnnotationRepository::delete_scene(&self, id: i64) -> Result<Option<String>, RepositoryError>` (возвращает cloud_path удалённой сцены)

- [x] **Step 1: миграция** — `packages/api/migrations/0004_scene_clouds.sql`:

```sql
-- Источник облака и путь к кешированному файлу (issue #50).
ALTER TABLE scenes ADD COLUMN source TEXT NOT NULL DEFAULT 'local-file';
ALTER TABLE scenes ADD COLUMN cloud_path TEXT;
ALTER TABLE scenes ADD COLUMN hf_revision TEXT;
```

- [x] **Step 2: domain/scene.rs** — после `SCENE_SOURCE_LOCAL_FILE`:

```rust
/// Источник облака: скачанный с HuggingFace файл (кеш на backend).
pub const SCENE_SOURCE_HUGGINGFACE: &str = "huggingface";
```

- [x] **Step 3: repository.rs** — в трейт после `delete_scene`-сигнатуры (её заменить):

```rust
    /// Удаляет сцену и её документ аннотаций (NotFound, если сцены нет).
    /// Возвращает cloud_path удалённой сцены (Some — надо удалить файл кеша).
    async fn delete_scene(&self, id: i64) -> Result<Option<String>, RepositoryError>;
    /// Регистрирует сцену с облаком из HuggingFace (upsert по scene_key).
    async fn save_scene_cloud(
        &self,
        scene_key: &str,
        file_name: &str,
        format: &str,
        cloud_path: &str,
        hf_revision: &str,
    ) -> Result<SceneSummary, RepositoryError>;
    /// Сцена по ключу (None — нет).
    async fn find_scene_by_key(
        &self,
        scene_key: &str,
    ) -> Result<Option<SceneSummary>, RepositoryError>;
    /// Относительный путь кешированного облака сцены (None — облака на сервере нет).
    /// NotFound — сцены нет.
    async fn scene_cloud_path(&self, id: i64) -> Result<Option<String>, RepositoryError>;
```

Старая строка `async fn delete_scene(&self, id: i64) -> Result<(), RepositoryError>;` удаляется.

- [x] **Step 4: sqlite.rs** — реализации.

`list_scenes` — SELECT расширить `s.source` и маппить в SceneSummary:

```rust
    async fn list_scenes(&self) -> Result<Vec<SceneSummary>, RepositoryError> {
        let rows: Vec<(i64, String, String, String, String, i64, String)> = sqlx::query_as(
            "SELECT s.id, s.scene_key, s.file_name, s.format, s.source,
                    COALESCE(d.object_count, 0), s.updated_at
             FROM scenes s
             LEFT JOIN annotation_documents d ON d.scene_id = s.id
             ORDER BY s.updated_at DESC",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(
                |(id, scene_key, file_name, format, source, object_count, updated_at)| {
                    SceneSummary {
                        id,
                        scene_key,
                        file_name,
                        format,
                        source,
                        object_count,
                        updated_at,
                    }
                },
            )
            .collect())
    }
```

`delete_scene` — прочитать cloud_path до удаления и вернуть его:

```rust
    async fn delete_scene(&self, id: i64) -> Result<Option<String>, RepositoryError> {
        let cloud_path: Option<(Option<String>,)> =
            sqlx::query_as("SELECT cloud_path FROM scenes WHERE id = ?1")
                .bind(id)
                .fetch_optional(&self.pool)
                .await?;

        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM annotation_revisions WHERE scene_id = ?1")
            .bind(id)
            .execute(&mut *tx)
            .await?;

        sqlx::query("DELETE FROM annotation_documents WHERE scene_id = ?1")
            .bind(id)
            .execute(&mut *tx)
            .await?;

        let result = sqlx::query("DELETE FROM scenes WHERE id = ?1")
            .bind(id)
            .execute(&mut *tx)
            .await?;

        if result.rows_affected() == 0 {
            tx.rollback().await?;
            return Err(RepositoryError::NotFound);
        }

        tx.commit().await?;
        Ok(cloud_path.and_then(|(path,)| path))
    }
```

Новые методы:

```rust
    async fn save_scene_cloud(
        &self,
        scene_key: &str,
        file_name: &str,
        format: &str,
        cloud_path: &str,
        hf_revision: &str,
    ) -> Result<SceneSummary, RepositoryError> {
        let now = Utc::now().to_rfc3339();

        sqlx::query(
            "INSERT INTO scenes (scene_key, file_name, format, source, cloud_path, hf_revision, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
             ON CONFLICT(scene_key) DO UPDATE SET
                 file_name = excluded.file_name,
                 format = excluded.format,
                 source = excluded.source,
                 cloud_path = excluded.cloud_path,
                 hf_revision = excluded.hf_revision,
                 updated_at = excluded.updated_at",
        )
        .bind(scene_key)
        .bind(file_name)
        .bind(format)
        .bind(SCENE_SOURCE_HUGGINGFACE)
        .bind(cloud_path)
        .bind(hf_revision)
        .bind(&now)
        .execute(&self.pool)
        .await?;

        self.find_scene_by_key(scene_key)
            .await?
            .ok_or(RepositoryError::NotFound)
    }

    async fn find_scene_by_key(
        &self,
        scene_key: &str,
    ) -> Result<Option<SceneSummary>, RepositoryError> {
        let row: Option<(i64, String, String, String, String, i64, String)> = sqlx::query_as(
            "SELECT s.id, s.scene_key, s.file_name, s.format, s.source,
                    COALESCE(d.object_count, 0), s.updated_at
             FROM scenes s
             LEFT JOIN annotation_documents d ON d.scene_id = s.id
             WHERE s.scene_key = ?1",
        )
        .bind(scene_key)
        .fetch_optional(&self.pool)
        .await?;

        Ok(row.map(
            |(id, scene_key, file_name, format, source, object_count, updated_at)| SceneSummary {
                id,
                scene_key,
                file_name,
                format,
                source,
                object_count,
                updated_at,
            },
        ))
    }

    async fn scene_cloud_path(&self, id: i64) -> Result<Option<String>, RepositoryError> {
        let row: Option<(Option<String>,)> =
            sqlx::query_as("SELECT cloud_path FROM scenes WHERE id = ?1")
                .bind(id)
                .fetch_optional(&self.pool)
                .await?;

        row.map(|(path,)| path).ok_or(RepositoryError::NotFound)
    }
```

Импорт в sqlite.rs: убрать `SCENE_SOURCE_LOCAL_FILE` из use (больше не хардкодим), добавить `SCENE_SOURCE_HUGGINGFACE`.

- [x] **Step 5: handlers/scenes.rs** — delete handler под новую сигнатуру (файл кеша удалим в Task 5):

```rust
pub async fn delete_scene(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    state.repo.delete_scene(id).await?;

    Ok(StatusCode::NO_CONTENT)
}
```

(тело не меняется — `?` отбрасывает Ok-значение).

- [x] **Step 6: FailingRepository в tests/annotations_api.rs** — в impl-трейт добавить стабы (сигнатуру delete_scene обновить: возвращает `Result<Option<String>, RepositoryError>` и `unreachable!()`):

```rust
    async fn delete_scene(&self, _id: i64) -> Result<Option<String>, RepositoryError> {
        unreachable!()
    }

    async fn save_scene_cloud(
        &self,
        _scene_key: &str,
        _file_name: &str,
        _format: &str,
        _cloud_path: &str,
        _hf_revision: &str,
    ) -> Result<SceneSummary, RepositoryError> {
        unreachable!()
    }

    async fn find_scene_by_key(
        &self,
        _scene_key: &str,
    ) -> Result<Option<SceneSummary>, RepositoryError> {
        unreachable!()
    }

    async fn scene_cloud_path(&self, _id: i64) -> Result<Option<String>, RepositoryError> {
        unreachable!()
    }
```

(импорт `SceneSummary` в файле теста должен резолвиться через `pca_api::domain::scene::SceneSummary` — проверить/добавить use.)

- [x] **Step 7: тесты sqlite.rs** (в конец `mod tests`):

```rust
    #[tokio::test]
    async fn save_scene_cloud_registers_huggingface_scene() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        let summary = repo
            .save_scene_cloud(
                "huggingface/acme/scans/scene.pcd",
                "scene.pcd",
                "pcd",
                "acme/scans/scene.pcd",
                "abc123",
            )
            .await
            .expect("save cloud scene");

        assert_eq!(summary.source, "huggingface");
        assert_eq!(summary.scene_key, "huggingface/acme/scans/scene.pcd");
        assert_eq!(summary.file_name, "scene.pcd");
        assert_eq!(summary.object_count, 0);

        let listed = repo.list_scenes().await.expect("list");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].source, "huggingface", "source читается из БД");

        let path = repo
            .scene_cloud_path(summary.id)
            .await
            .expect("cloud path");
        assert_eq!(path.as_deref(), Some("acme/scans/scene.pcd"));
    }

    #[tokio::test]
    async fn local_scene_has_no_cloud_path_and_source_local_file() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        repo.save(&sample_document("local.pcd")).await.expect("save");
        let scenes = repo.list_scenes().await.expect("list");

        assert_eq!(scenes[0].source, "local-file");
        assert_eq!(
            repo.scene_cloud_path(scenes[0].id).await.expect("path"),
            None
        );
    }

    #[tokio::test]
    async fn find_scene_by_key_returns_none_for_unknown() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        assert_eq!(
            repo.find_scene_by_key("missing.pcd").await.expect("find"),
            None
        );
    }

    #[tokio::test]
    async fn delete_scene_returns_cloud_path() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        let summary = repo
            .save_scene_cloud("huggingface/a/b/c.laz", "c.laz", "laz", "a/b/c.laz", "rev")
            .await
            .expect("save");

        let deleted_path = repo.delete_scene(summary.id).await.expect("delete");

        assert_eq!(deleted_path.as_deref(), Some("a/b/c.laz"));
        assert!(repo.list_scenes().await.expect("list").is_empty());
    }
```

- [x] **Step 8: проверки (отдельными командами)**

Run: `cargo fmt --all`
Run: `cargo fmt --all --check`
Run: `cargo clippy --workspace --all-targets -- -D warnings`
Run: `cargo test --workspace`
Expected: все зелёные (4 новых теста).

- [x] **Step 9: коммит**

```bash
git add packages/api/migrations/0004_scene_clouds.sql packages/api/src/domain/scene.rs packages/api/src/application/repository.rs packages/api/src/infrastructure/sqlite.rs packages/api/src/api/handlers/scenes.rs packages/api/tests/annotations_api.rs
git commit -m "#50 Add scene cloud columns and repository methods"
```

---

### Task 2 (backend): CloudStore — файловый кеш облаков

**Files:**
- Create: `packages/api/src/infrastructure/cloud_store.rs`
- Modify: `packages/api/src/infrastructure/mod.rs` (`pub mod cloud_store;`)

**Interfaces:**
- Consumes: `RepositoryError` (repository.rs).
- Produces:
  - `pub struct CloudStore { root: PathBuf }`, `CloudStore::new(root: PathBuf) -> Self`, `CloudStore::root(&self) -> &Path`
  - `CloudStore::huggingface_path(owner: &str, dataset: &str, path: &str) -> Option<PathBuf>` (санитизация, None — небезопасный путь)
  - `CloudStore::absolute(&self, relative: &Path) -> PathBuf`
  - `CloudStore::write(&self, relative: &Path, bytes: &[u8]) -> Result<(), RepositoryError>`
  - `CloudStore::exists(&self, relative: &Path) -> bool` (async)
  - `CloudStore::delete(&self, relative: &Path) -> Result<(), RepositoryError>` (async; отсутствующий файл — Ok)

- [x] **Step 1: `infrastructure/cloud_store.rs`**

```rust
use std::path::{Component, Path, PathBuf};

use crate::application::repository::RepositoryError;

/// Файловый кеш скачанных облаков точек (шов под LOD-тайлы: раскладка
/// зеркалит источник, каталоги не изменятся).
#[derive(Clone, Debug)]
pub struct CloudStore {
    root: PathBuf,
}

impl CloudStore {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Относительный путь облака HF внутри кеша: `{owner}/{dataset}/{path}`.
    /// None — небезопасные сегменты (пустые, `..`, разделители в owner/dataset,
    /// абсолютный path).
    pub fn huggingface_path(owner: &str, dataset: &str, path: &str) -> Option<PathBuf> {
        let mut relative = PathBuf::new();
        for segment in [owner, dataset] {
            if segment.is_empty() || segment == "." || segment == ".." || segment.contains(['/', '\\']) {
                return None;
            }
            relative.push(segment);
        }

        let file_path = Path::new(path);
        if file_path.is_absolute() {
            return None;
        }
        for component in file_path.components() {
            match component {
                Component::Normal(part) => relative.push(part),
                _ => return None,
            }
        }

        Some(relative)
    }

    pub fn absolute(&self, relative: &Path) -> PathBuf {
        self.root.join(relative)
    }

    pub async fn write(&self, relative: &Path, bytes: &[u8]) -> Result<(), RepositoryError> {
        let absolute = self.absolute(relative);
        if let Some(parent) = absolute.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        tokio::fs::write(absolute, bytes).await?;
        Ok(())
    }

    pub async fn exists(&self, relative: &Path) -> bool {
        tokio::fs::try_exists(self.absolute(relative))
            .await
            .unwrap_or(false)
    }

    /// Удаляет файл кеша; отсутствующий файл — не ошибка.
    pub async fn delete(&self, relative: &Path) -> Result<(), RepositoryError> {
        let absolute = self.absolute(relative);
        match tokio::fs::remove_file(absolute).await {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(RepositoryError::Io(error)),
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn builds_mirror_path() {
        let path = CloudStore::huggingface_path("acme", "scans", "data/scene.pcd").expect("path");
        assert_eq!(path, PathBuf::from("acme/scans/data/scene.pcd"));
    }

    #[test]
    fn rejects_unsafe_segments() {
        assert_eq!(CloudStore::huggingface_path("a/b", "ds", "f.pcd"), None);
        assert_eq!(CloudStore::huggingface_path("acme", "..", "f.pcd"), None);
        assert_eq!(CloudStore::huggingface_path("", "ds", "f.pcd"), None);
        assert_eq!(CloudStore::huggingface_path("acme", "ds", "../f.pcd"), None);
        assert_eq!(CloudStore::huggingface_path("acme", "ds", "/abs/f.pcd"), None);
    }

    #[tokio::test]
    async fn write_exists_delete_roundtrip() {
        let dir = tempfile::tempdir().expect("tempdir");
        let store = CloudStore::new(dir.path().join("clouds"));
        let relative = PathBuf::from("acme/scans/scene.pcd");

        assert!(!store.exists(&relative).await);
        store.write(&relative, b"points").await.expect("write");
        assert!(store.exists(&relative).await);
        assert_eq!(
            tokio::fs::read(store.absolute(&relative)).await.expect("read"),
            b"points"
        );

        store.delete(&relative).await.expect("delete");
        assert!(!store.exists(&relative).await);
        // Повторное удаление — не ошибка.
        store.delete(&relative).await.expect("delete again");
    }
}
```

- [x] **Step 2: `infrastructure/mod.rs`** — добавить `pub mod cloud_store;` (алфавитно первой строкой).

- [x] **Step 3: проверки (отдельными командами)**

Run: `cargo fmt --all`
Run: `cargo fmt --all --check`
Run: `cargo clippy --workspace --all-targets -- -D warnings`
Run: `cargo test --workspace`
Expected: зелёные (3 новых теста).

- [x] **Step 4: коммит**

```bash
git add packages/api/src/infrastructure/cloud_store.rs packages/api/src/infrastructure/mod.rs
git commit -m "#50 Add CloudStore for downloaded point clouds"
```

---

### Task 3 (backend): HuggingFaceClient — трейт, DTO и reqwest-реализация

**Files:**
- Create: `packages/api/src/domain/huggingface.rs`
- Modify: `packages/api/src/domain/mod.rs` (`pub mod huggingface;`)
- Create: `packages/api/src/infrastructure/huggingface.rs`
- Modify: `packages/api/src/infrastructure/mod.rs` (`pub mod huggingface;`)
- Modify: `packages/api/Cargo.toml` (dev-dep `wiremock`)

**Interfaces:**
- Consumes: `reqwest`, `bytes`, `async_trait`.
- Produces:
  - `domain::huggingface::{HfDatasetSummary, HfTreeEntry, is_importable_cloud_path, ALLOWED_CLOUD_EXTENSIONS}`
  - `infrastructure::huggingface::{HuggingFaceError, HuggingFaceClient (трейт), HuggingFaceApiClient::new(token: Option<String>), HuggingFaceApiClient::with_base_url(base_url: String, token: Option<String>)}`
  - Методы трейта: `search_datasets(&self, query: &str, limit: u32)`, `list_files(&self, owner: &str, dataset: &str, path: &str)`, `current_revision(&self, owner: &str, dataset: &str) -> Result<String, _>`, `download_file(&self, owner: &str, dataset: &str, revision: &str, path: &str) -> Result<Bytes, _>` — все `Result<_, HuggingFaceError>`.

- [x] **Step 1: `domain/huggingface.rs`**

```rust
/// Расширения облаков, которые умеет парсить WASM (синхронизировано с packages/wasm).
pub const ALLOWED_CLOUD_EXTENSIONS: [&str; 4] = ["pcd", "ply", "las", "laz"];

/// Датасет HF для `GET /api/huggingface/search`.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HfDatasetSummary {
    pub id: String,
    pub author: Option<String>,
    pub downloads: u64,
    pub tags: Vec<String>,
    pub last_modified: Option<String>,
}

/// Запись дерева файлов для `GET /api/huggingface/datasets/{owner}/{name}/tree`.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HfTreeEntry {
    pub path: String,
    #[serde(rename = "type")]
    pub entry_type: String,
    pub size: Option<u64>,
    pub importable: bool,
}

/// Импортируемый файл — допустимое расширение (регистр не важен).
pub fn is_importable_cloud_path(path: &str) -> bool {
    path.rsplit_once('.')
        .map(|(_, extension)| {
            ALLOWED_CLOUD_EXTENSIONS.contains(&extension.to_lowercase().as_str())
        })
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn accepts_supported_extensions_case_insensitively() {
        assert!(is_importable_cloud_path("data/scene.pcd"));
        assert!(is_importable_cloud_path("scan.PLY"));
        assert!(is_importable_cloud_path("scan.las"));
        assert!(is_importable_cloud_path("scan.LAZ"));
    }

    #[test]
    fn rejects_other_files() {
        assert!(!is_importable_cloud_path("README.md"));
        assert!(!is_importable_cloud_path("data/no-extension"));
        assert!(!is_importable_cloud_path(".gitattributes"));
    }
}
```

- [x] **Step 2: `domain/mod.rs`** — добавить `pub mod huggingface;` первой строкой.

- [x] **Step 3: `infrastructure/huggingface.rs`**

```rust
use bytes::Bytes;
use serde::Deserialize;

use crate::application::repository::async_trait;
use crate::domain::huggingface::{HfDatasetSummary, HfTreeEntry, is_importable_cloud_path};

/// Ошибки обращения к HuggingFace. Токен сюда не попадает никогда:
/// тело ответа HF в сообщения не копируется.
#[derive(Debug, thiserror::Error)]
pub enum HuggingFaceError {
    #[error("Датасет или файл HuggingFace не найден")]
    NotFound,
    #[error("HuggingFace недоступен или вернул ошибку")]
    Upstream,
}

#[async_trait]
pub trait HuggingFaceClient: Send + Sync {
    /// Поиск датасетов по подстроке (HF: GET /api/datasets?search=...&limit=...).
    async fn search_datasets(
        &self,
        query: &str,
        limit: u32,
    ) -> Result<Vec<HfDatasetSummary>, HuggingFaceError>;
    /// Дерево файлов: HF GET /api/datasets/{owner}/{dataset}/tree/main/{path}.
    /// importable выставляется по расширению; size — lfs.size для LFS-файлов.
    async fn list_files(
        &self,
        owner: &str,
        dataset: &str,
        path: &str,
    ) -> Result<Vec<HfTreeEntry>, HuggingFaceError>;
    /// Текущий commit SHA датасета (пиннинг ревизии при скачивании).
    async fn current_revision(&self, owner: &str, dataset: &str)
    -> Result<String, HuggingFaceError>;
    /// Байты файла: HF GET /datasets/{owner}/{dataset}/resolve/{revision}/{path}.
    async fn download_file(
        &self,
        owner: &str,
        dataset: &str,
        revision: &str,
        path: &str,
    ) -> Result<Bytes, HuggingFaceError>;
}

/// HTTP-клиент huggingface.co; `HF_TOKEN` живёт только в Authorization-заголовке.
#[derive(Clone, Debug)]
pub struct HuggingFaceApiClient {
    http: reqwest::Client,
    base_url: String,
}

#[derive(Deserialize)]
struct RawDataset {
    id: String,
    author: Option<String>,
    #[serde(default)]
    downloads: u64,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(rename = "lastModified")]
    last_modified: Option<String>,
}

#[derive(Deserialize)]
struct RawTreeEntry {
    #[serde(rename = "type")]
    entry_type: String,
    path: String,
    size: Option<u64>,
    lfs: Option<RawLfs>,
}

#[derive(Deserialize)]
struct RawLfs {
    size: u64,
}

#[derive(Deserialize)]
struct RawDatasetInfo {
    sha: String,
}

impl HuggingFaceApiClient {
    /// Продовый клиент huggingface.co; токен опционален (публичные датасеты).
    pub fn new(token: Option<String>) -> Self {
        Self::with_base_url("https://huggingface.co".to_string(), token)
    }

    /// Клиент с явным base URL (тесты на wiremock).
    pub fn with_base_url(base_url: String, token: Option<String>) -> Self {
        let mut headers = reqwest::header::HeaderMap::new();
        if let Some(token) = token {
            if let Ok(value) = reqwest::header::HeaderValue::from_str(&format!("Bearer {token}")) {
                headers.insert(reqwest::header::AUTHORIZATION, value);
            }
        }
        let http = reqwest::Client::builder()
            .default_headers(headers)
            .build()
            .unwrap_or_default();
        Self { http, base_url }
    }

    async fn get<T: serde::de::DeserializeOwned>(
        &self,
        url: &str,
    ) -> Result<T, HuggingFaceError> {
        let response = self.http.get(url).send().await.map_err(|_| HuggingFaceError::Upstream)?;
        let response = response
            .error_for_status()
            .map_err(|error| match error.status() {
                Some(reqwest::StatusCode::NOT_FOUND) => HuggingFaceError::NotFound,
                _ => HuggingFaceError::Upstream,
            })?;
        response
            .json::<T>()
            .await
            .map_err(|_| HuggingFaceError::Upstream)
    }
}

#[async_trait]
impl HuggingFaceClient for HuggingFaceApiClient {
    async fn search_datasets(
        &self,
        query: &str,
        limit: u32,
    ) -> Result<Vec<HfDatasetSummary>, HuggingFaceError> {
        let url = format!(
            "{}/api/datasets?search={}&limit={}",
            self.base_url,
            urlencoding(query),
            limit
        );
        let raw: Vec<RawDataset> = self.get(&url).await?;
        Ok(raw
            .into_iter()
            .map(|dataset| HfDatasetSummary {
                id: dataset.id,
                author: dataset.author,
                downloads: dataset.downloads,
                tags: dataset.tags,
                last_modified: dataset.last_modified,
            })
            .collect())
    }

    async fn list_files(
        &self,
        owner: &str,
        dataset: &str,
        path: &str,
    ) -> Result<Vec<HfTreeEntry>, HuggingFaceError> {
        let url = format!(
            "{}/api/datasets/{}/{}/tree/main/{}",
            self.base_url,
            urlencoding(owner),
            urlencoding(dataset),
            path
        );
        let raw: Vec<RawTreeEntry> = self.get(&url).await?;
        Ok(raw
            .into_iter()
            .map(|entry| HfTreeEntry {
                importable: entry.entry_type == "file" && is_importable_cloud_path(&entry.path),
                size: entry.lfs.map(|lfs| lfs.size).or(entry.size),
                entry_type: entry.entry_type,
                path: entry.path,
            })
            .collect())
    }

    async fn current_revision(
        &self,
        owner: &str,
        dataset: &str,
    ) -> Result<String, HuggingFaceError> {
        let url = format!(
            "{}/api/datasets/{}/{}",
            self.base_url,
            urlencoding(owner),
            urlencoding(dataset)
        );
        let info: RawDatasetInfo = self.get(&url).await?;
        Ok(info.sha)
    }

    async fn download_file(
        &self,
        owner: &str,
        dataset: &str,
        revision: &str,
        path: &str,
    ) -> Result<Bytes, HuggingFaceError> {
        let url = format!(
            "{}/datasets/{}/{}/resolve/{}/{}",
            self.base_url,
            urlencoding(owner),
            urlencoding(dataset),
            urlencoding(revision),
            path
        );
        let response = self.http.get(&url).send().await.map_err(|_| HuggingFaceError::Upstream)?;
        let response = response
            .error_for_status()
            .map_err(|error| match error.status() {
                Some(reqwest::StatusCode::NOT_FOUND) => HuggingFaceError::NotFound,
                _ => HuggingFaceError::Upstream,
            })?;
        response.bytes().await.map_err(|_| HuggingFaceError::Upstream)
    }
}

/// Минимальное URL-кодирование сегментов (owner/dataset/revision/query).
fn urlencoding(segment: &str) -> String {
    segment
        .chars()
        .flat_map(|ch| match ch {
            'A'..='Z' | 'a'..='z' | '0'..='9' | '-' | '_' | '.' | '~' => {
                ch.to_string().chars().collect::<Vec<_>>()
            }
            other => format!("%{:02X}", other as u32).chars().collect::<Vec<_>>(),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use wiremock::matchers::{header, method, path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    #[tokio::test]
    async fn search_maps_dataset_fields() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/api/datasets"))
            .and(query_param("search", "lidar"))
            .and(query_param("limit", "5"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!([
                {
                    "id": "acme/scans",
                    "author": "acme",
                    "downloads": 42,
                    "tags": ["point-cloud", "lidar"],
                    "lastModified": "2026-01-01T00:00:00.000Z"
                }
            ])))
            .mount(&server)
            .await;

        let client = HuggingFaceApiClient::with_base_url(server.uri(), None);
        let datasets = client.search_datasets("lidar", 5).await.expect("search");

        assert_eq!(datasets.len(), 1);
        assert_eq!(datasets[0].id, "acme/scans");
        assert_eq!(datasets[0].downloads, 42);
        assert_eq!(datasets[0].tags, vec!["point-cloud", "lidar"]);
    }

    #[tokio::test]
    async fn tree_prefers_lfs_size_and_marks_importable() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/api/datasets/acme/scans/tree/main/data"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!([
                { "type": "file", "path": "data/scene.laz", "size": 10, "lfs": { "size": 9000 } },
                { "type": "file", "path": "data/readme.md", "size": 5 },
                { "type": "directory", "path": "data/more" }
            ])))
            .mount(&server)
            .await;

        let client = HuggingFaceApiClient::with_base_url(server.uri(), None);
        let entries = client.list_files("acme", "scans", "data").await.expect("tree");

        assert_eq!(entries.len(), 3);
        assert_eq!(entries[0].size, Some(9000), "lfs.size важнее size");
        assert!(entries[0].importable);
        assert!(!entries[1].importable, "md не импортируется");
        assert!(!entries[2].importable, "каталоги не импортируются");
    }

    #[tokio::test]
    async fn revision_returns_sha() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/api/datasets/acme/scans"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "id": "acme/scans", "sha": "deadbeef"
            })))
            .mount(&server)
            .await;

        let client = HuggingFaceApiClient::with_base_url(server.uri(), None);
        assert_eq!(
            client.current_revision("acme", "scans").await.expect("sha"),
            "deadbeef"
        );
    }

    #[tokio::test]
    async fn download_returns_bytes_and_sends_token_only_to_hf() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/datasets/acme/scans/resolve/deadbeef/data/scene.pcd"))
            .and(header("authorization", "Bearer secret-token"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(b"points".to_vec()))
            .mount(&server)
            .await;

        let client = HuggingFaceApiClient::with_base_url(server.uri(), Some("secret-token".into()));
        let bytes = client
            .download_file("acme", "scans", "deadbeef", "data/scene.pcd")
            .await
            .expect("download");

        assert_eq!(&bytes[..], b"points");
    }

    #[tokio::test]
    async fn not_found_and_upstream_errors_are_mapped_without_leaking_body() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/api/datasets/acme/missing"))
            .respond_with(ResponseTemplate::new(404).set_body_string("secret-token body"))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/api/datasets/acme/broken"))
            .respond_with(ResponseTemplate::new(500).set_body_string("secret-token body"))
            .mount(&server)
            .await;

        let client = HuggingFaceApiClient::with_base_url(server.uri(), Some("secret-token".into()));

        let not_found = client.current_revision("acme", "missing").await.expect_err("404");
        assert!(matches!(not_found, HuggingFaceError::NotFound));
        let upstream = client.current_revision("acme", "broken").await.expect_err("500");
        assert!(matches!(upstream, HuggingFaceError::Upstream));
        let message = upstream.to_string();
        assert!(
            !message.contains("secret-token"),
            "токен не должен попадать в сообщения: {message}"
        );
    }
}
```

- [x] **Step 4: `infrastructure/mod.rs`** — добавить `pub mod huggingface;` (после `pub mod cloud_store;`).

- [x] **Step 5: Cargo.toml** — в `[dev-dependencies]` добавить:

```toml
wiremock = "0.6"
```

- [x] **Step 6: проверки (отдельными командами)**

Run: `cargo fmt --all`
Run: `cargo fmt --all --check`
Run: `cargo clippy --workspace --all-targets -- -D warnings`
Run: `cargo test --workspace`
Expected: зелёные (2 domain-теста + 5 client-тестов).

- [x] **Step 7: коммит**

```bash
git add packages/api/src/domain/huggingface.rs packages/api/src/domain/mod.rs packages/api/src/infrastructure/huggingface.rs packages/api/src/infrastructure/mod.rs packages/api/Cargo.toml Cargo.lock
git commit -m "#50 Add HuggingFace API client with wiremock tests"
```

---

### Task 4 (backend): HuggingFaceService — оркестрация импорта

**Files:**
- Create: `packages/api/src/application/huggingface.rs`
- Modify: `packages/api/src/application/mod.rs` (`pub mod huggingface;`)

**Interfaces:**
- Consumes: Task 1 (`save_scene_cloud`, `find_scene_by_key`), Task 2 (`CloudStore`), Task 3 (`HuggingFaceClient`, `HuggingFaceError`, `is_importable_cloud_path`).
- Produces:
  - `pub const MAX_CLOUD_FILE_SIZE_BYTES: u64 = 512 * 1024 * 1024`
  - `pub struct HuggingFaceService::new(client: Arc<dyn HuggingFaceClient>, repo: Arc<dyn AnnotationRepository>, cloud_store: CloudStore)`
  - `search(&self, query: &str, limit: u32) -> Result<Vec<HfDatasetSummary>, HuggingFaceError>`
  - `tree(&self, owner: &str, dataset: &str, path: &str) -> Result<Vec<HfTreeEntry>, HuggingFaceError>`
  - `download(&self, owner: &str, dataset: &str, path: &str) -> Result<SceneSummary, ImportError>`
  - `pub enum ImportError { UnsafePath, InvalidExtension, NotFound, TooLarge, Upstream, Repository(RepositoryError) }`

- [x] **Step 1: `application/huggingface.rs`**

```rust
use std::sync::Arc;

use crate::application::repository::{AnnotationRepository, RepositoryError};
use crate::domain::huggingface::{HfDatasetSummary, HfTreeEntry, is_importable_cloud_path};
use crate::domain::scene::SceneSummary;
use crate::infrastructure::cloud_store::CloudStore;
use crate::infrastructure::huggingface::{HuggingFaceClient, HuggingFaceError};

/// Лимит размера облака — как MAX_POINT_CLOUD_FILE_SIZE_BYTES в @pca/shared.
pub const MAX_CLOUD_FILE_SIZE_BYTES: u64 = 512 * 1024 * 1024;

/// Ошибки импорта с HuggingFace; маппятся в ApiError (api/errors.rs).
#[derive(Debug, thiserror::Error)]
pub enum ImportError {
    #[error("Небезопасный путь файла")]
    UnsafePath,
    #[error("Неподдерживаемый формат файла (поддерживаются: pcd, ply, las, laz)")]
    InvalidExtension,
    #[error("Датасет или файл HuggingFace не найден")]
    NotFound,
    #[error("Файл превышает лимит 512 МБ")]
    TooLarge,
    #[error("HuggingFace недоступен или вернул ошибку")]
    Upstream,
    #[error(transparent)]
    Repository(#[from] RepositoryError),
}

impl From<HuggingFaceError> for ImportError {
    fn from(value: HuggingFaceError) -> Self {
        match value {
            HuggingFaceError::NotFound => Self::NotFound,
            HuggingFaceError::Upstream => Self::Upstream,
        }
    }
}

/// Оркестрация импорта: валидация → пиннинг ревизии → скачивание → кеш → реестр.
pub struct HuggingFaceService {
    client: Arc<dyn HuggingFaceClient>,
    repo: Arc<dyn AnnotationRepository>,
    cloud_store: CloudStore,
}

impl HuggingFaceService {
    pub fn new(
        client: Arc<dyn HuggingFaceClient>,
        repo: Arc<dyn AnnotationRepository>,
        cloud_store: CloudStore,
    ) -> Self {
        Self {
            client,
            repo,
            cloud_store,
        }
    }

    pub async fn search(
        &self,
        query: &str,
        limit: u32,
    ) -> Result<Vec<HfDatasetSummary>, HuggingFaceError> {
        self.client.search_datasets(query, limit).await
    }

    pub async fn tree(
        &self,
        owner: &str,
        dataset: &str,
        path: &str,
    ) -> Result<Vec<HfTreeEntry>, HuggingFaceError> {
        self.client.list_files(owner, dataset, path).await
    }

    /// Скачивает файл и регистрирует сцену. Идемпотентно: уже скачанная сцена
    /// возвращается без обращения к HF.
    pub async fn download(
        &self,
        owner: &str,
        dataset: &str,
        path: &str,
    ) -> Result<SceneSummary, ImportError> {
        let relative = CloudStore::huggingface_path(owner, dataset, path)
            .ok_or(ImportError::UnsafePath)?;
        if !is_importable_cloud_path(path) {
            return Err(ImportError::InvalidExtension);
        }

        let scene_key = format!("huggingface/{owner}/{dataset}/{path}");
        if let Some(existing) = self.repo.find_scene_by_key(&scene_key).await? {
            if self.cloud_store.exists(&relative).await {
                return Ok(existing);
            }
        }

        // Размер — из дерева файлов родительского каталога (lfs.size учтён клиентом).
        let parent = path.rsplit_once('/').map(|(parent, _)| parent).unwrap_or("");
        let entries = self.client.list_files(owner, dataset, parent).await?;
        let entry = entries
            .iter()
            .find(|entry| entry.path == path)
            .ok_or(ImportError::NotFound)?;
        if entry.size.is_some_and(|size| size > MAX_CLOUD_FILE_SIZE_BYTES) {
            return Err(ImportError::TooLarge);
        }

        let revision = self.client.current_revision(owner, dataset).await?;
        let bytes = self
            .client
            .download_file(owner, dataset, &revision, path)
            .await?;
        if bytes.len() as u64 > MAX_CLOUD_FILE_SIZE_BYTES {
            return Err(ImportError::TooLarge);
        }

        self.cloud_store.write(&relative, &bytes).await?;

        let file_name = path.rsplit('/').next().unwrap_or(path);
        let format = path
            .rsplit_once('.')
            .map(|(_, extension)| extension.to_lowercase())
            .unwrap_or_else(|| "unknown".to_string());

        let summary = self
            .repo
            .save_scene_cloud(&scene_key, file_name, &format, &relative.to_string_lossy(), &revision)
            .await?;

        Ok(summary)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use crate::application::repository::async_trait;
    use crate::infrastructure::sqlite::SqliteAnnotationRepository;
    use bytes::Bytes;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct MockClient {
        downloads: AtomicUsize,
        tree_size: Option<u64>,
        fail_revision: Mutex<bool>,
    }

    impl MockClient {
        fn new(tree_size: Option<u64>) -> Self {
            Self {
                downloads: AtomicUsize::new(0),
                tree_size,
                fail_revision: Mutex::new(false),
            }
        }
    }

    #[async_trait]
    impl HuggingFaceClient for MockClient {
        async fn search_datasets(
            &self,
            _query: &str,
            _limit: u32,
        ) -> Result<Vec<HfDatasetSummary>, HuggingFaceError> {
            Ok(vec![])
        }

        async fn list_files(
            &self,
            _owner: &str,
            _dataset: &str,
            _path: &str,
        ) -> Result<Vec<HfTreeEntry>, HuggingFaceError> {
            Ok(vec![HfTreeEntry {
                path: "data/scene.pcd".to_string(),
                entry_type: "file".to_string(),
                size: self.tree_size,
                importable: true,
            }])
        }

        async fn current_revision(
            &self,
            _owner: &str,
            _dataset: &str,
        ) -> Result<String, HuggingFaceError> {
            if *self.fail_revision.lock().expect("lock") {
                return Err(HuggingFaceError::Upstream);
            }
            Ok("sha1".to_string())
        }

        async fn download_file(
            &self,
            _owner: &str,
            _dataset: &str,
            _revision: &str,
            _path: &str,
        ) -> Result<Bytes, HuggingFaceError> {
            self.downloads.fetch_add(1, Ordering::SeqCst);
            Ok(Bytes::from_static(b"points"))
        }
    }

    async fn test_service(
        dir: &tempfile::TempDir,
        client: Arc<MockClient>,
    ) -> HuggingFaceService {
        let url = format!("sqlite:{}", dir.path().join("test.db").display());
        let repo = SqliteAnnotationRepository::connect(&url, 50)
            .await
            .expect("connect");
        HuggingFaceService::new(
            client,
            Arc::new(repo),
            CloudStore::new(dir.path().join("clouds")),
        )
    }

    #[tokio::test]
    async fn downloads_registers_scene_and_caches_file() {
        let dir = tempfile::tempdir().expect("tempdir");
        let client = Arc::new(MockClient::new(Some(100)));
        let service = test_service(&dir, client).await;

        let summary = service
            .download("acme", "scans", "data/scene.pcd")
            .await
            .expect("download");

        assert_eq!(summary.source, "huggingface");
        assert_eq!(summary.scene_key, "huggingface/acme/scans/data/scene.pcd");
        assert_eq!(summary.file_name, "scene.pcd");
        assert_eq!(summary.format, "pcd");
        let cached = dir.path().join("clouds/acme/scans/data/scene.pcd");
        assert_eq!(tokio::fs::read(&cached).await.expect("cached"), b"points");
    }

    #[tokio::test]
    async fn repeated_download_is_idempotent() {
        let dir = tempfile::tempdir().expect("tempdir");
        let client = Arc::new(MockClient::new(Some(100)));
        let downloads = Arc::clone(&client);
        let service = test_service(&dir, client).await;

        service
            .download("acme", "scans", "data/scene.pcd")
            .await
            .expect("first");
        let second = service
            .download("acme", "scans", "data/scene.pcd")
            .await
            .expect("second");

        assert_eq!(
            downloads.downloads.load(Ordering::SeqCst),
            1,
            "повторный импорт не качает файл"
        );
        assert_eq!(second.scene_key, "huggingface/acme/scans/data/scene.pcd");
    }

    #[tokio::test]
    async fn rejects_invalid_extension_and_unsafe_path_without_network() {
        let dir = tempfile::tempdir().expect("tempdir");
        let client = Arc::new(MockClient::new(Some(100)));
        let service = test_service(&dir, client).await;

        let error = service
            .download("acme", "scans", "README.md")
            .await
            .expect_err("extension");
        assert!(matches!(error, ImportError::InvalidExtension));

        let error = service
            .download("acme", "scans", "../escape.pcd")
            .await
            .expect_err("unsafe");
        assert!(matches!(error, ImportError::UnsafePath));
    }

    #[tokio::test]
    async fn rejects_oversized_file_before_download() {
        let dir = tempfile::tempdir().expect("tempdir");
        let client = Arc::new(MockClient::new(Some(MAX_CLOUD_FILE_SIZE_BYTES + 1)));
        let service = test_service(&dir, client).await;

        let error = service
            .download("acme", "scans", "data/scene.pcd")
            .await
            .expect_err("too large");

        assert!(matches!(error, ImportError::TooLarge));
    }

    #[tokio::test]
    async fn missing_file_maps_to_not_found() {
        let dir = tempfile::tempdir().expect("tempdir");
        let client = Arc::new(MockClient::new(Some(100)));
        let service = test_service(&dir, client).await;

        let error = service
            .download("acme", "scans", "data/other.pcd")
            .await
            .expect_err("not found");

        assert!(matches!(error, ImportError::NotFound));
    }
}
```

- [x] **Step 2: `application/mod.rs`** — добавить `pub mod huggingface;` первой строкой.

- [x] **Step 3: проверки (отдельными командами)**

Run: `cargo fmt --all`
Run: `cargo fmt --all --check`
Run: `cargo clippy --workspace --all-targets -- -D warnings`
Run: `cargo test --workspace`
Expected: зелёные (5 новых тестов).

- [x] **Step 4: коммит**

```bash
git add packages/api/src/application/huggingface.rs packages/api/src/application/mod.rs
git commit -m "#50 Add HuggingFace import orchestration service"
```

---

### Task 5 (backend): HTTP-слой — handlers, маршруты, AppState, main.rs, integration-тесты

**Files:**
- Create: `packages/api/src/api/handlers/huggingface.rs`
- Modify: `packages/api/src/api/handlers/mod.rs` (`pub mod huggingface;`)
- Modify: `packages/api/src/api/handlers/scenes.rs` (get_scene_cloud + удаление файла кеша)
- Modify: `packages/api/src/api/errors.rs` (BadGateway, PayloadTooLarge, From<HuggingFaceError/ImportError>)
- Modify: `packages/api/src/api/mod.rs` (маршруты)
- Modify: `packages/api/src/lib.rs` (AppState + build_app)
- Modify: `packages/api/src/main.rs` (STORAGE_PATH, HF_TOKEN)
- Modify: `packages/api/Cargo.toml` (tower-http `fs`, `[[test]] huggingface_api`)
- Modify: `packages/api/tests/annotations_api.rs`, `tests/scenes_api.rs`, `tests/revisions_api.rs` (build_app с 4 аргументами)
- Create: `packages/api/tests/huggingface_api.rs`

**Interfaces:**
- Consumes: Tasks 1–4 (`HuggingFaceService`, `CloudStore`, `ImportError`, `HuggingFaceError`).
- Produces:
  - `GET /api/huggingface/search?q=&limit=`, `GET /api/huggingface/datasets/{owner}/{name}/tree?path=`, `POST /api/huggingface/download`, `GET /api/scenes/{id}/cloud`
  - `pca_api::build_app(database_url: &str, revision_limit: u32, storage_path: &Path, hf_token: Option<String>)`
  - `AppState { repo, huggingface, cloud_store }` — поля pub (тесты собирают state вручную).

- [x] **Step 1: errors.rs** — в enum `ApiError` после `UnsupportedMediaType`:

```rust
    PayloadTooLarge(String),
    BadGateway(String),
```

В `IntoResponse` добавить в match:

```rust
            Self::PayloadTooLarge(message) => (StatusCode::PAYLOAD_TOO_LARGE, message),
            Self::BadGateway(message) => (StatusCode::BAD_GATEWAY, message),
```

И новые From-реализации в конец файла:

```rust
impl From<HuggingFaceError> for ApiError {
    fn from(value: HuggingFaceError) -> Self {
        match value {
            HuggingFaceError::NotFound => Self::NotFound(value.to_string()),
            HuggingFaceError::Upstream => Self::BadGateway(value.to_string()),
        }
    }
}

impl From<ImportError> for ApiError {
    fn from(value: ImportError) -> Self {
        match value {
            ImportError::UnsafePath | ImportError::InvalidExtension => {
                Self::UnprocessableEntity(value.to_string())
            }
            ImportError::NotFound => Self::NotFound(value.to_string()),
            ImportError::TooLarge => Self::PayloadTooLarge(value.to_string()),
            ImportError::Upstream => Self::BadGateway(value.to_string()),
            ImportError::Repository(inner) => Self::from(inner),
        }
    }
}
```

(use-дополнения: `crate::application::huggingface::ImportError`, `crate::infrastructure::huggingface::HuggingFaceError`.)

- [x] **Step 2: `api/handlers/huggingface.rs`**

```rust
use axum::{
    Json,
    extract::{Path, Query, State},
};
use serde::Deserialize;

use crate::domain::huggingface::{HfDatasetSummary, HfTreeEntry};
use crate::domain::scene::SceneSummary;
use crate::{AppState, api::errors::ApiError};

#[derive(Deserialize)]
pub struct SearchParams {
    q: String,
    limit: Option<u32>,
}

pub async fn search(
    State(state): State<AppState>,
    Query(params): Query<SearchParams>,
) -> Result<Json<Vec<HfDatasetSummary>>, ApiError> {
    let limit = params.limit.unwrap_or(20).clamp(1, 50);
    let datasets = state.huggingface.search(&params.q, limit).await?;

    Ok(Json(datasets))
}

#[derive(Deserialize)]
pub struct TreeParams {
    path: Option<String>,
}

pub async fn tree(
    State(state): State<AppState>,
    Path((owner, name)): Path<(String, String)>,
    Query(params): Query<TreeParams>,
) -> Result<Json<Vec<HfTreeEntry>>, ApiError> {
    let entries = state
        .huggingface
        .tree(&owner, &name, params.path.as_deref().unwrap_or(""))
        .await?;

    Ok(Json(entries))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRequest {
    owner: String,
    dataset: String,
    path: String,
}

pub async fn download(
    State(state): State<AppState>,
    Json(request): Json<DownloadRequest>,
) -> Result<Json<SceneSummary>, ApiError> {
    let summary = state
        .huggingface
        .download(&request.owner, &request.dataset, &request.path)
        .await?;

    Ok(Json(summary))
}
```

`handlers/mod.rs`: добавить `pub mod huggingface;` (после `pub mod annotations;`).

- [x] **Step 3: handlers/scenes.rs** — полная новая версия:

```rust
use std::path::Path as FsPath;

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use tower_http::services::ServeFile;

use crate::{AppState, api::errors::ApiError, domain::scene::SceneSummary};

pub async fn list_scenes(
    State(state): State<AppState>,
) -> Result<Json<Vec<SceneSummary>>, ApiError> {
    let scenes = state.repo.list_scenes().await?;

    Ok(Json(scenes))
}

pub async fn delete_scene(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    let cloud_path = state.repo.delete_scene(id).await?;
    if let Some(relative) = cloud_path {
        state.cloud_store.delete(FsPath::new(&relative)).await?;
    }

    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_scene_cloud(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Result<Response, ApiError> {
    let cloud_path = state.repo.scene_cloud_path(id).await?;
    let relative = cloud_path
        .ok_or_else(|| ApiError::NotFound("Облако сцены не найдено на сервере".to_string()))?;

    // ServeFile поддерживает Range — шов под COPC-стриминг (спека, шов 5).
    Ok(ServeFile::new(state.cloud_store.absolute(FsPath::new(&relative))).into_response())
}
```

- [x] **Step 4: api/mod.rs** — маршруты после `/api/annotations/{scene_id}/revisions/{n}`:

```rust
        .route(
            "/api/huggingface/search",
            get(handlers::huggingface::search),
        )
        .route(
            "/api/huggingface/datasets/{owner}/{name}/tree",
            get(handlers::huggingface::tree),
        )
        .route(
            "/api/huggingface/download",
            post(handlers::huggingface::download),
        )
        .route("/api/scenes/{id}/cloud", get(handlers::scenes::get_scene_cloud))
```

- [x] **Step 5: lib.rs** — полная новая версия:

```rust
pub mod api;
pub mod application;
pub mod domain;
pub mod infrastructure;

use std::path::Path;
use std::sync::Arc;

use axum::Router;

use application::huggingface::HuggingFaceService;
use application::repository::{AnnotationRepository, RepositoryError};
use infrastructure::cloud_store::CloudStore;
use infrastructure::huggingface::{HuggingFaceApiClient, HuggingFaceClient};
use infrastructure::sqlite::SqliteAnnotationRepository;

#[derive(Clone)]
pub struct AppState {
    pub repo: Arc<dyn AnnotationRepository>,
    pub huggingface: Arc<HuggingFaceService>,
    pub cloud_store: Arc<CloudStore>,
}

/// Лимит глубины истории ревизий по умолчанию (env ANNOTATION_REVISION_LIMIT, 0 = безлимит).
pub const DEFAULT_REVISION_LIMIT: u32 = 50;

/// Собирает приложение: SQLite (миграции), кеш облаков в {storage_path}/clouds,
/// HuggingFace-клиент (токен опционален).
pub async fn build_app(
    database_url: &str,
    revision_limit: u32,
    storage_path: &Path,
    hf_token: Option<String>,
) -> Result<Router, RepositoryError> {
    let repo: Arc<dyn AnnotationRepository> =
        Arc::new(SqliteAnnotationRepository::connect(database_url, revision_limit).await?);
    let cloud_store = Arc::new(CloudStore::new(storage_path.join("clouds")));
    let hf_client: Arc<dyn HuggingFaceClient> = Arc::new(HuggingFaceApiClient::new(hf_token));
    let huggingface = Arc::new(HuggingFaceService::new(
        hf_client,
        Arc::clone(&repo),
        (*cloud_store).clone(),
    ));
    let state = AppState {
        repo,
        huggingface,
        cloud_store,
    };

    Ok(api::router(state))
}
```

- [x] **Step 6: main.rs** — после разбора `revision_limit`:

```rust
    let storage_path = env::var("STORAGE_PATH").unwrap_or_else(|_| "./storage".to_string());
    let hf_token = env::var("HF_TOKEN").ok().filter(|value| !value.is_empty());

    let app = build_app(&database_url, revision_limit, Path::new(&storage_path), hf_token).await?;
```

(строку `let app = build_app(&database_url, revision_limit).await?;` заменить.)

- [x] **Step 7: Cargo.toml** — tower-http features `["cors", "fs"]`; в конец:

```toml
[[test]]
name = "huggingface_api"
path = "tests/huggingface_api.rs"
```

- [x] **Step 8: обновить вызовы build_app в существующих тестах** — в `tests/annotations_api.rs`, `tests/scenes_api.rs`, `tests/revisions_api.rs` каждый вызов `pca_api::build_app(&url, <limit>)` заменить на `pca_api::build_app(&url, <limit>, dir.path(), None)` (dir — существующий tempdir теста; где tempdir только для БД, добавить второй `tempfile::tempdir()` для storage).

- [x] **Step 9: `tests/huggingface_api.rs`**

```rust
// Интеграционные тесты HuggingFace-импорта: unwrap/expect допустимы.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use bytes::Bytes;
use pca_api::application::huggingface::{HuggingFaceService, MAX_CLOUD_FILE_SIZE_BYTES};
use pca_api::application::repository::{AnnotationRepository, async_trait};
use pca_api::domain::huggingface::{HfDatasetSummary, HfTreeEntry};
use pca_api::infrastructure::cloud_store::CloudStore;
use pca_api::infrastructure::huggingface::{
    HuggingFaceApiClient, HuggingFaceClient, HuggingFaceError,
};
use pca_api::infrastructure::sqlite::SqliteAnnotationRepository;
use serde_json::{Value, json};
use tempfile::tempdir;
use tower::ServiceExt;

struct MockClient {
    downloads: AtomicUsize,
}

#[async_trait]
impl HuggingFaceClient for MockClient {
    async fn search_datasets(
        &self,
        _query: &str,
        _limit: u32,
    ) -> Result<Vec<HfDatasetSummary>, HuggingFaceError> {
        Ok(vec![HfDatasetSummary {
            id: "acme/scans".to_string(),
            author: Some("acme".to_string()),
            downloads: 7,
            tags: vec!["lidar".to_string()],
            last_modified: None,
        }])
    }

    async fn list_files(
        &self,
        _owner: &str,
        _dataset: &str,
        _path: &str,
    ) -> Result<Vec<HfTreeEntry>, HuggingFaceError> {
        Ok(vec![
            HfTreeEntry {
                path: "data/scene.pcd".to_string(),
                entry_type: "file".to_string(),
                size: Some(100),
                importable: true,
            },
            HfTreeEntry {
                path: "data/big.pcd".to_string(),
                entry_type: "file".to_string(),
                size: Some(MAX_CLOUD_FILE_SIZE_BYTES + 1),
                importable: true,
            },
        ])
    }

    async fn current_revision(
        &self,
        _owner: &str,
        _dataset: &str,
    ) -> Result<String, HuggingFaceError> {
        Ok("sha1".to_string())
    }

    async fn download_file(
        &self,
        _owner: &str,
        _dataset: &str,
        _revision: &str,
        _path: &str,
    ) -> Result<Bytes, HuggingFaceError> {
        self.downloads.fetch_add(1, Ordering::SeqCst);
        Ok(Bytes::from_static(b"points"))
    }
}

async fn test_app(dir: &tempfile::TempDir) -> (axum::Router, Arc<MockClient>) {
    let url = format!("sqlite:{}", dir.path().join("test.db").display());
    let repo: Arc<dyn AnnotationRepository> = Arc::new(
        SqliteAnnotationRepository::connect(&url, pca_api::DEFAULT_REVISION_LIMIT)
            .await
            .expect("connect"),
    );
    let store = CloudStore::new(dir.path().join("clouds"));
    let client = Arc::new(MockClient {
        downloads: AtomicUsize::new(0),
    });
    let service = HuggingFaceService::new(client.clone(), Arc::clone(&repo), store.clone());
    let state = pca_api::AppState {
        repo,
        huggingface: Arc::new(service),
        cloud_store: Arc::new(store),
    };
    (pca_api::api::router(state), client)
}

async fn get_json(app: &axum::Router, uri: &str) -> (StatusCode, Value) {
    let response = app
        .clone()
        .oneshot(Request::get(uri).body(Body::empty()).expect("request"))
        .await
        .expect("response");
    let status = response.status();
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body");
    (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
}

async fn post_download(app: &axum::Router, path: &str) -> (StatusCode, Value) {
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/huggingface/download")
                .header("content-type", "application/json")
                .body(Body::from(
                    json!({ "owner": "acme", "dataset": "scans", "path": path }).to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    let status = response.status();
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body");
    (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
}

#[tokio::test]
async fn search_and_tree_are_proxied() {
    let dir = tempdir().expect("tempdir");
    let (app, _client) = test_app(&dir).await;

    let (status, body) = get_json(&app, "/api/huggingface/search?q=lidar&limit=5").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body[0]["id"], "acme/scans");
    assert_eq!(body[0]["downloads"], 7);

    let (status, body) = get_json(&app, "/api/huggingface/datasets/acme/scans/tree?path=data").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body[0]["path"], "data/scene.pcd");
    assert_eq!(body[0]["importable"], true);
}

#[tokio::test]
async fn download_registers_scene_and_cloud_endpoint_serves_bytes() {
    let dir = tempdir().expect("tempdir");
    let (app, _client) = test_app(&dir).await;

    let (status, summary) = post_download(&app, "data/scene.pcd").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(summary["source"], "huggingface");
    assert_eq!(summary["sceneKey"], "huggingface/acme/scans/data/scene.pcd");
    let scene_id = summary["id"].as_i64().expect("id");

    let (status, scenes) = get_json(&app, "/api/scenes").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(scenes.as_array().expect("array").len(), 1);

    let response = app
        .clone()
        .oneshot(
            Request::get(format!("/api/scenes/{scene_id}/cloud"))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body");
    assert_eq!(&bytes[..], b"points");
}

#[tokio::test]
async fn repeated_download_is_idempotent() {
    let dir = tempdir().expect("tempdir");
    let (app, client) = test_app(&dir).await;

    post_download(&app, "data/scene.pcd").await;
    let (status, _body) = post_download(&app, "data/scene.pcd").await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(client.downloads.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn invalid_extension_oversized_and_missing_map_to_422_413_404() {
    let dir = tempdir().expect("tempdir");
    let (app, _client) = test_app(&dir).await;

    let (status, body) = post_download(&app, "README.md").await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(body["error"].as_str().expect("error").contains("формат"));

    let (status, body) = post_download(&app, "data/big.pcd").await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    assert!(body["error"].as_str().expect("error").contains("512"));

    let (status, body) = post_download(&app, "data/missing.pcd").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn delete_scene_removes_cached_cloud_file() {
    let dir = tempdir().expect("tempdir");
    let (app, _client) = test_app(&dir).await;

    let (_status, summary) = post_download(&app, "data/scene.pcd").await;
    let scene_id = summary["id"].as_i64().expect("id");
    let cached = dir.path().join("clouds/acme/scans/data/scene.pcd");
    assert!(cached.exists());

    let response = app
        .clone()
        .oneshot(
            Request::delete(format!("/api/scenes/{scene_id}"))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    assert!(!cached.exists(), "файл кеша удалён вместе со сценой");

    let (status, _body) = get_json(&app, &format!("/api/scenes/{scene_id}/cloud")).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn upstream_errors_do_not_leak_hf_token() {
    let server = wiremock::MockServer::start().await;
    wiremock::Mock::given(wiremock::matchers::method("GET"))
        .respond_with(
            wiremock::ResponseTemplate::new(500).set_body_string("secret-token leaked"),
        )
        .mount(&server)
        .await;

    let dir = tempdir().expect("tempdir");
    let url = format!("sqlite:{}", dir.path().join("test.db").display());
    let repo: Arc<dyn AnnotationRepository> = Arc::new(
        SqliteAnnotationRepository::connect(&url, pca_api::DEFAULT_REVISION_LIMIT)
            .await
            .expect("connect"),
    );
    let store = CloudStore::new(dir.path().join("clouds"));
    let client: Arc<dyn HuggingFaceClient> = Arc::new(HuggingFaceApiClient::with_base_url(
        server.uri(),
        Some("secret-token".to_string()),
    ));
    let service = HuggingFaceService::new(client, Arc::clone(&repo), store.clone());
    let state = pca_api::AppState {
        repo,
        huggingface: Arc::new(service),
        cloud_store: Arc::new(store),
    };
    let app = pca_api::api::router(state);

    let (status, body) = get_json(&app, "/api/huggingface/search?q=lidar").await;

    assert_eq!(status, StatusCode::BAD_GATEWAY);
    let payload = body.to_string();
    assert!(
        !payload.contains("secret-token"),
        "токен не должен попадать в ответы API: {payload}"
    );
}
```

- [x] **Step 10: проверки (отдельными командами)**

Run: `cargo fmt --all`
Run: `cargo fmt --all --check`
Run: `cargo clippy --workspace --all-targets -- -D warnings`
Run: `cargo test --workspace`
Expected: зелёные (6 новых integration-тестов).

- [x] **Step 11: коммит**

```bash
git add packages/api/src/api/ packages/api/src/lib.rs packages/api/src/main.rs packages/api/Cargo.toml Cargo.lock packages/api/tests/
git commit -m "#50 Expose HuggingFace search, tree, download and cloud endpoints"
```

---

### Task 6: ADR-012, документация, полные проверки, PR

**Files:**
- Modify: `docs/adr.md` (+ ADR-012)
- Modify: `packages/api/AGENTS.md`
- Modify: `AGENTS.md`
- Modify: `README.md` (строка API)

- [x] **Step 1: ADR-012 в конец `docs/adr.md`**

```markdown
---

## ADR-012: HuggingFace-импорт — кеш на FS, пиннинг ревизии, идемпотентный download

**Status:** Accepted  
**Date:** 2026-10-16  

### Context

Сцена существовала только как локальный файл (ADR-010). M8 добавляет импорт с
HuggingFace (issue #50): backend-клиент, кеш, отдача облака фронту.

### Decision

- Облака — файлы в `{STORAGE_PATH}/clouds/{owner}/{dataset}/{path}` (зеркалит HF),
  метаданные — в SQLite (`scenes.source`, `cloud_path`, `hf_revision`, миграция 0004).
  Не BLOB: файлы до 512 МБ, стриминг через `ServeFile` (Range из коробки — шов под COPC).
- Скачивание пиннится на commit SHA датасета; повторный импорт идемпотентен —
  файл не перекачивается, аннотации не «уплывут» при обновлении датасета на HF.
- `HF_TOKEN` только в backend (env, опционален); тело ответов HF в ошибки не копируется.
- Валидация до скачивания: расширение (pcd/ply/las/laz → 422), размер из tree/lfs
  метаданных (≤512 МБ → 413); defense-in-depth — повторная проверка после скачивания.
- Швы: трейт `HuggingFaceClient`, `CloudStore`, `scenes.source` — открытое множество,
  раскладка clouds/ — корень для LOD-тайлов (M7).

### Consequences

- ✅ Импорт работает end-to-end без UI: download → реестр → `GET /api/scenes/{id}/cloud`.
- ✅ SSE (#51) и UI (#52) не несут инфраструктурной работы.
- ⚠️ Кеш без eviction — рост диска; осознанно отложено (YAGNI до M10).
- ⚠️ Обновление сцены при смене датасета — отдельная фича (hf_revision — задел).
```

- [x] **Step 2: `packages/api/AGENTS.md`**

В «## API (MVP)» после строки ревизий:

```markdown
- `GET /api/huggingface/search?q=&limit=` — поиск датасетов HF (прокси, токен только backend)
- `GET /api/huggingface/datasets/{owner}/{name}/tree?path=` — дерево файлов (importable: pcd/ply/las/laz)
- `POST /api/huggingface/download` `{ owner, dataset, path }` → SceneSummary (идемпотентно; 404/413/422/502)
- `GET /api/scenes/{id}/cloud` — байты кешированного облака (ServeFile, Range; 404 — local-file)
```

Структура: `main.rs # env: DATABASE_URL, PORT (8080), ANNOTATION_REVISION_LIMIT (50), STORAGE_PATH (./storage; clouds/ — кеш облаков), HF_TOKEN (опционально)`; migrations `… 0004_scene_clouds.sql`; infrastructure += `huggingface.rs (HuggingFaceClient + reqwest), cloud_store.rs (CloudStore)`; application += `huggingface.rs (HuggingFaceService)`.

- [x] **Step 3: корневой `AGENTS.md`**

M8-строка таблицы:

```markdown
| [M8](https://github.com/radik-dav/point-cloud-app/milestone/8) | Импорт с HuggingFace (сделано: backend #50; SSE #51, UI #52 — открыты) — спека в `docs/roadmap-huggingface-import.md` |
```

Env-секция backend:

```markdown
- Backend: `DATABASE_URL` (по умолчанию `sqlite:./storage/pca.db`), `PORT` (8080), `ANNOTATION_REVISION_LIMIT` (по умолчанию 50; 0 = безлимит), `STORAGE_PATH` (по умолчанию `./storage`; `clouds/` — кеш облаков), `HF_TOKEN` (опционально).
```

- [x] **Step 4: `README.md`** — строку `packages/api` дополнить:

```markdown
| `packages/api` | Rust, Axum 8, sqlx (SQLite) | REST API: `POST /api/annotations`, `GET /api/annotations/{scene_id}`, `GET /api/annotations/{scene_id}/revisions[/{n}]`, `GET /api/scenes`, `GET /api/scenes/{id}/cloud`, `DELETE /api/scenes/{id}`, `GET /api/huggingface/search`, `GET /api/huggingface/datasets/{owner}/{name}/tree`, `POST /api/huggingface/download`; хранилище SQLite + кеш облаков на FS |
```

- [x] **Step 5: полные проверки из корня (отдельными командами)**

Run: `corepack pnpm agent:check` (проверить exit code)
Run: `corepack pnpm -F web test:e2e`
Expected: зелёные; e2e без изменений (UI не менялся).

- [x] **Step 6: коммит, push, PR**

```bash
git add docs/adr.md packages/api/AGENTS.md AGENTS.md README.md docs/superpowers/plans/2026-10-16-huggingface-backend.md docs/superpowers/specs/2026-10-16-huggingface-backend-design.md
git commit -m "#50 Add ADR-012 and refresh docs for HuggingFace backend"
git push -u origin 50-huggingface-backend
```

PR: `gh pr create --title "#50 Add HuggingFace backend client" --body-file <tmp>` с «Closes #50», чек-листом, разделом «Как проверять» (agent:check, e2e, curl: search/tree/download/cloud, примечание про HF_TOKEN). Дождаться CI (`gh pr checks --watch`). Мерж — только по команде пользователя.

---

## Self-review плана (проведён автором)

- **Spec coverage:** миграция 0004 (T1S1), search/tree/download/cloud эндпоинты (T5), идемпотентность (T4 + тесты), пиннинг SHA (T3 current_revision + T4), валидация ext/size (T4), токен не утекает (T3 тест + T5 integration), удаление сцены чистит файл (T1 delete → T5 handler + тест), ServeFile Range-шов (T5S3), ADR+docs (T6). Не-цели (SSE, UI, мультифайл, eviction) не реализуются.
- **Type consistency:** `save_scene_cloud`/`find_scene_by_key`/`scene_cloud_path`/`delete_scene` (T1) используются в T4/T5 с теми же сигнатурами; `HuggingFaceService::new(client, repo, cloud_store)` одинаков в lib.rs и тестах; `build_app(4 аргумента)` — main.rs и все тесты обновлены.
- **Риски:** HF API shape (tags/downloads/lastModified/tree lfs) — покрыто wiremock-фикстурами по реальным ответам; при расхождении с живым API чинится в Raw*-структурах без смены интерфейсов.
