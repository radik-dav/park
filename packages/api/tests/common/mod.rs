// Общие хелперы интеграционных тестов: приложение с bootstrap owner и сессионная cookie (issue #58, #149).
#![allow(dead_code)]

pub mod postgres;

use std::sync::Arc;

use axum::{body::Body, http::Request};
use pca_api::application::auth::{AuthRepository, hash_password};
use pca_api::application::repository::AnnotationRepository;
use pca_api::domain::user::Role;
use serde_json::json;
use tower::ServiceExt;

pub const TEST_OWNER_USERNAME: &str = "owner";
pub const TEST_OWNER_PASSWORD: &str = "test-owner-password";

/// По умолчанию создаёт SQLite; при PCA_TEST_POSTGRES_URL — изолированную PostgreSQL-схему.
pub async fn test_repositories(
    dir: &tempfile::TempDir,
    revision_limit: u32,
) -> (Arc<dyn AnnotationRepository>, Arc<dyn AuthRepository>) {
    if std::env::var_os("PCA_TEST_POSTGRES_URL").is_some() {
        let database = postgres::TestPostgres::create_migrated().await;
        pca_api::infrastructure::postgres::migrations::seed_default_classes(&database.pool)
            .await
            .expect("seed PostgreSQL classes");
        let repository = Arc::new(
            pca_api::infrastructure::postgres::PostgresAnnotationRepository::from_pool(
                database.pool,
                revision_limit,
            )
            .await
            .expect("PostgreSQL repository"),
        );
        let repo: Arc<dyn AnnotationRepository> = repository.clone();
        let auth: Arc<dyn AuthRepository> = repository;
        return (repo, auth);
    }

    let url = format!("sqlite:{}", dir.path().join("test.db").display());
    let repository = Arc::new(
        pca_api::infrastructure::sqlite::SqliteAnnotationRepository::connect(&url, revision_limit)
            .await
            .expect("SQLite repository"),
    );
    let repo: Arc<dyn AnnotationRepository> = repository.clone();
    let auth: Arc<dyn AuthRepository> = repository;
    (repo, auth)
}

/// Приложение с детерминированным bootstrap owner (пароль известен тестам).
pub async fn test_app(dir: &tempfile::TempDir) -> axum::Router {
    test_app_with_security(dir, pca_api::api::security::SecurityConfig::default()).await
}

/// Приложение с явной SecurityConfig (например, PCA_AUTH_COOKIE_SECURE=false).
pub async fn test_app_with_security(
    dir: &tempfile::TempDir,
    security: pca_api::api::security::SecurityConfig,
) -> axum::Router {
    test_app_with_config(dir, pca_api::DEFAULT_REVISION_LIMIT, security).await
}

pub async fn test_app_with_revision_limit(
    dir: &tempfile::TempDir,
    revision_limit: u32,
) -> axum::Router {
    test_app_with_config(
        dir,
        revision_limit,
        pca_api::api::security::SecurityConfig::default(),
    )
    .await
}

async fn test_app_with_config(
    dir: &tempfile::TempDir,
    revision_limit: u32,
    security: pca_api::api::security::SecurityConfig,
) -> axum::Router {
    let (repo, auth) = test_repositories(dir, revision_limit).await;
    pca_api::build_app_with_repositories(
        repo,
        auth,
        dir.path(),
        None,
        Some(pca_api::OwnerBootstrap {
            username: TEST_OWNER_USERNAME.to_string(),
            password: Some(TEST_OWNER_PASSWORD.to_string()),
        }),
        None,
        security,
    )
    .await
    .expect("build app")
}

/// Логин → значение сессионной cookie (issue #149: login больше не возвращает token в теле).
pub async fn login_token_as(app: &axum::Router, username: &str, password: &str) -> String {
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/auth/login")
                .header("content-type", "application/json")
                .body(Body::from(
                    json!({ "username": username, "password": password }).to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");

    let set_cookie = response
        .headers()
        .get(axum::http::header::SET_COOKIE)
        .expect("set-cookie")
        .to_str()
        .expect("cookie text");
    set_cookie
        .split(';')
        .next()
        .and_then(|pair| pair.strip_prefix("park_session="))
        .expect("session cookie")
        .to_string()
}

/// Логин bootstrap owner → сессионный токен.
pub async fn login_token(app: &axum::Router) -> String {
    login_token_as(app, TEST_OWNER_USERNAME, TEST_OWNER_PASSWORD).await
}

/// Origin из default-allowlist SecurityConfig (нужен cookie-mutations, issue #149).
pub const TEST_ORIGIN: &str = "http://localhost:5173";

/// Значение заголовка Cookie с сессионным токеном.
pub fn session_cookie(token: &str) -> String {
    format!("park_session={token}")
}

/// Создаёт owner напрямую в репозитории (для тестов, собирающих AppState вручную).
pub async fn seed_owner(auth: &Arc<dyn AuthRepository>) {
    let hash = hash_password(TEST_OWNER_PASSWORD).expect("hash password");
    auth.create_user(TEST_OWNER_USERNAME, Some(&hash), Role::Owner)
        .await
        .expect("seed owner");
}
