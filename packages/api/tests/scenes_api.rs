// Интеграционные тесты реестра сцен: unwrap/expect допустимы.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use axum::{
    body::{Body, to_bytes},
    http::{
        Request, StatusCode,
        header::{COOKIE, ORIGIN},
    },
};
use serde_json::{Value, json};
use tempfile::tempdir;
use tower::ServiceExt;

mod common;

fn sample_document(relative_path: &str, object_count: usize) -> Value {
    json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": relative_path,
            "name": relative_path,
            "sourcePointCloud": { "relativePath": relative_path, "format": "pcd" },
            "metadata": { "lengthUnit": "m", "upAxis": "z" }
        },
        "objects": (0..object_count).map(|index| json!({
            "id": format!("cuboid-{index}"),
            "class": { "label": "Объект" },
            "shape": {
                "type": "cuboid",
                "cuboid": {
                    "center": { "x": 0.0, "y": 0.0, "z": 0.0 },
                    "size": { "x": 1.0, "y": 1.0, "z": 1.0 },
                    "rotation": { "type": "euler-xyz-radians", "eulerXyz": { "x": 0.0, "y": 0.0, "z": 0.0 } }
                }
            }
        })).collect::<Vec<_>>()
    })
}

async fn post_document(app: &axum::Router, token: &str, document: &Value) {
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .header(COOKIE, common::session_cookie(token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::from(document.to_string()))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(
        response.status(),
        StatusCode::OK,
        "POST должен успешно сохранить документ"
    );
}

async fn get_scenes(app: &axum::Router, token: &str) -> Vec<Value> {
    let response = app
        .clone()
        .oneshot(
            Request::get("/api/scenes")
                .header(COOKIE, common::session_cookie(token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body");
    serde_json::from_slice(&bytes).expect("json list")
}

#[tokio::test]
async fn get_scenes_returns_empty_list_initially() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    let scenes = get_scenes(&app, &token).await;

    assert!(scenes.is_empty(), "ожидался пустой реестр: {scenes:?}");
}

#[tokio::test]
async fn get_scenes_lists_saved_scenes_with_fields() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    post_document(&app, &token, &sample_document("alpha.pcd", 2)).await;
    post_document(&app, &token, &sample_document("beta.pcd", 3)).await;

    let scenes = get_scenes(&app, &token).await;

    assert_eq!(scenes.len(), 2);
    let alpha = scenes
        .iter()
        .find(|scene| scene["sceneKey"] == "alpha.pcd")
        .expect("alpha");
    assert_eq!(alpha["fileName"], "alpha.pcd");
    assert_eq!(alpha["format"], "pcd");
    assert_eq!(alpha["kind"], "point_cloud");
    assert_eq!(alpha["source"], "local-file");
    assert_eq!(alpha["objectCount"], 2);
    assert!(alpha["id"].is_i64());
    assert!(
        alpha["updatedAt"]
            .as_str()
            .is_some_and(|value| !value.is_empty())
    );
}

#[tokio::test]
async fn delete_scene_removes_scene_and_annotations() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    post_document(&app, &token, &sample_document("gone.pcd", 1)).await;
    let scenes = get_scenes(&app, &token).await;
    let id = scenes[0]["id"].as_i64().expect("id");

    let delete_response = app
        .clone()
        .oneshot(
            Request::delete(format!("/api/scenes/{id}"))
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(delete_response.status(), StatusCode::NO_CONTENT);

    assert!(
        get_scenes(&app, &token).await.is_empty(),
        "сцена должна исчезнуть из реестра"
    );

    let annotations_response = app
        .oneshot(
            Request::get("/api/annotations/gone.pcd")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(
        annotations_response.status(),
        StatusCode::NOT_FOUND,
        "аннотации удалённой сцены должны возвращать 404"
    );
}

#[tokio::test]
async fn delete_unknown_scene_returns_not_found() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    let response = app
        .oneshot(
            Request::delete("/api/scenes/42")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");

    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body");
    let body: Value = serde_json::from_slice(&bytes).expect("json error");
    assert_eq!(body["error"], "Аннотации для сцены не найдены");
}
