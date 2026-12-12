pub use async_trait::async_trait;
use serde_json::Value;

use crate::domain::class_definition::ClassDefinition;
use crate::domain::review::{ReviewEvent, SceneStatus};
use crate::domain::scene::{RevisionSummary, SceneSummary};

/// Ошибки хранилища аннотаций.
#[derive(Debug, thiserror::Error)]
pub enum RepositoryError {
    #[error(
        "Для создания первого owner задайте непустой PCA_OWNER_PASSWORD через защищённое окружение"
    )]
    BootstrapPasswordRequired,
    #[error("Схема PostgreSQL не инициализирована: запустите postgres-migrate")]
    SchemaNotInitialized,
    #[error("Неподдерживаемый DATABASE_URL: ожидается sqlite:, postgres:// или postgresql://")]
    UnsupportedDatabaseUrl,
    #[error("Отсутствует scene.sourcePointCloud.relativePath или scene.sourceImage.relativePath")]
    MissingSceneId,
    #[error("Аннотации для сцены не найдены")]
    NotFound,
    #[error("Ревизия не найдена")]
    RevisionNotFound,
    #[error("Класс не найден")]
    ClassNotFound,
    #[error("Класс с таким id или названием уже существует")]
    ClassConflict,
    #[error("Недопустимый переход статуса сцены")]
    InvalidTransition,
    #[error("Не удалось сериализовать JSON аннотаций: {0}")]
    Serialize(serde_json::Error),
    #[error("Не удалось десериализовать JSON аннотаций: {0}")]
    Deserialize(serde_json::Error),
    #[error("Ошибка файловой системы: {0}")]
    Io(#[from] std::io::Error),
    #[error("Ошибка базы данных: {0}")]
    Database(sqlx::Error),
    #[error("Не удалось применить миграции: {0}")]
    Migrate(#[from] sqlx::migrate::MigrateError),
}

/// Коды SQLite SQLITE_BUSY (5) / SQLITE_LOCKED (6), включая extended-варианты
/// (маска младшего байта). Повторяющиеся busy — триггер №1 перехода на
/// PostgreSQL (ADR-028), поэтому логируем на уровне warn.
fn is_busy_or_locked(code: &str) -> bool {
    code.parse::<u32>()
        .map(|value| matches!(value & 0xFF, 5 | 6))
        .unwrap_or(false)
}

impl From<sqlx::Error> for RepositoryError {
    fn from(error: sqlx::Error) -> Self {
        if let sqlx::Error::Database(db_error) = &error
            && let Some(code) = db_error.code().filter(|code| is_busy_or_locked(code))
        {
            tracing::warn!(
                code = %code,
                "SQLite занят (busy/locked) — конкуренция записей; \
                 регулярные повторы — триггер №1 миграции на PostgreSQL (ADR-028)"
            );
        }
        RepositoryError::Database(error)
    }
}

/// Порт хранилища аннотаций с отдельными SQLite- и PostgreSQL-реализациями.
// async_trait ставит #[must_use] на сгенерированные методы, чьи типы и так must_use —
// новый clippy (CI) считает это double_must_use.
#[allow(clippy::double_must_use)]
#[async_trait]
pub trait AnnotationRepository: Send + Sync {
    /// Сохраняет документ: upsert сцены + upsert документа с инкрементом revision.
    /// Сцена не в статусе draft автоматически возвращается в draft в той же
    /// транзакции (авто-событие, actor_id — автор сохранения; None — CLI-импорт,
    /// issue #59).
    async fn save(&self, document: &Value, actor_id: Option<i64>)
    -> Result<Value, RepositoryError>;
    /// Загружает документ по ключу сцены (`scene.sourcePointCloud.relativePath`).
    async fn load(&self, scene_key: &str) -> Result<Value, RepositoryError>;
    /// Список сцен реестра (сортировка: updated_at DESC).
    async fn list_scenes(&self) -> Result<Vec<SceneSummary>, RepositoryError>;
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
    /// История ревизий сцены (сортировка: revision DESC); NotFound, если сцены нет.
    async fn list_revisions(
        &self,
        scene_key: &str,
    ) -> Result<Vec<RevisionSummary>, RepositoryError>;
    /// Документ конкретной ревизии; NotFound — сцены нет, RevisionNotFound — ревизии нет.
    async fn load_revision(&self, scene_key: &str, revision: i64)
    -> Result<Value, RepositoryError>;
    /// Справочник классов (сортировка: label ASC).
    async fn list_classes(&self) -> Result<Vec<ClassDefinition>, RepositoryError>;
    /// Создаёт класс; ClassConflict — дубликат id или label.
    async fn create_class(&self, class: &ClassDefinition) -> Result<(), RepositoryError>;
    /// Обновляет label/color; ClassNotFound — нет класса, ClassConflict — дубликат label.
    async fn update_class(&self, id: &str, label: &str, color: &str)
    -> Result<(), RepositoryError>;
    /// Удаляет класс; ClassNotFound — нет класса. Документы аннотаций не затрагиваются.
    async fn delete_class(&self, id: &str) -> Result<(), RepositoryError>;
    /// Текущий статус сцены; NotFound — сцены нет (issue #59).
    async fn scene_status(&self, scene_id: i64) -> Result<SceneStatus, RepositoryError>;
    /// Атомарный переход статуса с записью события в одной транзакции.
    /// NotFound — сцены нет; InvalidTransition — переход вне графа
    /// (`SceneStatus::can_transition`). Права по ролям проверяет handler.
    async fn transition_scene_status(
        &self,
        scene_id: i64,
        to: SceneStatus,
        actor_id: i64,
        comment: Option<String>,
    ) -> Result<ReviewEvent, RepositoryError>;
    /// История смен статусов сцены (новые сверху); NotFound — сцены нет.
    async fn list_review_events(&self, scene_id: i64) -> Result<Vec<ReviewEvent>, RepositoryError>;
}

#[cfg(test)]
mod tests {
    use super::is_busy_or_locked;
    use crate::infrastructure::sqlite::parse_busy_timeout_ms;

    #[test]
    fn busy_locked_primary_codes_detected() {
        assert!(is_busy_or_locked("5"));
        assert!(is_busy_or_locked("6"));
    }

    #[test]
    fn busy_locked_extended_codes_detected() {
        // SQLITE_BUSY_RECOVERY (261), SQLITE_BUSY_SNAPSHOT (517),
        // SQLITE_LOCKED_SHAREDCACHE (262) — extended = primary + (n << 8).
        assert!(is_busy_or_locked("261"));
        assert!(is_busy_or_locked("517"));
        assert!(is_busy_or_locked("262"));
    }

    #[test]
    fn other_sqlite_codes_not_flagged() {
        assert!(!is_busy_or_locked("1")); // SQLITE_ERROR
        assert!(!is_busy_or_locked("19")); // SQLITE_CONSTRAINT
        assert!(!is_busy_or_locked("not-a-code"));
    }

    #[test]
    fn busy_timeout_parsing() {
        assert_eq!(parse_busy_timeout_ms("5000"), Some(5000));
        assert_eq!(parse_busy_timeout_ms(" 250 "), Some(250));
        assert_eq!(parse_busy_timeout_ms("0"), None);
        assert_eq!(parse_busy_timeout_ms("-1"), None);
        assert_eq!(parse_busy_timeout_ms("abc"), None);
    }
}
