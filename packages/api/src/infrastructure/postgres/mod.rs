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
        let rows: Vec<SceneRow> = sqlx::query_as(
            "SELECT s.id, s.scene_key, s.file_name, s.format, s.kind, s.source,
                    COALESCE(d.object_count, 0), s.updated_at, s.status
             FROM scenes s
             LEFT JOIN annotation_documents d ON d.scene_id = s.id
             ORDER BY s.updated_at DESC, s.id DESC",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(scene_summary_from_row).collect())
    }

    async fn delete_scene(&self, id: i64) -> Result<Option<String>, RepositoryError> {
        let cloud_path: Option<Option<String>> =
            sqlx::query_scalar("DELETE FROM scenes WHERE id = $1 RETURNING cloud_path")
                .bind(id)
                .fetch_optional(&self.pool)
                .await?;
        cloud_path.ok_or(RepositoryError::NotFound)
    }

    async fn save_scene_cloud(
        &self,
        scene_key: &str,
        file_name: &str,
        format: &str,
        cloud_path: &str,
        hf_revision: &str,
    ) -> Result<SceneSummary, RepositoryError> {
        let now = Utc::now();
        sqlx::query(
            "INSERT INTO scenes
                 (scene_key, file_name, format, source, cloud_path, hf_revision, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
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
        .bind(crate::domain::scene::SCENE_SOURCE_HUGGINGFACE)
        .bind(cloud_path)
        .bind(hf_revision)
        .bind(now)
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
        let row: Option<SceneRow> = sqlx::query_as(
            "SELECT s.id, s.scene_key, s.file_name, s.format, s.kind, s.source,
                    COALESCE(d.object_count, 0), s.updated_at, s.status
             FROM scenes s
             LEFT JOIN annotation_documents d ON d.scene_id = s.id
             WHERE s.scene_key = $1",
        )
        .bind(scene_key)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(scene_summary_from_row))
    }

    async fn scene_cloud_path(&self, id: i64) -> Result<Option<String>, RepositoryError> {
        let cloud_path: Option<Option<String>> =
            sqlx::query_scalar("SELECT cloud_path FROM scenes WHERE id = $1")
                .bind(id)
                .fetch_optional(&self.pool)
                .await?;
        cloud_path.ok_or(RepositoryError::NotFound)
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
        let rows: Vec<(String, String, String)> =
            sqlx::query_as("SELECT id, label, color FROM class_definitions ORDER BY label ASC")
                .fetch_all(&self.pool)
                .await?;
        Ok(rows
            .into_iter()
            .map(|(id, label, color)| ClassDefinition { id, label, color })
            .collect())
    }

    async fn create_class(&self, class: &ClassDefinition) -> Result<(), RepositoryError> {
        let now = Utc::now();
        sqlx::query(
            "INSERT INTO class_definitions (id, label, color, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $4)",
        )
        .bind(&class.id)
        .bind(&class.label)
        .bind(&class.color)
        .bind(now)
        .execute(&self.pool)
        .await
        .map_err(class_write_error)?;
        Ok(())
    }

    async fn update_class(
        &self,
        id: &str,
        label: &str,
        color: &str,
    ) -> Result<(), RepositoryError> {
        let result = sqlx::query(
            "UPDATE class_definitions SET label = $2, color = $3, updated_at = $4 WHERE id = $1",
        )
        .bind(id)
        .bind(label)
        .bind(color)
        .bind(Utc::now())
        .execute(&self.pool)
        .await
        .map_err(class_write_error)?;
        if result.rows_affected() == 0 {
            return Err(RepositoryError::ClassNotFound);
        }
        Ok(())
    }

    async fn delete_class(&self, id: &str) -> Result<(), RepositoryError> {
        let result = sqlx::query("DELETE FROM class_definitions WHERE id = $1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        if result.rows_affected() == 0 {
            return Err(RepositoryError::ClassNotFound);
        }
        Ok(())
    }

    async fn scene_status(&self, scene_id: i64) -> Result<SceneStatus, RepositoryError> {
        let status: Option<String> = sqlx::query_scalar("SELECT status FROM scenes WHERE id = $1")
            .bind(scene_id)
            .fetch_optional(&self.pool)
            .await?;
        let status = status.ok_or(RepositoryError::NotFound)?;
        Ok(SceneStatus::parse(&status).unwrap_or(SceneStatus::Draft))
    }

    async fn transition_scene_status(
        &self,
        scene_id: i64,
        to: SceneStatus,
        actor_id: i64,
        comment: Option<String>,
    ) -> Result<ReviewEvent, RepositoryError> {
        let now = Utc::now();
        let mut tx = self.pool.begin().await?;
        let from_raw: Option<String> =
            sqlx::query_scalar("SELECT status FROM scenes WHERE id = $1 FOR UPDATE")
                .bind(scene_id)
                .fetch_optional(&mut *tx)
                .await?;
        let Some(from_raw) = from_raw else {
            tx.rollback().await?;
            return Err(RepositoryError::NotFound);
        };
        let from = SceneStatus::parse(&from_raw).unwrap_or(SceneStatus::Draft);
        if !SceneStatus::can_transition(from, to) {
            tx.rollback().await?;
            return Err(RepositoryError::InvalidTransition);
        }

        sqlx::query("UPDATE scenes SET status = $2 WHERE id = $1")
            .bind(scene_id)
            .bind(to.as_str())
            .execute(&mut *tx)
            .await?;
        let event_id: i64 = sqlx::query_scalar(
            "INSERT INTO scene_review_events
                 (scene_id, from_status, to_status, actor_id, comment, auto, created_at)
             VALUES ($1, $2, $3, $4, $5, false, $6)
             RETURNING id",
        )
        .bind(scene_id)
        .bind(from.as_str())
        .bind(to.as_str())
        .bind(actor_id)
        .bind(&comment)
        .bind(now)
        .fetch_one(&mut *tx)
        .await?;
        let username: String = sqlx::query_scalar("SELECT username FROM users WHERE id = $1")
            .bind(actor_id)
            .fetch_one(&mut *tx)
            .await?;
        tx.commit().await?;

        Ok(ReviewEvent {
            id: event_id,
            from_status: Some(from),
            to_status: to,
            actor: Some(crate::domain::review::ReviewEventActor {
                id: actor_id,
                username,
            }),
            comment,
            auto: false,
            created_at: now.to_rfc3339(),
        })
    }

    async fn list_review_events(&self, scene_id: i64) -> Result<Vec<ReviewEvent>, RepositoryError> {
        ensure_scene_id_exists(&self.pool, scene_id).await?;
        let rows: Vec<ReviewEventRow> = sqlx::query_as(
            "SELECT e.id, e.from_status, e.to_status, e.actor_id, u.username,
                    e.comment, e.auto, e.created_at
             FROM scene_review_events e
             LEFT JOIN users u ON u.id = e.actor_id
             WHERE e.scene_id = $1
             ORDER BY e.id DESC",
        )
        .bind(scene_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(review_event_from_row).collect())
    }
}

