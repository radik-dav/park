pub mod api;
pub mod application;
pub mod domain;
pub mod infrastructure;

use std::sync::Arc;

use axum::Router;

use application::repository::{AnnotationRepository, RepositoryError};
use infrastructure::sqlite::SqliteAnnotationRepository;

#[derive(Clone)]
pub struct AppState {
    pub repo: Arc<dyn AnnotationRepository>,
}

/// Лимит глубины истории ревизий по умолчанию (env ANNOTATION_REVISION_LIMIT, 0 = безлимит).
pub const DEFAULT_REVISION_LIMIT: u32 = 50;

/// Собирает приложение: подключается к SQLite по `database_url`, применяет миграции.
pub async fn build_app(database_url: &str, revision_limit: u32) -> Result<Router, RepositoryError> {
    let repo = SqliteAnnotationRepository::connect(database_url, revision_limit).await?;
    let state = AppState {
        repo: Arc::new(repo),
    };

    Ok(api::router(state))
}
