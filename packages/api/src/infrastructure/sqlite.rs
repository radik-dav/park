use std::str::FromStr;
use std::time::Duration;

use chrono::Utc;
use serde_json::Value;
use sqlx::{
    SqlitePool,
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions},
};

use crate::application::auth::{AuthError, AuthRepository, SessionIdentity};
use crate::application::repository::{AnnotationRepository, RepositoryError, async_trait};
use crate::domain::class_definition::ClassDefinition;
use crate::domain::review::{ReviewEvent, ReviewEventActor, SceneStatus};
use crate::domain::scene::{
    RevisionSummary, SCENE_SOURCE_HUGGINGFACE, SceneKind, SceneSummary, extract_scene_meta,
};
use crate::domain::user::{Role, User};

/// Переменная окружения: таймаут ожидания освобождения занятой БД, мс.
const BUSY_TIMEOUT_ENV: &str = "PCA_SQLITE_BUSY_TIMEOUT_MS";
/// Дефолт busy_timeout — запись ждёт освобождения писателя вместо мгновенного SQLITE_BUSY.
const BUSY_TIMEOUT_DEFAULT_MS: u64 = 5000;

pub(crate) fn parse_busy_timeout_ms(raw: &str) -> Option<u64> {
    let value = raw.trim().parse::<u64>().ok()?;
    (value > 0).then_some(value)
}

/// Таймаут ожидания занятой SQLite из env (`PCA_SQLITE_BUSY_TIMEOUT_MS`),
/// дефолт 5000 мс. Невалидное значение — warn и дефолт.
fn busy_timeout_from_env() -> Duration {
    let raw = std::env::var(BUSY_TIMEOUT_ENV).ok();
    match raw.as_deref().map(parse_busy_timeout_ms) {
        Some(Some(ms)) => Duration::from_millis(ms),
        Some(None) => {
            tracing::warn!(
                env = BUSY_TIMEOUT_ENV,
                value = raw.as_deref().unwrap_or_default(),
                "Невалидный busy_timeout, используется дефолт {BUSY_TIMEOUT_DEFAULT_MS} мс"
            );
            Duration::from_millis(BUSY_TIMEOUT_DEFAULT_MS)
        }
        None => Duration::from_millis(BUSY_TIMEOUT_DEFAULT_MS),
    }
}

/// Открывает (при необходимости создаёт) SQLite-пул и применяет миграции.
/// WAL + foreign_keys — см. спеку 2026-10-09-sqlite-storage-design.md.
pub async fn connect(database_url: &str) -> Result<SqlitePool, RepositoryError> {
    let options = SqliteConnectOptions::from_str(database_url)?
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .busy_timeout(busy_timeout_from_env())
        .foreign_keys(true);

    let pool = SqlitePoolOptions::new()
        .max_connections(5)
        .connect_with(options)
        .await?;

    sqlx::migrate!("./migrations").run(&pool).await?;
    backfill_missing_revisions(&pool).await?;

    Ok(pool)
}