type SceneRow = (
    i64,
    String,
    String,
    String,
    String,
    String,
    i64,
    DateTime<Utc>,
    String,
);

fn scene_summary_from_row(row: SceneRow) -> SceneSummary {
    let (id, scene_key, file_name, format, kind, source, object_count, updated_at, status) = row;
    SceneSummary {
        id,
        scene_key,
        file_name,
        format,
        kind: if kind == "image" {
            SceneKind::Image
        } else {
            SceneKind::PointCloud
        },
        source,
        object_count,
        updated_at: updated_at.to_rfc3339(),
        status: SceneStatus::parse(&status).unwrap_or(SceneStatus::Draft),
    }
}

type ReviewEventRow = (
    i64,
    Option<String>,
    String,
    Option<i64>,
    Option<String>,
    Option<String>,
    bool,
    DateTime<Utc>,
);

fn review_event_from_row(row: ReviewEventRow) -> ReviewEvent {
    let (id, from_status, to_status, actor_id, username, comment, auto, created_at) = row;
    ReviewEvent {
        id,
        from_status: from_status.and_then(|value| SceneStatus::parse(&value)),
        to_status: SceneStatus::parse(&to_status).unwrap_or(SceneStatus::Draft),
        actor: actor_id.map(|id| crate::domain::review::ReviewEventActor {
            id,
            username: username.unwrap_or_default(),
        }),
        comment,
        auto,
        created_at: created_at.to_rfc3339(),
    }
}

fn class_write_error(error: sqlx::Error) -> RepositoryError {
    match error {
        sqlx::Error::Database(database_error) if database_error.is_unique_violation() => {
            RepositoryError::ClassConflict
        }
        error => RepositoryError::Database(error),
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

async fn ensure_scene_id_exists(pool: &PgPool, scene_id: i64) -> Result<(), RepositoryError> {
    let scene: Option<i64> = sqlx::query_scalar("SELECT id FROM scenes WHERE id = $1")
        .bind(scene_id)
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
