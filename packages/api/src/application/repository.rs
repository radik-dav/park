pub use async_trait::async_trait;
use serde_json::Value;

use crate::domain::scene::{RevisionSummary, SceneSummary};

/// Ошибки хранилища аннотаций.
#[derive(Debug, thiserror::Error)]
pub enum RepositoryError {
    #[error("Отсутствует scene.sourcePointCloud.relativePath")]
    MissingSceneId,
    #[error("Аннотации для сцены не найдены")]
    NotFound,
    #[error("Ревизия не найдена")]
    RevisionNotFound,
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
// async_trait ставит #[must_use] на сгенерированные методы, чьи типы и так must_use —
// новый clippy (CI) считает это double_must_use.
#[allow(clippy::double_must_use)]
#[async_trait]
pub trait AnnotationRepository: Send + Sync {
    /// Сохраняет документ: upsert сцены + upsert документа с инкрементом revision.
    async fn save(&self, document: &Value) -> Result<Value, RepositoryError>;
    /// Загружает документ по ключу сцены (`scene.sourcePointCloud.relativePath`).
    async fn load(&self, scene_key: &str) -> Result<Value, RepositoryError>;
    /// Список сцен реестра (сортировка: updated_at DESC).
    async fn list_scenes(&self) -> Result<Vec<SceneSummary>, RepositoryError>;
    /// Удаляет сцену и её документ аннотаций (NotFound, если сцены нет).
    async fn delete_scene(&self, id: i64) -> Result<(), RepositoryError>;
    /// История ревизий сцены (сортировка: revision DESC); NotFound, если сцены нет.
    async fn list_revisions(
        &self,
        scene_key: &str,
    ) -> Result<Vec<RevisionSummary>, RepositoryError>;
    /// Документ конкретной ревизии; NotFound — сцены нет, RevisionNotFound — ревизии нет.
    async fn load_revision(&self, scene_key: &str, revision: i64)
    -> Result<Value, RepositoryError>;
}
