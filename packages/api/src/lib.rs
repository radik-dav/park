pub mod api;
pub mod application;
pub mod domain;
pub mod infrastructure;

use std::path::Path;
use std::sync::Arc;

use axum::Router;

use application::huggingface::HuggingFaceService;
use application::repository::{AnnotationRepository, RepositoryError};
use infrastructure::cloud_store::CloudStore;
use infrastructure::huggingface::{HuggingFaceApiClient, HuggingFaceClient};
use infrastructure::sqlite::SqliteAnnotationRepository;

#[derive(Clone)]
pub struct AppState {
    pub repo: Arc<dyn AnnotationRepository>,
    pub huggingface: Arc<HuggingFaceService>,
    pub cloud_store: Arc<CloudStore>,
}

/// Лимит глубины истории ревизий по умолчанию (env ANNOTATION_REVISION_LIMIT, 0 = безлимит).
pub const DEFAULT_REVISION_LIMIT: u32 = 50;

/// Собирает приложение: SQLite (миграции), кеш облаков в {storage_path}/clouds,
/// HuggingFace-клиент (токен опционален).
pub async fn build_app(
    database_url: &str,
    revision_limit: u32,
    storage_path: &Path,
    hf_token: Option<String>,
) -> Result<Router, RepositoryError> {
    let repo: Arc<dyn AnnotationRepository> =
        Arc::new(SqliteAnnotationRepository::connect(database_url, revision_limit).await?);
    let cloud_store = Arc::new(CloudStore::new(storage_path.join("clouds")));
    let hf_client: Arc<dyn HuggingFaceClient> = Arc::new(HuggingFaceApiClient::new(hf_token));
    let huggingface = Arc::new(HuggingFaceService::new(
        hf_client,
        Arc::clone(&repo),
        (*cloud_store).clone(),
    ));
    let state = AppState {
        repo,
        huggingface,
        cloud_store,
    };

    Ok(api::router(state))
}
