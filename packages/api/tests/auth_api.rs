// Интеграционные тесты аутентификации и аккаунтов (issue #58): unwrap/expect допустимы.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode, header::AUTHORIZATION},
};
use serde_json::{Value, json};
use tempfile::tempdir;
use tower::ServiceExt;

mod common;

async fn body_json(response: axum::response::Response) -> Value {
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body");
    serde_json::from_slice(&bytes).unwrap_or(Value::Null)
}

async fn login(app: &axum::Router, username: &str, password: &str) -> (StatusCode, Value) {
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
    let status = response.status();
    (status, body_json(response).await)
}

async fn create_user(
    app: &axum::Router,
    owner_token: &str,
    username: &str,
    password: &str,
    role: &str,
) -> (StatusCode, Value) {
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/users")
                .header("content-type", "application/json")
                .header(AUTHORIZATION, common::bearer(owner_token))
                .body(Body::from(
                    json!({ "username": username, "password": password, "role": role }).to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    let status = response.status();
    (status, body_json(response).await)
}

fn sample_document(relative_path: &str) -> Value {
    json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": relative_path,
            "name": relative_path,
            "sourcePointCloud": { "relativePath": relative_path, "format": "pcd" },
            "metadata": { "lengthUnit": "m", "upAxis": "z" }
        },
        "objects": []
    })
}

#[tokio::test]
async fn cors_allows_credentials_only_for_configured_origin() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let response = app
        .oneshot(
            Request::options("/api/scenes")
                .header("Origin", "http://localhost:5173")
                .header("Access-Control-Request-Method", "GET")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(
        response
            .headers()
            .get("access-control-allow-credentials")
            .and_then(|value| value.to_str().ok()),
        Some("true")
    );
}

#[tokio::test]
async fn requests_without_token_return_401() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;

    for uri in [
        "/api/annotations/scene.pcd",
        "/api/scenes",
        "/api/classes",
        "/api/auth/me",
        "/api/users",
    ] {
        let response = app
            .clone()
            .oneshot(Request::get(uri).body(Body::empty()).expect("request"))
            .await
            .expect("response");
        assert_eq!(
            response.status(),
            StatusCode::UNAUTHORIZED,
            "{uri} без токена должен возвращать 401"
        );
    }
}

#[tokio::test]
async fn login_with_valid_credentials_returns_token_and_user() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;

    let (status, body) = login(
        &app,
        common::TEST_OWNER_USERNAME,
        common::TEST_OWNER_PASSWORD,
    )
    .await;

    assert_eq!(status, StatusCode::OK);
    assert!(
        body["token"]
            .as_str()
            .is_some_and(|token| !token.is_empty()),
        "токен выдан: {body}"
    );
    assert_eq!(body["user"]["username"], "owner");
    assert_eq!(body["user"]["role"], "owner");
}

#[tokio::test]
async fn login_with_wrong_password_or_unknown_user_returns_401() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;

    let (status, body) = login(&app, common::TEST_OWNER_USERNAME, "wrong-password").await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(body["error"], "Неверное имя пользователя или пароль");

    let (status, _body) = login(&app, "ghost", "whatever").await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn me_returns_current_user() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    let response = app
        .clone()
        .oneshot(
            Request::get("/api/auth/me")
                .header(AUTHORIZATION, common::bearer(&token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");

    assert_eq!(response.status(), StatusCode::OK);
    let body = body_json(response).await;
    assert_eq!(body["user"]["username"], "owner");
    assert_eq!(body["user"]["role"], "owner");
}

#[tokio::test]
async fn owner_can_create_and_list_users() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (status, body) = create_user(&app, &token, "ann", "ann-password", "annotator").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["user"]["username"], "ann");
    assert_eq!(body["user"]["role"], "annotator");

    let response = app
        .clone()
        .oneshot(
            Request::get("/api/users")
                .header(AUTHORIZATION, common::bearer(&token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    let body = body_json(response).await;
    let usernames: Vec<&str> = body["users"]
        .as_array()
        .expect("users array")
        .iter()
        .map(|user| user["username"].as_str().expect("username"))
        .collect();
    assert_eq!(usernames, vec!["ann", "owner"], "сортировка по username");
}

#[tokio::test]
async fn duplicate_username_returns_409() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (status, body) = create_user(&app, &token, "owner", "other-password", "annotator").await;

    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["error"], "Пользователь с таким именем уже существует");
}

#[tokio::test]
async fn invalid_role_returns_400() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (status, body) = create_user(&app, &token, "ann", "ann-password", "admin").await;

    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["error"], "Роль должна быть owner или annotator");
}

#[tokio::test]
async fn annotator_cannot_manage_users() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let owner_token = common::login_token(&app).await;
    create_user(&app, &owner_token, "ann", "ann-password", "annotator").await;
    let (_status, body) = login(&app, "ann", "ann-password").await;
    let annotator_token = body["token"].as_str().expect("token").to_string();

    let response = app
        .clone()
        .oneshot(
            Request::get("/api/users")
                .header(AUTHORIZATION, common::bearer(&annotator_token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::FORBIDDEN);

    let (status, _body) =
        create_user(&app, &annotator_token, "bob", "bob-password", "annotator").await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    // Но обычные endpoint'ы annotator'у доступны.
    let response = app
        .clone()
        .oneshot(
            Request::get("/api/scenes")
                .header(AUTHORIZATION, common::bearer(&annotator_token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
}

#[tokio::test]
async fn logout_invalidates_token() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    let response = app
        .clone()
        .oneshot(
            Request::post("/api/auth/logout")
                .header(AUTHORIZATION, common::bearer(&token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);

    let response = app
        .clone()
        .oneshot(
            Request::get("/api/auth/me")
                .header(AUTHORIZATION, common::bearer(&token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(
        response.status(),
        StatusCode::UNAUTHORIZED,
        "после logout токен недействителен"
    );
}

#[tokio::test]
async fn save_annotations_stamps_annotator_from_session() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let owner_token = common::login_token(&app).await;
    create_user(&app, &owner_token, "ann", "ann-password", "annotator").await;
    let (_status, body) = login(&app, "ann", "ann-password").await;
    let annotator_token = body["token"].as_str().expect("token").to_string();

    let response = app
        .clone()
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .header(AUTHORIZATION, common::bearer(&annotator_token))
                .body(Body::from(sample_document("stamped.pcd").to_string()))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);

    let response = app
        .clone()
        .oneshot(
            Request::get("/api/annotations/stamped.pcd")
                .header(AUTHORIZATION, common::bearer(&annotator_token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    let body = body_json(response).await;
    assert_eq!(
        body["export"]["annotator"], "ann",
        "annotator проставлен из сессии, а не из тела запроса"
    );
}
