pub mod migrations;

use sqlx::{PgPool, postgres::PgPoolOptions};

use crate::application::{
    auth::{AuthError, AuthRepository, async_trait},
    repository::RepositoryError,
};
use crate::domain::user::{Role, User};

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

fn user_from_row(id: i64, username: String, role: &str) -> User {
    let role = Role::parse(role).unwrap_or(Role::Annotator);
    User { id, username, role }
}

#[async_trait]
impl AuthRepository for PostgresAnnotationRepository {
    async fn count_users(&self) -> Result<i64, AuthError> {
        let (count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users")
            .fetch_one(&self.pool)
            .await?;
        Ok(count)
    }

    async fn create_user(
        &self,
        username: &str,
        password_hash: Option<&str>,
        role: Role,
    ) -> Result<User, AuthError> {
        let result = sqlx::query_scalar::<_, i64>(
            "INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3) RETURNING id",
        )
        .bind(username)
        .bind(password_hash)
        .bind(role.as_str())
        .fetch_one(&self.pool)
        .await;

        match result {
            Ok(id) => Ok(User {
                id,
                username: username.to_string(),
                role,
            }),
            Err(sqlx::Error::Database(database_error)) if database_error.is_unique_violation() => {
                Err(AuthError::UserConflict)
            }
            Err(error) => Err(AuthError::Database(error)),
        }
    }

    async fn find_user_with_hash(
        &self,
        username: &str,
    ) -> Result<Option<(User, Option<String>)>, AuthError> {
        let row: Option<(i64, String, Option<String>, String)> = sqlx::query_as(
            "SELECT id, username, password_hash, role FROM users WHERE username = $1",
        )
        .bind(username)
        .fetch_optional(&self.pool)
        .await?;

        Ok(row.map(|(id, username, password_hash, role)| {
            (user_from_row(id, username, &role), password_hash)
        }))
    }

    async fn insert_session(
        &self,
        token_sha256: &str,
        user_id: i64,
        expires_at: &str,
    ) -> Result<(), AuthError> {
        sqlx::query(
            "INSERT INTO sessions (token_sha256, user_id, expires_at) \
             VALUES ($1, $2, $3::TIMESTAMPTZ)",
        )
        .bind(token_sha256)
        .bind(user_id)
        .bind(expires_at)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn find_session(&self, token_sha256: &str) -> Result<Option<User>, AuthError> {
        let row: Option<(i64, String, String)> = sqlx::query_as(
            "SELECT u.id, u.username, u.role
             FROM sessions s JOIN users u ON u.id = s.user_id
             WHERE s.token_sha256 = $1 AND s.expires_at > now()",
        )
        .bind(token_sha256)
        .fetch_optional(&self.pool)
        .await?;

        Ok(row.map(|(id, username, role)| user_from_row(id, username, &role)))
    }

    async fn delete_session(&self, token_sha256: &str) -> Result<(), AuthError> {
        sqlx::query("DELETE FROM sessions WHERE token_sha256 = $1")
            .bind(token_sha256)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    async fn list_users(&self) -> Result<Vec<User>, AuthError> {
        let rows: Vec<(i64, String, String)> =
            sqlx::query_as("SELECT id, username, role FROM users ORDER BY username ASC")
                .fetch_all(&self.pool)
                .await?;

        Ok(rows
            .into_iter()
            .map(|(id, username, role)| user_from_row(id, username, &role))
            .collect())
    }
}