/// Бэкфилл истории для БД времён до 0003: каждый документ без ревизий получает
/// одну — текущее содержимое с текущим номером. Идемпотентно, вызывается при каждом connect.
async fn backfill_missing_revisions(pool: &SqlitePool) -> Result<(), RepositoryError> {
    sqlx::query(
        "INSERT INTO annotation_revisions (scene_id, revision, document, object_count, created_at)
         SELECT d.scene_id, d.revision, d.document, d.object_count, d.updated_at
         FROM annotation_documents d
         WHERE NOT EXISTS (
             SELECT 1 FROM annotation_revisions r WHERE r.scene_id = d.scene_id
         )",
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// SQLite-реализация `AnnotationRepository` (sqlx, runtime-запросы).
#[derive(Clone, Debug)]
pub struct SqliteAnnotationRepository {
    pool: SqlitePool,
    /// Лимит глубины истории (0 = безлимит).
    revision_limit: u32,
}

impl SqliteAnnotationRepository {
    /// Подключается к БД по URL (`sqlite:./storage/pca.db`), применяет миграции и бэкфилл ревизий.
    pub async fn connect(database_url: &str, revision_limit: u32) -> Result<Self, RepositoryError> {
        Ok(Self {
            pool: connect(database_url).await?,
            revision_limit,
        })
    }
}

#[async_trait]
impl AnnotationRepository for SqliteAnnotationRepository {
    async fn save(
        &self,
        document: &Value,
        actor_id: Option<i64>,
    ) -> Result<Value, RepositoryError> {
        let meta = extract_scene_meta(document).ok_or(RepositoryError::MissingSceneId)?;
        let document_json = serde_json::to_string(document).map_err(RepositoryError::Serialize)?;
        let object_count = document
            .get("objects")
            .and_then(Value::as_array)
            .map_or(0, |objects| objects.len() as i64);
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

        let (scene_id, scene_status): (i64, String) =
            sqlx::query_as("SELECT id, status FROM scenes WHERE scene_key = ?1")
                .bind(&meta.scene_key)
                .fetch_one(&mut *tx)
                .await?;

        sqlx::query(
            "INSERT INTO annotation_documents (scene_id, document, revision, object_count, updated_at)
             VALUES (?1, ?2, 1, ?3, ?4)
             ON CONFLICT(scene_id) DO UPDATE SET
                 document = excluded.document,
                 revision = annotation_documents.revision + 1,
                 object_count = excluded.object_count,
                 updated_at = excluded.updated_at",
        )
        .bind(scene_id)
        .bind(&document_json)
        .bind(object_count)
        .bind(&now)
        .execute(&mut *tx)
        .await?;

        let revision: i64 =
            sqlx::query_scalar("SELECT revision FROM annotation_documents WHERE scene_id = ?1")
                .bind(scene_id)
                .fetch_one(&mut *tx)
                .await?;

        sqlx::query(
            "INSERT INTO annotation_revisions (scene_id, revision, document, object_count, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
        )
        .bind(scene_id)
        .bind(revision)
        .bind(&document_json)
        .bind(object_count)
        .bind(&now)
        .execute(&mut *tx)
        .await?;

        if self.revision_limit > 0 {
            // threshold <= 0 — чистить нечего, условие не сработает.
            let threshold = revision - i64::from(self.revision_limit);
            sqlx::query("DELETE FROM annotation_revisions WHERE scene_id = ?1 AND revision <= ?2")
                .bind(scene_id)
                .bind(threshold)
                .execute(&mut *tx)
                .await?;
        }

        // Автосброс review-статуса (issue #59): правка не-draft сцены возвращает
        // её в draft с системным событием — в той же транзакции, что и сохранение.
        if scene_status != SceneStatus::Draft.as_str() {
            sqlx::query("UPDATE scenes SET status = 'draft' WHERE id = ?1")
                .bind(scene_id)
                .execute(&mut *tx)
                .await?;

            sqlx::query(
                "INSERT INTO scene_review_events (scene_id, from_status, to_status, actor_id, comment, auto, created_at)
                 VALUES (?1, ?2, 'draft', ?3, NULL, 1, ?4)",
            )
            .bind(scene_id)
            .bind(&scene_status)
            .bind(actor_id)
            .bind(&now)
            .execute(&mut *tx)
            .await?;
        }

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

    async fn list_scenes(&self) -> Result<Vec<SceneSummary>, RepositoryError> {
        let rows: Vec<SceneRow> = sqlx::query_as(
            "SELECT s.id, s.scene_key, s.file_name, s.format, s.source,
                    COALESCE(d.object_count, 0), s.updated_at, s.status, d.document
             FROM scenes s
             LEFT JOIN annotation_documents d ON d.scene_id = s.id
             ORDER BY s.updated_at DESC",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(rows.into_iter().map(scene_summary_from_row).collect())
    }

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
        let row: Option<SceneRow> = sqlx::query_as(
            "SELECT s.id, s.scene_key, s.file_name, s.format, s.source,
                    COALESCE(d.object_count, 0), s.updated_at, s.status, d.document
             FROM scenes s
             LEFT JOIN annotation_documents d ON d.scene_id = s.id
             WHERE s.scene_key = ?1",
        )
        .bind(scene_key)
        .fetch_optional(&self.pool)
        .await?;

        Ok(row.map(scene_summary_from_row))
    }

    async fn scene_cloud_path(&self, id: i64) -> Result<Option<String>, RepositoryError> {
        let row: Option<(Option<String>,)> =
            sqlx::query_as("SELECT cloud_path FROM scenes WHERE id = ?1")
                .bind(id)
                .fetch_optional(&self.pool)
                .await?;

        row.map(|(path,)| path).ok_or(RepositoryError::NotFound)
    }

    async fn list_revisions(
        &self,
        scene_key: &str,
    ) -> Result<Vec<RevisionSummary>, RepositoryError> {
        let scene: Option<(i64,)> = sqlx::query_as("SELECT id FROM scenes WHERE scene_key = ?1")
            .bind(scene_key)
            .fetch_optional(&self.pool)
            .await?;
        scene.ok_or(RepositoryError::NotFound)?;

        let rows: Vec<(i64, i64, String)> = sqlx::query_as(
            "SELECT r.revision, r.object_count, r.created_at
             FROM annotation_revisions r
             JOIN scenes s ON s.id = r.scene_id
             WHERE s.scene_key = ?1
             ORDER BY r.revision DESC",
        )
        .bind(scene_key)
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|(revision, object_count, updated_at)| RevisionSummary {
                revision,
                object_count,
                updated_at,
            })
            .collect())
    }

    async fn load_revision(
        &self,
        scene_key: &str,
        revision: i64,
    ) -> Result<Value, RepositoryError> {
        let scene: Option<(i64,)> = sqlx::query_as("SELECT id FROM scenes WHERE scene_key = ?1")
            .bind(scene_key)
            .fetch_optional(&self.pool)
            .await?;
        scene.ok_or(RepositoryError::NotFound)?;

        let row: Option<(String,)> = sqlx::query_as(
            "SELECT r.document
             FROM annotation_revisions r
             JOIN scenes s ON s.id = r.scene_id
             WHERE s.scene_key = ?1 AND r.revision = ?2",
        )
        .bind(scene_key)
        .bind(revision)
        .fetch_optional(&self.pool)
        .await?;

        let (document_json,) = row.ok_or(RepositoryError::RevisionNotFound)?;
        serde_json::from_str(&document_json).map_err(RepositoryError::Deserialize)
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
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT INTO class_definitions (id, label, color, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?4)",
        )
        .bind(&class.id)
        .bind(&class.label)
        .bind(&class.color)
        .bind(&now)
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
        let now = Utc::now().to_rfc3339();
        let result = sqlx::query(
            "UPDATE class_definitions SET label = ?2, color = ?3, updated_at = ?4 WHERE id = ?1",
        )
        .bind(id)
        .bind(label)
        .bind(color)
        .bind(&now)
        .execute(&self.pool)
        .await
        .map_err(class_write_error)?;

        if result.rows_affected() == 0 {
            return Err(RepositoryError::ClassNotFound);
        }
        Ok(())
    }

    async fn delete_class(&self, id: &str) -> Result<(), RepositoryError> {
        let result = sqlx::query("DELETE FROM class_definitions WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;

        if result.rows_affected() == 0 {
            return Err(RepositoryError::ClassNotFound);
        }
        Ok(())
    }

    async fn scene_status(&self, scene_id: i64) -> Result<SceneStatus, RepositoryError> {
        let row: Option<(String,)> = sqlx::query_as("SELECT status FROM scenes WHERE id = ?1")
            .bind(scene_id)
            .fetch_optional(&self.pool)
            .await?;

        let (status,) = row.ok_or(RepositoryError::NotFound)?;
        // CHECK-констрейнт миграции 0007 гарантирует валидность; fallback — draft.
        Ok(SceneStatus::parse(&status).unwrap_or(SceneStatus::Draft))
    }

    async fn transition_scene_status(
        &self,
        scene_id: i64,
        to: SceneStatus,
        actor_id: i64,
        comment: Option<String>,
    ) -> Result<ReviewEvent, RepositoryError> {
        let now = Utc::now().to_rfc3339();
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;

        let row: Option<(String,)> = sqlx::query_as("SELECT status FROM scenes WHERE id = ?1")
            .bind(scene_id)
            .fetch_optional(&mut *tx)
            .await?;
        let Some((from_raw,)) = row else {
            tx.rollback().await?;
            return Err(RepositoryError::NotFound);
        };
        let from = SceneStatus::parse(&from_raw).unwrap_or(SceneStatus::Draft);

        if !SceneStatus::can_transition(from, to) {
            tx.rollback().await?;
            return Err(RepositoryError::InvalidTransition);
        }

        sqlx::query("UPDATE scenes SET status = ?2 WHERE id = ?1")
            .bind(scene_id)
            .bind(to.as_str())
            .execute(&mut *tx)
            .await?;

        let event_id: i64 = sqlx::query_scalar(
            "INSERT INTO scene_review_events (scene_id, from_status, to_status, actor_id, comment, auto, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6)
             RETURNING id",
        )
        .bind(scene_id)
        .bind(from.as_str())
        .bind(to.as_str())
        .bind(actor_id)
        .bind(&comment)
        .bind(&now)
        .fetch_one(&mut *tx)
        .await?;

        let username: String = sqlx::query_scalar("SELECT username FROM users WHERE id = ?1")
            .bind(actor_id)
            .fetch_one(&mut *tx)
            .await?;

        tx.commit().await?;

        Ok(ReviewEvent {
            id: event_id,
            from_status: Some(from),
            to_status: to,
            actor: Some(ReviewEventActor {
                id: actor_id,
                username,
            }),
            comment,
            auto: false,
            created_at: now,
        })
    }

    async fn list_review_events(&self, scene_id: i64) -> Result<Vec<ReviewEvent>, RepositoryError> {
        let scene: Option<(i64,)> = sqlx::query_as("SELECT id FROM scenes WHERE id = ?1")
            .bind(scene_id)
            .fetch_optional(&self.pool)
            .await?;
        scene.ok_or(RepositoryError::NotFound)?;

        let rows: Vec<ReviewEventRow> = sqlx::query_as(
            "SELECT e.id, e.from_status, e.to_status, e.actor_id, u.username, e.comment, e.auto, e.created_at
             FROM scene_review_events e
             LEFT JOIN users u ON u.id = e.actor_id
             WHERE e.scene_id = ?1
             ORDER BY e.id DESC",
        )
        .bind(scene_id)
        .fetch_all(&self.pool)
        .await?;

        Ok(rows.into_iter().map(review_event_from_row).collect())
    }
}

/// Строка реестра сцен (общая для list_scenes/find_scene_by_key).
type SceneRow = (
    i64,
    String,
    String,
    String,
    String,
    i64,
    String,
    String,
    Option<String>,
);

fn scene_summary_from_row(row: SceneRow) -> SceneSummary {
    let (id, scene_key, file_name, format, source, object_count, updated_at, status, document) =
        row;
    // До появления аннотаций сцена создаётся только HF-импортом облака.
    let kind = document
        .as_deref()
        .and_then(|json| serde_json::from_str::<Value>(json).ok())
        .as_ref()
        .and_then(extract_scene_meta)
        .map_or(SceneKind::PointCloud, |meta| meta.kind);

    SceneSummary {
        id,
        scene_key,
        file_name,
        format,
        kind,
        source,
        object_count,
        updated_at,
        // CHECK-констрейнт миграции 0007 гарантирует валидность; fallback — draft.
        status: SceneStatus::parse(&status).unwrap_or(SceneStatus::Draft),
    }
}

/// Строка истории статусов: actor_id/username NULL — системное событие (CLI-импорт).
type ReviewEventRow = (
    i64,
    Option<String>,
    String,
    Option<i64>,
    Option<String>,
    Option<String>,
    i64,
    String,
);

fn review_event_from_row(row: ReviewEventRow) -> ReviewEvent {
    let (id, from_status, to_status, actor_id, username, comment, auto, created_at) = row;
    ReviewEvent {
        id,
        from_status: from_status.and_then(|value| SceneStatus::parse(&value)),
        // to_status NOT NULL; невалидное значение возможно только при ручной порче БД.
        to_status: SceneStatus::parse(&to_status).unwrap_or(SceneStatus::Draft),
        actor: actor_id.map(|id| ReviewEventActor {
            id,
            username: username.unwrap_or_default(),
        }),
        comment,
        auto: auto != 0,
        created_at,
    }
}

fn user_from_row(id: i64, username: String, role: &str) -> User {
    // role проверяется CHECK-констрейнтом миграции 0006; parse здесь не может упасть,
    // но паниковать не хотим — деградируем до annotator (минимум прав).
    let role = Role::parse(role).unwrap_or(Role::Annotator);
    User { id, username, role }
}

#[async_trait]
impl AuthRepository for SqliteAnnotationRepository {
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
        let result =
            sqlx::query("INSERT INTO users (username, password_hash, role) VALUES (?1, ?2, ?3)")
                .bind(username)
                .bind(password_hash)
                .bind(role.as_str())
                .execute(&self.pool)
                .await;

        match result {
            Ok(done) => Ok(User {
                id: done.last_insert_rowid(),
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
            "SELECT id, username, password_hash, role FROM users WHERE username = ?1",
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
        sqlx::query("INSERT INTO sessions (token_sha256, user_id, expires_at) VALUES (?1, ?2, ?3)")
            .bind(token_sha256)
            .bind(user_id)
            .bind(expires_at)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    async fn find_session(&self, token_sha256: &str) -> Result<Option<SessionIdentity>, AuthError> {
        let row: Option<(i64, String, String, String)> = sqlx::query_as(
            "SELECT u.id, u.username, u.role, s.expires_at
             FROM sessions s JOIN users u ON u.id = s.user_id
             WHERE s.token_sha256 = ?1 AND s.expires_at > datetime('now')",
        )
        .bind(token_sha256)
        .fetch_optional(&self.pool)
        .await?;

        Ok(row.map(|(id, username, role, expires_at)| SessionIdentity {
            user: user_from_row(id, username, &role),
            expires_at,
        }))
    }

    async fn delete_session(&self, token_sha256: &str) -> Result<(), AuthError> {
        sqlx::query("DELETE FROM sessions WHERE token_sha256 = ?1")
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

/// UNIQUE-конфликт (id или label) → ClassConflict, остальное — как есть.
fn class_write_error(error: sqlx::Error) -> RepositoryError {
    match &error {
        sqlx::Error::Database(database_error) if database_error.is_unique_violation() => {
            RepositoryError::ClassConflict
        }
        _ => RepositoryError::Database(error),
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

    async fn test_repo_with_limit(
        dir: &tempfile::TempDir,
        limit: u32,
    ) -> SqliteAnnotationRepository {
        let url = format!("sqlite:{}", dir.path().join("test.db").display());
        SqliteAnnotationRepository::connect(&url, limit)
            .await
            .expect("connect")
    }

    async fn test_repo(dir: &tempfile::TempDir) -> SqliteAnnotationRepository {
        test_repo_with_limit(dir, 50).await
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
        let revisions: (i64,) = sqlx::query_as(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'annotation_revisions'",
        )
        .fetch_one(&pool)
        .await
        .expect("query revisions");

        assert_eq!(scenes.0, 1, "таблица scenes должна существовать");
        assert_eq!(
            documents.0, 1,
            "таблица annotation_documents должна существовать"
        );
        assert_eq!(
            revisions.0, 1,
            "таблица annotation_revisions должна существовать"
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

        let saved = repo.save(&document, None).await.expect("save");
        assert_eq!(saved, document);

        let loaded = repo.load("scene-a.pcd").await.expect("load");
        assert_eq!(loaded, document);
    }

    #[tokio::test]
    async fn save_twice_increments_revision() {
        let dir = tempfile::tempdir().expect("tempdir");
        let url = format!("sqlite:{}", dir.path().join("test.db").display());
        let repo = SqliteAnnotationRepository::connect(&url, 50)
            .await
            .expect("connect");

        repo.save(&sample_document("scene-a.pcd"), None)
            .await
            .expect("save 1");
        repo.save(&sample_document("scene-a.pcd"), None)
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

        let error = repo.save(&broken, None).await.expect_err("must fail");

        assert!(matches!(error, RepositoryError::MissingSceneId));
    }

    fn sample_document_with_objects(relative_path: &str, object_count: usize) -> Value {
        json!({
            "formatVersion": "1.0.0",
            "scene": {
                "id": relative_path,
                "name": relative_path,
                "sourcePointCloud": { "relativePath": relative_path, "format": "pcd" },
                "metadata": { "lengthUnit": "m", "upAxis": "z" }
            },
            "objects": (0..object_count).map(|index| json!({ "id": format!("cuboid-{index}") })).collect::<Vec<_>>()
        })
    }

    #[tokio::test]
    async fn list_scenes_returns_saved_scenes_with_object_count() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        repo.save(&sample_document_with_objects("alpha.pcd", 2), None)
            .await
            .expect("save alpha");
        repo.save(&sample_document_with_objects("beta.pcd", 5), None)
            .await
            .expect("save beta");

        let scenes = repo.list_scenes().await.expect("list");

        assert_eq!(scenes.len(), 2);
        let alpha = scenes
            .iter()
            .find(|scene| scene.scene_key == "alpha.pcd")
            .expect("alpha");
        assert_eq!(alpha.object_count, 2);
        assert_eq!(alpha.source, "local-file");
        assert_eq!(alpha.file_name, "alpha.pcd");
        let beta = scenes
            .iter()
            .find(|scene| scene.scene_key == "beta.pcd")
            .expect("beta");
        assert_eq!(beta.object_count, 5);
    }

    #[tokio::test]
    async fn delete_scene_removes_scene_and_document() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        repo.save(&sample_document("gone.pcd"), None)
            .await
            .expect("save");
        let scenes = repo.list_scenes().await.expect("list");
        let id = scenes[0].id;

        repo.delete_scene(id).await.expect("delete");

        assert!(repo.list_scenes().await.expect("list").is_empty());
        let error = repo.load("gone.pcd").await.expect_err("must fail");
        assert!(matches!(error, RepositoryError::NotFound));
    }

    #[tokio::test]
    async fn delete_unknown_scene_returns_not_found() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        let error = repo.delete_scene(42).await.expect_err("must fail");

        assert!(matches!(error, RepositoryError::NotFound));
    }

    fn valid_object(index: usize) -> Value {
        json!({
            "id": format!("cuboid-{index}"),
            "class": { "label": "Объект" },
            "shape": {
                "type": "cuboid",
                "cuboid": {
                    "center": { "x": 0.0, "y": 0.0, "z": 0.0 },
                    "size": { "x": 1.0, "y": 1.0, "z": 1.0 },
                    "rotation": { "type": "euler-xyz-radians", "eulerXyz": { "x": 0.0, "y": 0.0, "z": 0.0 } }
                }
            }
        })
    }

    fn document_with_objects(relative_path: &str, object_count: usize) -> Value {
        json!({
            "formatVersion": "1.0.0",
            "scene": {
                "id": relative_path,
                "name": relative_path,
                "sourcePointCloud": { "relativePath": relative_path, "format": "pcd" },
                "metadata": { "lengthUnit": "m", "upAxis": "z" }
            },
            "objects": (0..object_count).map(valid_object).collect::<Vec<_>>()
        })
    }

    #[tokio::test]
    async fn save_keeps_every_revision_with_exact_document() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;
        let v1 = document_with_objects("scene-a.pcd", 0);
        let v2 = document_with_objects("scene-a.pcd", 1);
        let v3 = document_with_objects("scene-a.pcd", 2);

        repo.save(&v1, None).await.expect("save 1");
        repo.save(&v2, None).await.expect("save 2");
        repo.save(&v3, None).await.expect("save 3");

        let revisions = repo.list_revisions("scene-a.pcd").await.expect("list");
        assert_eq!(revisions.len(), 3);
        assert_eq!(revisions[0].revision, 3, "сортировка DESC: новейшая первая");
        assert_eq!(revisions[0].object_count, 2);
        assert_eq!(revisions[2].revision, 1);

        assert_eq!(
            repo.load_revision("scene-a.pcd", 1).await.expect("rev 1"),
            v1
        );
        assert_eq!(
            repo.load_revision("scene-a.pcd", 2).await.expect("rev 2"),
            v2
        );
        // Текущий документ — последняя ревизия.
        assert_eq!(repo.load("scene-a.pcd").await.expect("load"), v3);
    }

    #[tokio::test]
    async fn revisions_are_pruned_to_limit() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo_with_limit(&dir, 2).await;

        for count in 0..3 {
            repo.save(&document_with_objects("scene-a.pcd", count), None)
                .await
                .expect("save");
        }

        let revisions = repo.list_revisions("scene-a.pcd").await.expect("list");
        assert_eq!(
            revisions.iter().map(|r| r.revision).collect::<Vec<_>>(),
            vec![3, 2],
            "при limit=2 остаются две новейшие ревизии"
        );
        let error = repo
            .load_revision("scene-a.pcd", 1)
            .await
            .expect_err("pruned");
        assert!(matches!(error, RepositoryError::RevisionNotFound));
    }

    #[tokio::test]
    async fn zero_limit_disables_pruning() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo_with_limit(&dir, 0).await;

        for count in 0..3 {
            repo.save(&document_with_objects("scene-a.pcd", count), None)
                .await
                .expect("save");
        }

        let revisions = repo.list_revisions("scene-a.pcd").await.expect("list");
        assert_eq!(revisions.len(), 3, "limit=0 — безлимитная история");
    }

    #[tokio::test]
    async fn revisions_of_unknown_scene_return_not_found() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        let list_error = repo
            .list_revisions("missing.pcd")
            .await
            .expect_err("must fail");
        assert!(matches!(list_error, RepositoryError::NotFound));
        let load_error = repo
            .load_revision("missing.pcd", 1)
            .await
            .expect_err("must fail");
        assert!(matches!(load_error, RepositoryError::NotFound));
    }

    #[tokio::test]
    async fn delete_scene_removes_revisions() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        repo.save(&document_with_objects("gone.pcd", 0), None)
            .await
            .expect("save 1");
        repo.save(&document_with_objects("gone.pcd", 1), None)
            .await
            .expect("save 2");
        let scenes = repo.list_scenes().await.expect("list scenes");

        repo.delete_scene(scenes[0].id).await.expect("delete");

        let error = repo
            .list_revisions("gone.pcd")
            .await
            .expect_err("must fail");
        assert!(matches!(error, RepositoryError::NotFound));
    }

    #[tokio::test]
    async fn connect_backfills_revisions_for_pre_0003_documents() {
        let dir = tempfile::tempdir().expect("tempdir");
        let url = format!("sqlite:{}", dir.path().join("test.db").display());

        // Имитируем БД времён до 0003: сцена + документ revision=3 без строк в annotation_revisions.
        let pool = connect(&url).await.expect("connect (пустая БД)");
        sqlx::query(
            "INSERT INTO scenes (id, scene_key, file_name, format, created_at, updated_at)
             VALUES (1, 'legacy.pcd', 'legacy.pcd', 'pcd', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
        )
        .execute(&pool)
        .await
        .expect("insert scene");
        sqlx::query(
            "INSERT INTO annotation_documents (scene_id, document, revision, object_count, updated_at)
             VALUES (1, '{\"formatVersion\":\"1.0.0\"}', 3, 0, '2026-01-01T00:00:00Z')",
        )
        .execute(&pool)
        .await
        .expect("insert document");
        drop(pool);

        // Повторный connect — бэкфилл создаёт ревизию 3.
        let repo = SqliteAnnotationRepository::connect(&url, 50)
            .await
            .expect("reconnect");
        let revisions = repo.list_revisions("legacy.pcd").await.expect("list");
        assert_eq!(revisions.len(), 1);
        assert_eq!(revisions[0].revision, 3);

        // Бэкфилл идемпотентен: ещё один connect не создаёт дублей.
        let repo = SqliteAnnotationRepository::connect(&url, 50)
            .await
            .expect("reconnect 2");
        assert_eq!(
            repo.list_revisions("legacy.pcd").await.expect("list").len(),
            1
        );
    }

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

        let path = repo.scene_cloud_path(summary.id).await.expect("cloud path");
        assert_eq!(path.as_deref(), Some("acme/scans/scene.pcd"));
    }

    #[tokio::test]
    async fn local_scene_has_no_cloud_path_and_source_local_file() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        repo.save(&sample_document("local.pcd"), None)
            .await
            .expect("save");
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

    fn sample_class(id: &str, label: &str) -> ClassDefinition {
        ClassDefinition {
            id: id.to_string(),
            label: label.to_string(),
            color: "#112233".to_string(),
        }
    }

    #[tokio::test]
    async fn migration_seeds_default_classes_once() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        let classes = repo.list_classes().await.expect("list");
        let ids: Vec<&str> = classes.iter().map(|class| class.id.as_str()).collect();

        for expected in ["car", "pedestrian", "cyclist", "truck", "van", "misc"] {
            assert!(ids.contains(&expected), "seed-класс {expected} должен быть");
        }

        // Повторный connect (миграции прогоняются снова) не дублирует seed.
        let repo_again = test_repo(&dir).await;
        let classes_again = repo_again.list_classes().await.expect("list again");
        assert_eq!(classes.len(), classes_again.len());
    }

    #[tokio::test]
    async fn class_crud_roundtrip() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        repo.create_class(&sample_class("tram", "Трамвай"))
            .await
            .expect("create");
        repo.update_class("tram", "Трамвайчик", "#abcdef")
            .await
            .expect("update");

        let classes = repo.list_classes().await.expect("list");
        let tram = classes
            .iter()
            .find(|class| class.id == "tram")
            .expect("tram exists");
        assert_eq!(tram.label, "Трамвайчик");
        assert_eq!(tram.color, "#abcdef");

        repo.delete_class("tram").await.expect("delete");
        assert!(
            repo.list_classes()
                .await
                .expect("list")
                .iter()
                .all(|class| class.id != "tram")
        );
    }

    #[tokio::test]
    async fn create_class_conflicts_on_duplicate_id_or_label() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        repo.create_class(&sample_class("tram", "Трамвай"))
            .await
            .expect("create");

        let duplicate_id = repo
            .create_class(&sample_class("tram", "Другое"))
            .await
            .expect_err("duplicate id");
        assert!(matches!(duplicate_id, RepositoryError::ClassConflict));

        let duplicate_label = repo
            .create_class(&sample_class("other", "Трамвай"))
            .await
            .expect_err("duplicate label");
        assert!(matches!(duplicate_label, RepositoryError::ClassConflict));
    }

    #[tokio::test]
    async fn update_and_delete_missing_class_return_not_found() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        let updated = repo
            .update_class("missing", "X", "#112233")
            .await
            .expect_err("update missing");
        assert!(matches!(updated, RepositoryError::ClassNotFound));

        let deleted = repo
            .delete_class("missing")
            .await
            .expect_err("delete missing");
        assert!(matches!(deleted, RepositoryError::ClassNotFound));
    }

    #[tokio::test]
    async fn delete_class_does_not_touch_annotation_documents() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        repo.save(&sample_document("with-class.pcd"), None)
            .await
            .expect("save");
        repo.create_class(&sample_class("tram", "Трамвай"))
            .await
            .expect("create");
        repo.delete_class("tram").await.expect("delete");

        let document = repo.load("with-class.pcd").await.expect("load");
        assert_eq!(document["scene"]["id"], "with-class.pcd");
    }

    #[tokio::test]
    async fn users_bootstrap_count_and_conflict() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        assert_eq!(repo.count_users().await.expect("count"), 0);

        let owner = repo
            .create_user("owner", Some("hash"), Role::Owner)
            .await
            .expect("create owner");
        assert_eq!(owner.username, "owner");
        assert_eq!(owner.role, Role::Owner);
        assert_eq!(repo.count_users().await.expect("count"), 1);

        let conflict = repo
            .create_user("owner", Some("hash"), Role::Annotator)
            .await
            .expect_err("duplicate username");
        assert!(matches!(conflict, AuthError::UserConflict));
    }

    #[tokio::test]
    async fn find_user_with_hash_returns_hash_and_role() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        repo.create_user("ann", Some("phc-hash"), Role::Annotator)
            .await
            .expect("create");

        let (user, hash) = repo
            .find_user_with_hash("ann")
            .await
            .expect("find")
            .expect("exists");
        assert_eq!(user.role, Role::Annotator);
        assert_eq!(hash.as_deref(), Some("phc-hash"));

        assert!(
            repo.find_user_with_hash("missing")
                .await
                .expect("find")
                .is_none()
        );
    }

    #[tokio::test]
    async fn external_user_without_password_does_not_login() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        // Шов OIDC: пользователь без password_hash (external_subject).
        repo.create_user("sso-user", None, Role::Annotator)
            .await
            .expect("create");

        let (user, hash) = repo
            .find_user_with_hash("sso-user")
            .await
            .expect("find")
            .expect("exists");
        assert_eq!(user.username, "sso-user");
        assert!(hash.is_none(), "OIDC-пользователь не имеет пароля");
    }

    #[tokio::test]
    async fn session_lifecycle_lookup_expiry_delete() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        let user = repo
            .create_user("ann", Some("hash"), Role::Annotator)
            .await
            .expect("create");

        repo.insert_session("token-hash-live", user.id, "2999-01-01 00:00:00")
            .await
            .expect("insert live");
        repo.insert_session("token-hash-dead", user.id, "2000-01-01 00:00:00")
            .await
            .expect("insert expired");

        let found = repo.find_session("token-hash-live").await.expect("lookup");
        let identity = found.expect("live session");
        assert_eq!(identity.user.username.as_str(), "ann");
        assert_eq!(identity.expires_at, "2999-01-01 00:00:00");

        assert!(
            repo.find_session("token-hash-dead")
                .await
                .expect("lookup")
                .is_none(),
            "истёкшая сессия не авторизует"
        );

        repo.delete_session("token-hash-live")
            .await
            .expect("delete");
        assert!(
            repo.find_session("token-hash-live")
                .await
                .expect("lookup")
                .is_none(),
            "удалённая сессия не авторизует"
        );
    }

    #[tokio::test]
    async fn list_users_sorted_by_username() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        repo.create_user("zeta", None, Role::Annotator)
            .await
            .expect("create");
        repo.create_user("alpha", Some("hash"), Role::Owner)
            .await
            .expect("create");

        let usernames: Vec<String> = repo
            .list_users()
            .await
            .expect("list")
            .into_iter()
            .map(|user| user.username)
            .collect();
        assert_eq!(usernames, vec!["alpha", "zeta"]);
    }

    #[test]
    fn password_hash_roundtrip_and_rejects_wrong() {
        let hash = crate::application::auth::hash_password("секрет").expect("hash");
        assert!(crate::application::auth::verify_password("секрет", &hash));
        assert!(!crate::application::auth::verify_password("неверно", &hash));
    }

    #[test]
    fn session_token_is_url_safe_and_hashes_deterministically() {
        let token = crate::application::auth::issue_token();
        assert_eq!(token.len(), 43); // 32 байта в base64url без паддинга
        assert!(
            token
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        );

        let hash_a = crate::application::auth::sha256_hex(token.as_str());
        let hash_b = crate::application::auth::sha256_hex(token.as_str());
        assert_eq!(hash_a, hash_b);
        assert_eq!(hash_a.len(), 64);
    }

    async fn seed_owner_user(repo: &SqliteAnnotationRepository) -> User {
        repo.create_user("reviewer", None, Role::Owner)
            .await
            .expect("create user")
    }

    #[tokio::test]
    async fn transition_scene_status_writes_event_and_updates_scene() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;
        let owner = seed_owner_user(&repo).await;
        repo.save(&sample_document("scene-a.pcd"), None)
            .await
            .expect("save");
        let scene_id = repo.list_scenes().await.expect("list")[0].id;

        let event = repo
            .transition_scene_status(scene_id, SceneStatus::InReview, owner.id, None)
            .await
            .expect("transition");

        assert_eq!(event.from_status, Some(SceneStatus::Draft));
        assert_eq!(event.to_status, SceneStatus::InReview);
        assert!(!event.auto);
        assert_eq!(
            event.actor.as_ref().map(|a| a.username.as_str()),
            Some("reviewer")
        );
        assert_eq!(
            repo.scene_status(scene_id).await.expect("status"),
            SceneStatus::InReview
        );
    }

    #[tokio::test]
    async fn concurrent_save_and_status_transition_do_not_lock_database() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;
        let owner = seed_owner_user(&repo).await;
        let review_document = sample_document("review-race.pcd");
        repo.save(&review_document, None).await.expect("save");
        let scene_id = repo.list_scenes().await.expect("list")[0].id;
        repo.transition_scene_status(scene_id, SceneStatus::InReview, owner.id, None)
            .await
            .expect("submit");

        for iteration in 0..100 {
            let other_document = sample_document(&format!("other-race-{iteration}.pcd"));
            let (save_result, transition_result) = tokio::join!(
                repo.save(&other_document, Some(owner.id)),
                repo.transition_scene_status(scene_id, SceneStatus::Approved, owner.id, None)
            );
            save_result.unwrap_or_else(|error| {
                panic!(
                    "save не должен получать database is locked (iteration {iteration}): {error}"
                )
            });
            transition_result.unwrap_or_else(|error| {
                panic!(
                    "transition не должен получать database is locked (iteration {iteration}): {error}"
                )
            });

            repo.save(&review_document, Some(owner.id))
                .await
                .expect("reset approved scene to draft");
            repo.transition_scene_status(scene_id, SceneStatus::InReview, owner.id, None)
                .await
                .expect("submit next iteration");
        }
    }

    #[tokio::test]
    async fn invalid_transition_writes_no_event() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;
        let owner = seed_owner_user(&repo).await;
        repo.save(&sample_document("scene-a.pcd"), None)
            .await
            .expect("save");
        let scene_id = repo.list_scenes().await.expect("list")[0].id;

        // draft → draft запрещён графом.
        let error = repo
            .transition_scene_status(scene_id, SceneStatus::Draft, owner.id, None)
            .await
            .expect_err("must fail");
        assert!(matches!(error, RepositoryError::InvalidTransition));
        assert_eq!(
            repo.scene_status(scene_id).await.expect("status"),
            SceneStatus::Draft,
            "статус не изменился"
        );
        assert!(
            repo.list_review_events(scene_id)
                .await
                .expect("events")
                .is_empty(),
            "событие не записано"
        );
    }

    #[tokio::test]
    async fn transition_unknown_scene_returns_not_found() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;
        let owner = seed_owner_user(&repo).await;

        let error = repo
            .transition_scene_status(42, SceneStatus::InReview, owner.id, None)
            .await
            .expect_err("must fail");
        assert!(matches!(error, RepositoryError::NotFound));

        let status_error = repo.scene_status(42).await.expect_err("must fail");
        assert!(matches!(status_error, RepositoryError::NotFound));

        let events_error = repo.list_review_events(42).await.expect_err("must fail");
        assert!(matches!(events_error, RepositoryError::NotFound));
    }

    #[tokio::test]
    async fn review_events_are_listed_newest_first() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;
        let owner = seed_owner_user(&repo).await;
        repo.save(&sample_document("scene-a.pcd"), None)
            .await
            .expect("save");
        let scene_id = repo.list_scenes().await.expect("list")[0].id;

        repo.transition_scene_status(scene_id, SceneStatus::InReview, owner.id, None)
            .await
            .expect("submit");
        repo.transition_scene_status(
            scene_id,
            SceneStatus::Draft,
            owner.id,
            Some("переделай боксы".to_string()),
        )
        .await
        .expect("reject");
        repo.transition_scene_status(scene_id, SceneStatus::Approved, owner.id, None)
            .await
            .expect("approve (draft → approved для owner)");

        let events = repo.list_review_events(scene_id).await.expect("events");
        assert_eq!(events.len(), 3);
        assert_eq!(events[0].to_status, SceneStatus::Approved, "новые сверху");
        assert_eq!(events[1].to_status, SceneStatus::Draft);
        assert_eq!(events[1].comment.as_deref(), Some("переделай боксы"));
        assert_eq!(events[2].to_status, SceneStatus::InReview);
    }

    #[tokio::test]
    async fn save_on_non_draft_scene_auto_resets_to_draft() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;
        let owner = seed_owner_user(&repo).await;
        repo.save(&sample_document("scene-a.pcd"), None)
            .await
            .expect("save 1");
        let scene_id = repo.list_scenes().await.expect("list")[0].id;
        repo.transition_scene_status(scene_id, SceneStatus::Approved, owner.id, None)
            .await
            .expect("approve");

        // Правка approved-сцены: автосброс в draft + системное событие.
        repo.save(&sample_document("scene-a.pcd"), Some(owner.id))
            .await
            .expect("save 2");

        assert_eq!(
            repo.scene_status(scene_id).await.expect("status"),
            SceneStatus::Draft
        );
        let events = repo.list_review_events(scene_id).await.expect("events");
        assert_eq!(events.len(), 2);
        let auto_event = &events[0];
        assert!(auto_event.auto, "событие помечено как системное");
        assert_eq!(auto_event.from_status, Some(SceneStatus::Approved));
        assert_eq!(auto_event.to_status, SceneStatus::Draft);
        assert_eq!(auto_event.comment, None);
        assert_eq!(
            auto_event.actor.as_ref().map(|a| a.username.as_str()),
            Some("reviewer"),
            "actor — автор правки"
        );

        // Повторное сохранение в draft — новых событий нет.
        repo.save(&sample_document("scene-a.pcd"), Some(owner.id))
            .await
            .expect("save 3");
        assert_eq!(
            repo.list_review_events(scene_id)
                .await
                .expect("events")
                .len(),
            2
        );
    }

    #[tokio::test]
    async fn delete_scene_cascades_review_events() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;
        let owner = seed_owner_user(&repo).await;
        repo.save(&sample_document("gone.pcd"), None)
            .await
            .expect("save");
        let scene_id = repo.list_scenes().await.expect("list")[0].id;
        repo.transition_scene_status(scene_id, SceneStatus::InReview, owner.id, None)
            .await
            .expect("submit");

        repo.delete_scene(scene_id).await.expect("delete");

        let error = repo
            .list_review_events(scene_id)
            .await
            .expect_err("must fail");
        assert!(matches!(error, RepositoryError::NotFound));
    }

    #[tokio::test]
    async fn scene_summary_contains_status() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;
        let owner = seed_owner_user(&repo).await;
        repo.save(&sample_document("scene-a.pcd"), None)
            .await
            .expect("save");

        let scenes = repo.list_scenes().await.expect("list");
        assert_eq!(scenes[0].status, SceneStatus::Draft);

        repo.transition_scene_status(scenes[0].id, SceneStatus::InReview, owner.id, None)
            .await
            .expect("submit");

        let found = repo
            .find_scene_by_key("scene-a.pcd")
            .await
            .expect("find")
            .expect("scene");
        assert_eq!(found.status, SceneStatus::InReview);
    }
}
