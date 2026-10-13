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
        assert_eq!(
            documents.0, 1,
            "таблица annotation_documents должна существовать"
        );

        // Повторный connect (миграции идемпотентны).
        connect(&url).await.expect("reconnect");
    }
}
