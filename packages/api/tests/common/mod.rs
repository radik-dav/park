// Общие хелперы интеграционных тестов: приложение с bootstrap owner и Bearer-токен (issue #58).
#![allow(dead_code)]

use std::sync::Arc;

use axum::{
    body::{Body, to_bytes},
    http::Request,
};
use pca_api::application::auth::{AuthRepository, hash_password};
use pca_api::domain::user::Role;
use serde_json::json;
use tower::ServiceExt;

pub const TEST_OWNER_USERNAME: &str = "owner";
pub const TEST_OWNER_PASSWORD: &str = "test-owner-password";

/// Приложение с детерминированным bootstrap owner (пароль известен тестам).
pub async fn test_app(dir: &tempfile::TempDir) -> axum::Router {
    let url = format!("sqlite:{}", dir.path().join("test.db").display());
    pca_api::build_app(
        &url,
        pca_api::DEFAULT_REVISION_LIMIT,
        dir.path(),
        None,
        Some(pca_api::OwnerBootstrap {
            username: TEST_OWNER_USERNAME.to_string(),
            password: Some(TEST_OWNER_PASSWORD.to_string()),
        }),
        None,
        pca_api::api::security::SecurityConfig::default(),
    )
    .await
    .expect("build app")
}

/// Логин bootstrap owner → сессионный токен.
pub async fn login_token(app: &axum::Router) -> String {
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/auth/login")
                .header("content-type", "application/json")
                .body(Body::from(
                    json!({ "username": TEST_OWNER_USERNAME, "password": TEST_OWNER_PASSWORD })
                        .to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");

    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body bytes");
    let body: serde_json::Value = serde_json::from_slice(&bytes).expect("login json");
    body["token"].as_str().expect("token").to_string()
}

/// Значение заголовка Authorization.
pub fn bearer(token: &str) -> String {
    format!("Bearer {token}")
}

/// Создаёт owner напрямую в репозитории (для тестов, собирающих AppState вручную).
pub async fn seed_owner(auth: &Arc<dyn AuthRepository>) {
    let hash = hash_password(TEST_OWNER_PASSWORD).expect("hash password");
    auth.create_user(TEST_OWNER_USERNAME, Some(&hash), Role::Owner)
        .await
        .expect("seed owner");
}
