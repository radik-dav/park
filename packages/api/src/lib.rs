pub mod api;
pub mod application;
pub mod domain;
pub mod infrastructure;

use std::path::Path;
use std::sync::Arc;

use axum::Router;

use application::auth::{AuthRepository, hash_password};
use application::huggingface::HuggingFaceService;
use application::repository::{AnnotationRepository, RepositoryError};
use domain::user::Role;
use infrastructure::cloud_store::CloudStore;
use infrastructure::huggingface::{HuggingFaceApiClient, HuggingFaceClient};
use infrastructure::sqlite::SqliteAnnotationRepository;

use crate::api::security::SecurityConfig;

#[derive(Clone)]
pub struct AppState {
    pub repo: Arc<dyn AnnotationRepository>,
    /// Аккаунты и сессии через тот же выбранный backend, но отдельный repository-порт.
    pub auth: Arc<dyn AuthRepository>,
    pub huggingface: Arc<HuggingFaceService>,
    pub cloud_store: Arc<CloudStore>,
    /// Строгая auth/CORS-конфигурация (issue #149), валидируется в main.
    pub security: SecurityConfig,
}

/// Лимит глубины истории ревизий по умолчанию (env ANNOTATION_REVISION_LIMIT, 0 = безлимит).
pub const DEFAULT_REVISION_LIMIT: u32 = 50;

/// Bootstrap owner при пустой таблице users (issue #58). `password: None` →
/// сгенерировать и напечатать в лог один раз.
pub struct OwnerBootstrap {
    pub username: String,
    pub password: Option<String>,
}

/// Выбирает backend по `DATABASE_URL`, затем собирает приложение с кешем облаков,
/// HuggingFace-клиентом и bootstrap owner. SQLite применяет свои миграции при подключении;
/// PostgreSQL требует предварительно выполненного `postgres-migrate`.
pub async fn build_app(
    database_url: &str,
    revision_limit: u32,
    storage_path: &Path,
    hf_token: Option<String>,
    owner_bootstrap: Option<OwnerBootstrap>,
    max_cloud_file_size_bytes: Option<u64>,
    security: SecurityConfig,
) -> Result<Router, RepositoryError> {
    let (repo, auth): (Arc<dyn AnnotationRepository>, Arc<dyn AuthRepository>) =
        if database_url.starts_with("postgres://") || database_url.starts_with("postgresql://") {
            let postgres = Arc::new(
                infrastructure::postgres::PostgresAnnotationRepository::connect(
                    database_url,
                    revision_limit,
                )
                .await?,
            );
            (postgres.clone(), postgres)
        } else if database_url.starts_with("sqlite:") {
            let sqlite =
                Arc::new(SqliteAnnotationRepository::connect(database_url, revision_limit).await?);
            (sqlite.clone(), sqlite)
        } else {
            return Err(RepositoryError::UnsupportedDatabaseUrl);
        };

    build_app_with_repositories(
        repo,
        auth,
        storage_path,
        hf_token,
        owner_bootstrap,
        max_cloud_file_size_bytes,
        security,
    )
    .await
}

/// Собирает приложение из выбранных repository-портов, не зная SQL dialect.
#[allow(clippy::too_many_arguments)]
pub async fn build_app_with_repositories(
    repo: Arc<dyn AnnotationRepository>,
    auth: Arc<dyn AuthRepository>,
    storage_path: &Path,
    hf_token: Option<String>,
    owner_bootstrap: Option<OwnerBootstrap>,
    max_cloud_file_size_bytes: Option<u64>,
    security: SecurityConfig,
) -> Result<Router, RepositoryError> {
    if let Some(bootstrap) = owner_bootstrap {
        seed_owner_if_empty(&*auth, bootstrap).await?;
    }

    let cloud_store = Arc::new(CloudStore::new(storage_path.join("clouds")));
    let hf_client: Arc<dyn HuggingFaceClient> = Arc::new(HuggingFaceApiClient::new(hf_token));
    let mut huggingface =
        HuggingFaceService::new(hf_client, Arc::clone(&repo), (*cloud_store).clone());
    if let Some(max_bytes) = max_cloud_file_size_bytes {
        huggingface = huggingface.with_max_file_size(max_bytes);
    }
    let huggingface = Arc::new(huggingface);
    let state = AppState {
        repo,
        auth,
        huggingface,
        cloud_store,
        security,
    };

    Ok(api::router(state))
}

/// Первый запуск: пустая таблица users → создаём owner. Пароль из env или
/// сгенерированный (печатается в лог один раз — self-hosted MVP, ADR-020).
async fn seed_owner_if_empty(
    auth: &dyn AuthRepository,
    bootstrap: OwnerBootstrap,
) -> Result<(), RepositoryError> {
    if auth.count_users().await.map_err(auth_to_repo_error)? > 0 {
        return Ok(());
    }

    let password = bootstrap.password.unwrap_or_else(|| {
        let generated = application::auth::issue_token();
        tracing::warn!(
            username = %bootstrap.username,
            "Bootstrap owner создан, сгенерированный пароль (показывается один раз): {generated}"
        );
        generated
    });

    let hash = hash_password(&password).map_err(auth_to_repo_error)?;
    auth.create_user(&bootstrap.username, Some(&hash), Role::Owner)
        .await
        .map_err(auth_to_repo_error)?;

    tracing::info!(username = %bootstrap.username, "Bootstrap owner создан");
    Ok(())
}

fn auth_to_repo_error(error: application::auth::AuthError) -> RepositoryError {
    match error {
        application::auth::AuthError::Database(inner) => RepositoryError::Database(inner),
        other => RepositoryError::Io(std::io::Error::other(other.to_string())),
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[tokio::test]
    async fn build_app_rejects_unsupported_database_url() {
        let dir = tempfile::tempdir().expect("tempdir");
        let result = build_app(
            "mysql://localhost/park",
            DEFAULT_REVISION_LIMIT,
            dir.path(),
            None,
            None,
            None,
            SecurityConfig::default(),
        )
        .await;

        assert!(matches!(
            result,
            Err(RepositoryError::UnsupportedDatabaseUrl)
        ));
    }
}
