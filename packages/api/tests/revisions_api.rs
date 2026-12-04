// Интеграционные тесты истории ревизий: unwrap/expect допустимы.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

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

async fn test_app_with_limit(dir: &tempfile::TempDir, limit: u32) -> axum::Router {
    let url = format!("sqlite:{}", dir.path().join("test.db").display());
    pca_api::build_app(
        &url,
        limit,
        dir.path(),
        None,
        Some(pca_api::OwnerBootstrap {
            username: common::TEST_OWNER_USERNAME.to_string(),
            password: Some(common::TEST_OWNER_PASSWORD.to_string()),
        }),
        None,
        pca_api::api::security::SecurityConfig::default(),
    )
    .await
    .expect("build app")
}

async fn test_app(dir: &tempfile::TempDir) -> axum::Router {
    test_app_with_limit(dir, pca_api::DEFAULT_REVISION_LIMIT).await
}

fn document_with_objects(object_count: usize) -> Value {
    json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": "scene-a.pcd",
            "name": "scene-a.pcd",
            "sourcePointCloud": { "relativePath": "scene-a.pcd", "format": "pcd" },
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
        "POST должен сохранить документ"
    );
}

async fn get_json(app: &axum::Router, token: &str, uri: &str) -> (StatusCode, Value) {
    let response = app
        .clone()
        .oneshot(
            Request::get(uri)
                .header(COOKIE, common::session_cookie(token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    let status = response.status();
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body bytes");
    let body: Value = serde_json::from_slice(&bytes).expect("JSON body");
    (status, body)
}

#[tokio::test]
async fn revisions_are_listed_newest_first_and_fetched_by_number() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let v1 = document_with_objects(0);
    post_document(&app, &token, &v1).await;
    post_document(&app, &token, &document_with_objects(1)).await;
    post_document(&app, &token, &document_with_objects(2)).await;

    let (status, list) = get_json(&app, &token, "/api/annotations/scene-a.pcd/revisions").await;
    assert_eq!(status, StatusCode::OK);
    let revisions = list.as_array().expect("revisions array");
    assert_eq!(revisions.len(), 3);
    assert_eq!(revisions[0]["revision"], 3, "DESC: новейшая первая");
    assert_eq!(revisions[0]["objectCount"], 2);
    assert_eq!(revisions[2]["revision"], 1);
    assert_eq!(revisions[2]["objectCount"], 0);
    assert!(
        revisions[0]["updatedAt"]
            .as_str()
            .is_some_and(|s| !s.is_empty()),
        "updatedAt заполнен"
    );

    let (status, revision_doc) =
        get_json(&app, &token, "/api/annotations/scene-a.pcd/revisions/1").await;
    assert_eq!(status, StatusCode::OK);
    // Сервер проставил export.annotator при сохранении (ADR-020).
    let mut expected_v1 = v1.clone();
    expected_v1["export"] = json!({ "annotator": "owner" });
    assert_eq!(revision_doc, expected_v1, "ревизия 1 — исходный документ");
}

#[tokio::test]
async fn unknown_scene_and_unknown_revision_return_404() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;
    let token = common::login_token(&app).await;

    post_document(&app, &token, &document_with_objects(0)).await;

    let (status, body) = get_json(&app, &token, "/api/annotations/missing.pcd/revisions").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["error"], "Аннотации для сцены не найдены");

    let (status, body) = get_json(&app, &token, "/api/annotations/missing.pcd/revisions/1").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["error"], "Аннотации для сцены не найдены");

    let (status, body) = get_json(&app, &token, "/api/annotations/scene-a.pcd/revisions/99").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["error"], "Ревизия не найдена");
}

#[tokio::test]
async fn revisions_are_pruned_to_configured_limit() {
    let dir = tempdir().expect("tempdir");
    let app = test_app_with_limit(&dir, 2).await;
    let token = common::login_token(&app).await;

    post_document(&app, &token, &document_with_objects(0)).await;
    post_document(&app, &token, &document_with_objects(1)).await;
    post_document(&app, &token, &document_with_objects(2)).await;

    let (status, list) = get_json(&app, &token, "/api/annotations/scene-a.pcd/revisions").await;
    assert_eq!(status, StatusCode::OK);
    let revisions = list.as_array().expect("revisions array");
    assert_eq!(revisions.len(), 2, "limit=2 оставляет две новейшие ревизии");
    assert_eq!(revisions[0]["revision"], 3);
    assert_eq!(revisions[1]["revision"], 2);

    let (status, body) = get_json(&app, &token, "/api/annotations/scene-a.pcd/revisions/1").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["error"], "Ревизия не найдена");
}
