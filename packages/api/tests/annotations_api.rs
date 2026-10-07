// Интеграционные тесты: unwrap/expect допустимы (workspace-lints запрещают их в прод-коде).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use axum::{
    body::{Body, to_bytes},
    http::{
        Request, StatusCode,
        header::{ACCESS_CONTROL_ALLOW_ORIGIN, ACCESS_CONTROL_REQUEST_METHOD, ORIGIN},
    },
};
use pca_api::build_app;
use serde_json::{Value, json};
use std::fs;
use tempfile::tempdir;
use tower::ServiceExt;

fn sample_document(scene_file_name: &str) -> Value {
    json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": scene_file_name,
            "name": scene_file_name,
            "sourcePointCloud": {
                "relativePath": scene_file_name,
                "format": "pcd"
            },
            "metadata": {
                "lengthUnit": "m",
                "upAxis": "z"
            }
        },
        "objects": []
    })
}

async fn response_body_text(response: axum::response::Response) -> String {
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body bytes");
    String::from_utf8_lossy(&bytes).into_owned()
}

fn assert_json_body(body: &str, expected_json: &Value, context: &str) {
    assert!(
        !body.trim().is_empty(),
        "{context}: expected JSON body {expected_json}, got empty body"
    );

    let parsed: Value = serde_json::from_str(body).unwrap_or_else(|error| {
        panic!("{context}: expected valid JSON body, got `{body}`: {error}")
    });

    assert_eq!(
        parsed, *expected_json,
        "{context}: unexpected JSON body: {body}"
    );
}

#[tokio::test]
async fn post_then_get_annotations_roundtrip() {
    let dir = tempdir().expect("tempdir");
    let app = build_app(dir.path().to_path_buf());

    let payload = sample_document("scene-a.pcd");

    let post_response = app
        .clone()
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .body(Body::from(payload.to_string()))
                .expect("request"),
        )
        .await
        .expect("response");

    let post_status = post_response.status();
    let post_body = response_body_text(post_response).await;

    assert_eq!(
        post_status,
        StatusCode::OK,
        "expected POST /api/annotations to succeed, got {post_status} with body: {post_body}"
    );
    assert_json_body(
        &post_body,
        &payload,
        "POST /api/annotations should return the saved annotation document",
    );

    let get_response = app
        .oneshot(
            Request::get("/api/annotations/scene-a.pcd")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");

    let get_status = get_response.status();
    let get_body = response_body_text(get_response).await;

    assert_eq!(
        get_status,
        StatusCode::OK,
        "expected GET /api/annotations/:scene_id to succeed, got {get_status} with body: {get_body}"
    );
    assert_json_body(
        &get_body,
        &payload,
        "GET /api/annotations/:scene_id should return the stored annotation document",
    );
}

#[tokio::test]
async fn post_without_relative_path_returns_bad_request() {
    let dir = tempdir().expect("tempdir");
    let app = build_app(dir.path().to_path_buf());

    let payload = json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": "broken",
            "sourcePointCloud": { "format": "pcd" }
        },
        "objects": []
    });

    let response = app
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .body(Body::from(payload.to_string()))
                .expect("request"),
        )
        .await
        .expect("response");

    let status = response.status();
    let body = response_body_text(response).await;

    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "expected POST /api/annotations to validate payload, got {status} with body: {body}"
    );
    assert_json_body(
        &body,
        &json!({
            "error": "Отсутствует scene.sourcePointCloud.relativePath",
        }),
        "POST /api/annotations should return validation error payload",
    );
}

