// Интеграционные тесты review workflow (issue #59): unwrap/expect допустимы.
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

/// Сохраняет сцену и возвращает её id из реестра.
async fn create_scene(app: &axum::Router, token: &str, scene_key: &str) -> i64 {
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .header(AUTHORIZATION, common::bearer(token))
                .body(Body::from(sample_document(scene_key).to_string()))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    let body = body_json(response).await;
    assert_eq!(body["sceneStatus"], "draft", "новая сцена — draft");

    let response = app
        .clone()
        .oneshot(
            Request::get("/api/scenes")
                .header(AUTHORIZATION, common::bearer(token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    let scenes = body_json(response).await;
    scenes
        .as_array()
        .expect("scenes")
        .iter()
        .find(|scene| scene["sceneKey"] == scene_key)
        .expect("scene")["id"]
        .as_i64()
        .expect("id")
}

async fn set_status(
    app: &axum::Router,
    token: &str,
    scene_id: i64,
    to: &str,
    comment: Option<&str>,
) -> (StatusCode, Value) {
    let response = app
        .clone()
        .oneshot(
            Request::post(format!("/api/scenes/{scene_id}/status"))
                .header("content-type", "application/json")
                .header(AUTHORIZATION, common::bearer(token))
                .body(Body::from(
                    json!({ "to": to, "comment": comment }).to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    let status = response.status();
    (status, body_json(response).await)
}

async fn list_events(app: &axum::Router, token: &str, scene_id: i64) -> Vec<Value> {
    let response = app
        .clone()
        .oneshot(
            Request::get(format!("/api/scenes/{scene_id}/review-events"))
                .header(AUTHORIZATION, common::bearer(token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    body_json(response).await["events"]
        .as_array()
        .expect("events")
        .clone()
}

async fn create_annotator_token(app: &axum::Router, owner_token: &str) -> String {
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/users")
                .header("content-type", "application/json")
                .header(AUTHORIZATION, common::bearer(owner_token))
                .body(Body::from(
                    json!({ "username": "ann", "password": "ann-password", "role": "annotator" })
                        .to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);

    let response = app
        .clone()
        .oneshot(
            Request::post("/api/auth/login")
                .header("content-type", "application/json")
                .body(Body::from(
                    json!({ "username": "ann", "password": "ann-password" }).to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    body_json(response).await["token"]
        .as_str()
        .expect("token")
        .to_string()
}

#[tokio::test]
async fn full_cycle_draft_to_approved_with_history() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;
    let scene_id = create_scene(&app, &token, "cycle.pcd").await;

    let (status, body) = set_status(&app, &token, scene_id, "in_review", None).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(body["status"], "in_review");
    assert_eq!(body["event"]["fromStatus"], "draft");
    assert_eq!(body["event"]["actor"]["username"], "owner");
    assert_eq!(body["event"]["auto"], false);

    let (status, _body) = set_status(&app, &token, scene_id, "approved", None).await;
    assert_eq!(status, StatusCode::CREATED);

    let events = list_events(&app, &token, scene_id).await;
    assert_eq!(events.len(), 2);
    assert_eq!(events[0]["toStatus"], "approved", "новые сверху");
    assert_eq!(events[1]["toStatus"], "in_review");
}

#[tokio::test]
async fn annotator_can_submit_but_not_approve() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let owner_token = common::login_token(&app).await;
    let annotator_token = create_annotator_token(&app, &owner_token).await;
    let scene_id = create_scene(&app, &annotator_token, "ann.pcd").await;

    // annotator отправляет на ревью.
    let (status, _body) = set_status(&app, &annotator_token, scene_id, "in_review", None).await;
    assert_eq!(status, StatusCode::CREATED);

    // ...но аппрувить не может.
    let (status, body) = set_status(&app, &annotator_token, scene_id, "approved", None).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body["error"], "Только owner может менять этот статус");
}

#[tokio::test]
async fn reject_requires_comment_and_returns_to_draft() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;
    let scene_id = create_scene(&app, &token, "reject.pcd").await;
    set_status(&app, &token, scene_id, "in_review", None).await;

    let (status, body) = set_status(&app, &token, scene_id, "draft", None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["error"], "При отклонении комментарий обязателен");

    // Пустой/пробельный комментарий тоже не считается.
    let (status, _body) = set_status(&app, &token, scene_id, "draft", Some("   ")).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, body) = set_status(&app, &token, scene_id, "draft", Some("переделай")).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(body["event"]["comment"], "переделай");
}

#[tokio::test]
async fn owner_can_reopen_approved_and_approve_directly() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;
    let scene_id = create_scene(&app, &token, "reopen.pcd").await;

    // Прямой аппрув draft → approved для owner (одиночная работа).
    let (status, _body) = set_status(&app, &token, scene_id, "approved", None).await;
    assert_eq!(status, StatusCode::CREATED);

    // Переоткрытие approved → draft.
    let (status, _body) = set_status(&app, &token, scene_id, "draft", None).await;
    assert_eq!(status, StatusCode::CREATED);
}

#[tokio::test]
async fn invalid_transitions_return_422() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;
    let scene_id = create_scene(&app, &token, "invalid.pcd").await;

    // draft → draft — переход «в себя».
    let (status, body) = set_status(&app, &token, scene_id, "draft", None).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["error"], "Недопустимый переход статуса сцены");

    // approved → in_review запрещён графом.
    set_status(&app, &token, scene_id, "approved", None).await;
    let (status, _body) = set_status(&app, &token, scene_id, "in_review", None).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn status_endpoints_require_auth_and_existing_scene() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;
    let scene_id = create_scene(&app, &token, "auth.pcd").await;

    // Без токена — 401.
    let response = app
        .clone()
        .oneshot(
            Request::post(format!("/api/scenes/{scene_id}/status"))
                .header("content-type", "application/json")
                .body(Body::from(json!({ "to": "in_review" }).to_string()))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);

    // Несуществующая сцена — 404 (и для истории).
    let (status, _body) = set_status(&app, &token, 4242, "in_review", None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let response = app
        .clone()
        .oneshot(
            Request::get("/api/scenes/4242/review-events")
                .header(AUTHORIZATION, common::bearer(&token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::NOT_FOUND);

    // Невалидный статус — 400.
    let (status, _body) = set_status(&app, &token, scene_id, "garbage", None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn saving_annotations_auto_resets_review_status() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;
    let scene_id = create_scene(&app, &token, "auto.pcd").await;
    set_status(&app, &token, scene_id, "approved", None).await;

    // Правка approved-сцены: ответ несёт sceneStatus=draft, событие — системное.
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .header(AUTHORIZATION, common::bearer(&token))
                .body(Body::from(sample_document("auto.pcd").to_string()))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    let body = body_json(response).await;
    assert_eq!(body["sceneStatus"], "draft");

    let events = list_events(&app, &token, scene_id).await;
    assert_eq!(events.len(), 2);
    assert_eq!(events[0]["auto"], true, "автосброс — системное событие");
    assert_eq!(events[0]["fromStatus"], "approved");
    assert_eq!(events[0]["toStatus"], "draft");
    assert_eq!(events[0]["actor"]["username"], "owner");
    assert_eq!(events[1]["toStatus"], "approved");
}
