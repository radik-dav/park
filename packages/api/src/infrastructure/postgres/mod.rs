pub mod migrations;

use chrono::{DateTime, Utc};
use serde_json::Value;
use sqlx::{PgPool, postgres::PgPoolOptions};

use crate::application::{
    auth::{AuthError, AuthRepository, async_trait},
    repository::{AnnotationRepository, RepositoryError},
};
use crate::domain::class_definition::ClassDefinition;
use crate::domain::review::{ReviewEvent, SceneStatus};
use crate::domain::scene::{RevisionSummary, SceneKind, SceneSummary, extract_scene_meta};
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
impl AnnotationRepository for PostgresAnnotationRepository {
    async fn save(
        &self,
        document: &Value,
        actor_id: Option<i64>,
    ) -> Result<Value, RepositoryError> {
        let meta = extract_scene_meta(document).ok_or(RepositoryError::MissingSceneId)?;
        let object_count = document
            .get("objects")
            .and_then(Value::as_array)
            .map_or(0, |objects| objects.len() as i64);
        let format_version = document.get("formatVersion").and_then(Value::as_str);
        let kind = match meta.kind {
            SceneKind::PointCloud => "point_cloud",
            SceneKind::Image => "image",
        };
        let now = Utc::now();
        let mut tx = self.pool.begin().await?;

        sqlx::query(
            "INSERT INTO scenes
                 (scene_key, file_name, format, kind, format_version, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $6)
             ON CONFLICT(scene_key) DO UPDATE SET
                 file_name = excluded.file_name,
                 format = excluded.format,
                 kind = excluded.kind,
                 format_version = excluded.format_version,
                 updated_at = excluded.updated_at",
        )
        .bind(&meta.scene_key)
        .bind(&meta.file_name)
        .bind(&meta.format)
        .bind(kind)
        .bind(format_version)
        .bind(now)
        .execute(&mut *tx)
        .await?;

        let (scene_id, scene_status): (i64, String) =
            sqlx::query_as("SELECT id, status FROM scenes WHERE scene_key = $1 FOR UPDATE")
                .bind(&meta.scene_key)
                .fetch_one(&mut *tx)
                .await?;

        let revision: i64 = sqlx::query_scalar(
            "INSERT INTO annotation_documents
                 (scene_id, document, revision, object_count, updated_at)
             VALUES ($1, $2, 1, $3, $4)
             ON CONFLICT(scene_id) DO UPDATE SET
                 document = excluded.document,
                 revision = annotation_documents.revision + 1,
                 object_count = excluded.object_count,
                 updated_at = excluded.updated_at
             RETURNING revision",
        )
        .bind(scene_id)
        .bind(document)
        .bind(object_count)
        .bind(now)
        .fetch_one(&mut *tx)
        .await?;

        sqlx::query(
            "INSERT INTO annotation_revisions
                 (scene_id, revision, document, object_count, created_at)
             VALUES ($1, $2, $3, $4, $5)",
        )
        .bind(scene_id)
        .bind(revision)
        .bind(document)
        .bind(object_count)
        .bind(now)
        .execute(&mut *tx)
        .await?;

        if self.revision_limit > 0 {
            let threshold = revision - i64::from(self.revision_limit);
            sqlx::query("DELETE FROM annotation_revisions WHERE scene_id = $1 AND revision <= $2")
                .bind(scene_id)
                .bind(threshold)
                .execute(&mut *tx)
                .await?;
        }

        if scene_status != SceneStatus::Draft.as_str() {
            sqlx::query("UPDATE scenes SET status = 'draft' WHERE id = $1")
                .bind(scene_id)
                .execute(&mut *tx)
                .await?;
            sqlx::query(
                "INSERT INTO scene_review_events
                     (scene_id, from_status, to_status, actor_id, comment, auto, created_at)
                 VALUES ($1, $2, 'draft', $3, NULL, true, $4)",
            )
            .bind(scene_id)
            .bind(&scene_status)
            .bind(actor_id)
            .bind(now)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        Ok(document.clone())
    }

    async fn load(&self, scene_key: &str) -> Result<Value, RepositoryError> {
        let document: Option<Value> = sqlx::query_scalar(
            "SELECT d.document
             FROM annotation_documents d
             JOIN scenes s ON s.id = d.scene_id
             WHERE s.scene_key = $1",
        )
        .bind(scene_key)
        .fetch_optional(&self.pool)
        .await?;
        document.ok_or(RepositoryError::NotFound)
    }

    async fn list_scenes(&self) -> Result<Vec<SceneSummary>, RepositoryError> {
        todo!("Task 5: PostgreSQL scene registry")
    }

    async fn delete_scene(&self, _id: i64) -> Result<Option<String>, RepositoryError> {
        todo!("Task 5: PostgreSQL scene deletion")
    }

    async fn save_scene_cloud(
        &self,
        _scene_key: &str,
        _file_name: &str,
        _format: &str,
        _cloud_path: &str,
        _hf_revision: &str,
    ) -> Result<SceneSummary, RepositoryError> {
        todo!("Task 5: PostgreSQL cloud scenes")
    }

    async fn find_scene_by_key(
        &self,
        _scene_key: &str,
    ) -> Result<Option<SceneSummary>, RepositoryError> {
        todo!("Task 5: PostgreSQL scene lookup")
    }

    async fn scene_cloud_path(&self, _id: i64) -> Result<Option<String>, RepositoryError> {
        todo!("Task 5: PostgreSQL scene cloud path")
    }

    async fn list_revisions(
        &self,
        scene_key: &str,
    ) -> Result<Vec<RevisionSummary>, RepositoryError> {
        ensure_scene_exists(&self.pool, scene_key).await?;
        let rows: Vec<(i64, i64, DateTime<Utc>)> = sqlx::query_as(
            "SELECT r.revision, r.object_count, r.created_at
             FROM annotation_revisions r
             JOIN scenes s ON s.id = r.scene_id
             WHERE s.scene_key = $1
             ORDER BY r.revision DESC",
        )
        .bind(scene_key)
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|(revision, object_count, created_at)| RevisionSummary {
                revision,
                object_count,
                updated_at: created_at.to_rfc3339(),
            })
            .collect())
    }

    async fn load_revision(
        &self,
        scene_key: &str,
        revision: i64,
    ) -> Result<Value, RepositoryError> {
        ensure_scene_exists(&self.pool, scene_key).await?;
        let document: Option<Value> = sqlx::query_scalar(
            "SELECT r.document
             FROM annotation_revisions r
             JOIN scenes s ON s.id = r.scene_id
             WHERE s.scene_key = $1 AND r.revision = $2",
        )
        .bind(scene_key)
        .bind(revision)
        .fetch_optional(&self.pool)
        .await?;
        document.ok_or(RepositoryError::RevisionNotFound)
    }

    async fn list_classes(&self) -> Result<Vec<ClassDefinition>, RepositoryError> {
        todo!("Task 5: PostgreSQL classes")
    }

    async fn create_class(&self, _class: &ClassDefinition) -> Result<(), RepositoryError> {
        todo!("Task 5: PostgreSQL classes")
    }

    async fn update_class(
        &self,
        _id: &str,
        _label: &str,
        _color: &str,
    ) -> Result<(), RepositoryError> {
        todo!("Task 5: PostgreSQL classes")
    }

    async fn delete_class(&self, _id: &str) -> Result<(), RepositoryError> {
        todo!("Task 5: PostgreSQL classes")
    }

    async fn scene_status(&self, _scene_id: i64) -> Result<SceneStatus, RepositoryError> {
        todo!("Task 5: PostgreSQL review workflow")
    }

    async fn transition_scene_status(
        &self,
        _scene_id: i64,
        _to: SceneStatus,
        _actor_id: i64,
        _comment: Option<String>,
    ) -> Result<ReviewEvent, RepositoryError> {
        todo!("Task 5: PostgreSQL review workflow")
    }

    async fn list_review_events(
        &self,
        _scene_id: i64,
    ) -> Result<Vec<ReviewEvent>, RepositoryError> {
        todo!("Task 5: PostgreSQL review workflow")
    }
}

async fn ensure_scene_exists(pool: &PgPool, scene_key: &str) -> Result<(), RepositoryError> {
    let scene: Option<i64> = sqlx::query_scalar("SELECT id FROM scenes WHERE scene_key = $1")
        .bind(scene_key)
        .fetch_optional(pool)
        .await?;
    scene.ok_or(RepositoryError::NotFound)?;
    Ok(())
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
