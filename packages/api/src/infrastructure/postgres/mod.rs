pub mod migrations;

use sqlx::{PgPool, postgres::PgPoolOptions};

use crate::application::repository::RepositoryError;

#[derive(Clone, Debug)]
pub struct PostgresAnnotationRepository {
    pool: PgPool,
    revision_limit: u32,
}

impl PostgresAnnotationRepository {
    pub async fn connect(database_url: &str, revision_limit: u32) -> Result<Self, RepositoryError> {
        if !database_url.starts_with("postgres://") && !database_url.starts_with("postgresql://") {
            return Err(RepositoryError::UnsupportedDatabaseUrl);
        }
        let pool = PgPoolOptions::new()
            .max_connections(5)
            .connect(database_url)
            .await?;
        Self::from_pool(pool, revision_limit).await
    }

    pub async fn from_pool(pool: PgPool, revision_limit: u32) -> Result<Self, RepositoryError> {
        ensure_schema(&pool).await?;
        Ok(Self {
            pool,
            revision_limit,
        })
    }
}

async fn ensure_schema(pool: &PgPool) -> Result<(), RepositoryError> {
    let scenes: Option<String> = sqlx::query_scalar("SELECT to_regclass('scenes')::text")
        .fetch_one(pool)
        .await?;
    if scenes.is_none() {
        return Err(RepositoryError::SchemaNotInitialized);
    }
    Ok(())
}
