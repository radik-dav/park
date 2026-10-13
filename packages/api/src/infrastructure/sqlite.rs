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
        SqliteAnnotationRepository::connect(&url)
            .await
            .expect("connect")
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
        assert_eq!(
            documents.0, 1,
            "таблица annotation_documents должна существовать"
        );

        connect(&url)
            .await
            .expect("reconnect (миграции идемпотентны)");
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
        let repo = SqliteAnnotationRepository::connect(&url)
            .await
            .expect("connect");

        repo.save(&sample_document("scene-a.pcd"))
            .await
            .expect("save 1");
        repo.save(&sample_document("scene-a.pcd"))
            .await
            .expect("save 2");

        let pool = connect(&url).await.expect("pool");
        let (revision,): (i64,) = sqlx::query_as("SELECT revision FROM annotation_documents")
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
