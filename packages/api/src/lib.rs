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

/// Собирает приложение: подключается к SQLite по `database_url`, применяет миграции.
pub async fn build_app(database_url: &str) -> Result<Router, RepositoryError> {
    let repo = SqliteAnnotationRepository::connect(database_url).await?;
    let state = AppState {
        repo: Arc::new(repo),
    };

    Ok(api::router(state))
}
