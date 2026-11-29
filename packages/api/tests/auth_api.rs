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
async fn login_returns_user_and_sets_session_cookie() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;

    let response = app
        .clone()
        .oneshot(
            Request::post("/api/auth/login")
                .header("content-type", "application/json")
                .body(Body::from(
                    json!({ "username": common::TEST_OWNER_USERNAME, "password": common::TEST_OWNER_PASSWORD })
                        .to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");

    assert_eq!(response.status(), StatusCode::OK);
    let set_cookie = response
        .headers()
        .get(axum::http::header::SET_COOKIE)
        .expect("set-cookie")
        .to_str()
        .expect("cookie text")
        .to_string();
    assert!(set_cookie.starts_with("park_session="), "{set_cookie}");
    for attribute in ["Path=/", "HttpOnly", "SameSite=Strict", "Secure"] {
        assert!(
            set_cookie.contains(attribute),
            "нет {attribute}: {set_cookie}"
        );
    }
    let body = body_json(response).await;
    assert!(
        body.get("token").is_none(),
        "login больше не возвращает token: {body}"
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
    let annotator_token = common::login_token_as(&app, "ann", "ann-password").await;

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
    let annotator_token = common::login_token_as(&app, "ann", "ann-password").await;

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

fn session_cookie(token: &str) -> String {
    format!("park_session={token}")
}

#[tokio::test]
async fn cookie_authenticates_and_csrf_runs_after_session_check() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    let me = app
        .clone()
        .oneshot(
            Request::get("/api/auth/me")
                .header(axum::http::header::COOKIE, session_cookie(&token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(me.status(), StatusCode::OK);

    let forbidden = app
        .clone()
        .oneshot(
            Request::delete("/api/scenes/1")
                .header(axum::http::header::COOKIE, session_cookie(&token))
                .header("Origin", "https://evil.example")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(forbidden.status(), StatusCode::FORBIDDEN);

    let dead = app
        .oneshot(
            Request::delete("/api/scenes/1")
                .header(axum::http::header::COOKIE, "park_session=dead")
                .header("Origin", "https://evil.example")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(dead.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn login_rejects_foreign_origin_and_auth_responses_are_not_cached() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/auth/login")
                .header("content-type", "application/json")
                .header("Origin", "https://evil.example")
                .body(Body::from(
                    json!({"username":"owner","password":"test-owner-password"}).to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    assert_eq!(
        response
            .headers()
            .get("cache-control")
            .and_then(|v| v.to_str().ok()),
        Some("no-store")
    );
}

#[tokio::test]
async fn logout_ignores_origin_and_clears_cookie() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;
    let response = app
        .oneshot(
            Request::post("/api/auth/logout")
                .header(axum::http::header::COOKIE, session_cookie(&token))
                .header("Origin", "https://evil.example")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    let set_cookie = response
        .headers()
        .get("set-cookie")
        .expect("clear cookie")
        .to_str()
        .expect("text");
    assert!(set_cookie.contains("park_session=;"));
    assert!(set_cookie.contains("Max-Age=0"));
}

#[tokio::test]
async fn cookie_mutation_with_allowed_or_missing_origin_follows_policy() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    // Разрешённый Origin — запрос доходит до handler (404: сцены нет).
    let allowed = app
        .clone()
        .oneshot(
            Request::delete("/api/scenes/999")
                .header(axum::http::header::COOKIE, session_cookie(&token))
                .header("Origin", "http://localhost:5173")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(allowed.status(), StatusCode::NOT_FOUND);

    // Mutation по cookie без Origin — 403 (CSRF-политика).
    let missing = app
        .oneshot(
            Request::delete("/api/scenes/999")
                .header(axum::http::header::COOKIE, session_cookie(&token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(missing.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn bearer_is_not_subject_to_origin_check() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    let response = app
        .oneshot(
            Request::delete("/api/scenes/999")
                .header(AUTHORIZATION, common::bearer(&token))
                .header("Origin", "https://evil.example")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn duplicate_session_cookie_returns_401() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    let response = app
        .oneshot(
            Request::get("/api/auth/me")
                .header(
                    axum::http::header::COOKIE,
                    format!("park_session={token}; park_session=other"),
                )
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn me_with_bearer_migrates_to_cookie_without_extending_session() {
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
    assert_eq!(
        response
            .headers()
            .get("cache-control")
            .and_then(|v| v.to_str().ok()),
        Some("no-store")
    );
    let set_cookie = response
        .headers()
        .get(axum::http::header::SET_COOKIE)
        .expect("set-cookie")
        .to_str()
        .expect("cookie text");
    assert!(
        set_cookie.starts_with(&format!("park_session={token};")),
        "cookie повторяет тот же токен: {set_cookie}"
    );
    let max_age: i64 = set_cookie
        .split("Max-Age=")
        .nth(1)
        .and_then(|rest| rest.split(';').next())
        .and_then(|value| value.parse().ok())
        .expect("Max-Age");
    let ttl = 30 * 24 * 60 * 60;
    assert!(
        (ttl - 5..=ttl).contains(&max_age),
        "Max-Age равен остатку TTL свежей сессии (±5 с на выполнение), без продления: {max_age}"
    );
}

#[tokio::test]
async fn me_with_cookie_does_not_set_new_cookie() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    let response = app
        .oneshot(
            Request::get("/api/auth/me")
                .header(axum::http::header::COOKIE, session_cookie(&token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    assert!(
        response
            .headers()
            .get(axum::http::header::SET_COOKIE)
            .is_none(),
        "cookie-транспорт не перевыпускает cookie"
    );
}

#[tokio::test]
async fn all_auth_responses_are_no_store() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    let logout = app
        .clone()
        .oneshot(
            Request::post("/api/auth/logout")
                .header(AUTHORIZATION, common::bearer(&token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(
        logout
            .headers()
            .get("cache-control")
            .and_then(|v| v.to_str().ok()),
        Some("no-store")
    );

    let unauthorized = app
        .oneshot(
            Request::get("/api/auth/me")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(unauthorized.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        unauthorized
            .headers()
            .get("cache-control")
            .and_then(|v| v.to_str().ok()),
        Some("no-store")
    );
}

#[tokio::test]
async fn login_without_secure_flag_omits_secure_attribute() {
    let dir = tempdir().expect("tempdir");
    let security =
        pca_api::api::security::SecurityConfig::parse(Some("false"), Some("http://localhost:5173"))
            .expect("http-mode config");
    let app = common::test_app_with_security(&dir, security).await;

    let response = app
        .oneshot(
            Request::post("/api/auth/login")
                .header("content-type", "application/json")
                .body(Body::from(
                    json!({"username":"owner","password":"test-owner-password"}).to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    let set_cookie = response
        .headers()
        .get(axum::http::header::SET_COOKIE)
        .expect("set-cookie")
        .to_str()
        .expect("cookie text");
    assert!(
        !set_cookie.contains("Secure"),
        "HTTP-mode: без Secure-флага: {set_cookie}"
    );
    assert!(set_cookie.contains("HttpOnly"), "{set_cookie}");
}

#[tokio::test]
async fn logout_without_or_expired_session_and_repeat_still_200() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;

    let anonymous = app
        .clone()
        .oneshot(
            Request::post("/api/auth/logout")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(anonymous.status(), StatusCode::OK);
    assert!(
        anonymous
            .headers()
            .get("set-cookie")
            .and_then(|value| value.to_str().ok())
            .is_some_and(|value| value.contains("Max-Age=0")),
        "cookie очищается и без сессии"
    );

    let unknown = app
        .clone()
        .oneshot(
            Request::post("/api/auth/logout")
                .header(axum::http::header::COOKIE, "park_session=no-such-session")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(unknown.status(), StatusCode::OK);

    let token = common::login_token(&app).await;
    for attempt in 1..=2 {
        let response = app
            .clone()
            .oneshot(
                Request::post("/api/auth/logout")
                    .header(axum::http::header::COOKIE, session_cookie(&token))
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(
            response.status(),
            StatusCode::OK,
            "повторный logout ({attempt}) тоже 200"
        );
    }

    let after = app
        .oneshot(
            Request::get("/api/auth/me")
                .header(axum::http::header::COOKIE, session_cookie(&token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(after.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn cors_never_allows_foreign_origin_or_wildcard() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;

    let preflight = app
        .clone()
        .oneshot(
            Request::options("/api/scenes")
                .header("Origin", "https://evil.example")
                .header("Access-Control-Request-Method", "GET")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert!(
        preflight
            .headers()
            .get("access-control-allow-origin")
            .is_none(),
        "чужой Origin не получает ACAO"
    );

    let actual = app
        .oneshot(
            Request::get("/api/scenes")
                .header("Origin", "https://evil.example")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    let acao = actual
        .headers()
        .get("access-control-allow-origin")
        .and_then(|value| value.to_str().ok());
    assert!(acao.is_none(), "ACAO не выдаётся чужому origin: {acao:?}");
    assert_ne!(acao, Some("*"), "wildcard не появляется");
}