#[tokio::test]
async fn get_unknown_scene_returns_not_found() {
    let dir = tempdir().expect("tempdir");
    let app = build_app(dir.path().to_path_buf());

    let response = app
        .oneshot(
            Request::get("/api/annotations/missing.pcd")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");

    let status = response.status();
    let body = response_body_text(response).await;

    assert_eq!(
        status,
        StatusCode::NOT_FOUND,
        "expected GET /api/annotations/:scene_id to return 404 for unknown scene, got {status} with body: {body}"
    );
    assert_json_body(
        &body,
        &json!({
            "error": "Аннотации для сцены не найдены",
        }),
        "GET /api/annotations/:scene_id should return not-found error payload",
    );
}

#[tokio::test]
async fn post_with_invalid_json_returns_api_error_payload() {
    let dir = tempdir().expect("tempdir");
    let app = build_app(dir.path().to_path_buf());

    let response = app
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .body(Body::from(r#"{"scene": }"#))
                .expect("request"),
        )
        .await
        .expect("response");

    let status = response.status();
    let body = response_body_text(response).await;

    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "expected invalid JSON to return 400, got {status} with body: {body}"
    );
    assert_json_body(
        &body,
        &json!({
            "error": "Некорректный JSON в теле запроса",
        }),
        "POST /api/annotations should normalize JSON syntax rejections",
    );
}

#[tokio::test]
async fn post_with_wrong_content_type_returns_api_error_payload() {
    let dir = tempdir().expect("tempdir");
    let app = build_app(dir.path().to_path_buf());
    let payload = sample_document("scene-a.pcd");

    let response = app
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "text/plain")
                .body(Body::from(payload.to_string()))
                .expect("request"),
        )
        .await
        .expect("response");

    let status = response.status();
    let body = response_body_text(response).await;

    assert_eq!(
        status,
        StatusCode::UNSUPPORTED_MEDIA_TYPE,
        "expected wrong content-type to return 415, got {status} with body: {body}"
    );
    assert_json_body(
        &body,
        &json!({
            "error": "Content-Type должен быть application/json",
        }),
        "POST /api/annotations should normalize content-type rejections",
    );
}

#[tokio::test]
async fn post_internal_error_returns_stable_message() {
    let dir = tempdir().expect("tempdir");
    let annotations_path = dir.path().join("annotations");
    fs::write(&annotations_path, "occupied").expect("occupied annotations path");
    let app = build_app(dir.path().to_path_buf());
    let payload = sample_document("scene-a.pcd");

    let response = app
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .body(Body::from(payload.to_string()))
                .expect("request"),
        )
        .await
        .expect("response");

    let status = response.status();
    let body = response_body_text(response).await;

    assert_eq!(
        status,
        StatusCode::INTERNAL_SERVER_ERROR,
        "expected internal storage failure to return 500, got {status} with body: {body}"
    );
    assert_json_body(
        &body,
        &json!({
            "error": "Внутренняя ошибка сервера",
        }),
        "POST /api/annotations should hide internal failure details",
    );
    assert!(
        !body.contains("occupied"),
        "response body should not leak internal filesystem details: {body}"
    );
}

#[tokio::test]
async fn cors_preflight_allows_dev_frontend_origin() {
    let dir = tempdir().expect("tempdir");
    let app = build_app(dir.path().to_path_buf());

    let response = app
        .oneshot(
            Request::builder()
                .method("OPTIONS")
                .uri("/api/annotations")
                .header(ORIGIN, "http://localhost:5173")
                .header(ACCESS_CONTROL_REQUEST_METHOD, "POST")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");

    assert_eq!(
        response.status(),
        StatusCode::OK,
        "expected allowed dev origin preflight to succeed"
    );
    assert_eq!(
        response.headers().get(ACCESS_CONTROL_ALLOW_ORIGIN),
        Some(&"http://localhost:5173".parse().expect("header value")),
        "expected preflight to allow the dev frontend origin"
    );
}

#[tokio::test]
async fn cors_preflight_rejects_unknown_origin() {
    let dir = tempdir().expect("tempdir");
    let app = build_app(dir.path().to_path_buf());

    let response = app
        .oneshot(
            Request::builder()
                .method("OPTIONS")
                .uri("/api/annotations")
                .header(ORIGIN, "https://evil.example")
                .header(ACCESS_CONTROL_REQUEST_METHOD, "POST")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");

    assert_eq!(
        response.status(),
        StatusCode::OK,
        "expected CORS layer to handle preflight even for unknown origins"
    );
    assert!(
        response
            .headers()
            .get(ACCESS_CONTROL_ALLOW_ORIGIN)
            .is_none(),
        "unexpectedly allowed unknown origin: {:?}",
        response.headers().get(ACCESS_CONTROL_ALLOW_ORIGIN)
    );
}
