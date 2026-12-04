// Интеграционные тесты HuggingFace-импорта: unwrap/expect допустимы.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use axum::{
    body::{Body, to_bytes},
    http::{
        Request, StatusCode,
        header::{COOKIE, ORIGIN},
    },
};
use bytes::Bytes;
use futures_util::stream::BoxStream;
use pca_api::application::auth::AuthRepository;
use pca_api::application::huggingface::{HuggingFaceService, MAX_CLOUD_FILE_SIZE_BYTES};
use pca_api::application::repository::{AnnotationRepository, async_trait};
use pca_api::domain::huggingface::{HfDatasetSummary, HfTreeEntry};
use pca_api::infrastructure::cloud_store::CloudStore;
use pca_api::infrastructure::huggingface::{
    HuggingFaceApiClient, HuggingFaceClient, HuggingFaceError,
};
use pca_api::infrastructure::sqlite::SqliteAnnotationRepository;
use serde_json::{Value, json};
use tempfile::tempdir;
use tower::ServiceExt;

mod common;

struct MockClient {
    downloads: AtomicUsize,
}

#[async_trait]
impl HuggingFaceClient for MockClient {
    async fn search_datasets(
        &self,
        _query: &str,
        _limit: u32,
    ) -> Result<Vec<HfDatasetSummary>, HuggingFaceError> {
        Ok(vec![HfDatasetSummary {
            id: "acme/scans".to_string(),
            author: Some("acme".to_string()),
            downloads: 7,
            tags: vec!["lidar".to_string()],
            last_modified: None,
        }])
    }

    async fn list_files(
        &self,
        _owner: &str,
        _dataset: &str,
        _path: &str,
    ) -> Result<Vec<HfTreeEntry>, HuggingFaceError> {
        Ok(vec![
            HfTreeEntry {
                path: "data/scene.pcd".to_string(),
                entry_type: "file".to_string(),
                size: Some(100),
                importable: true,
            },
            HfTreeEntry {
                path: "data/big.pcd".to_string(),
                entry_type: "file".to_string(),
                size: Some(MAX_CLOUD_FILE_SIZE_BYTES + 1),
                importable: true,
            },
        ])
    }

    async fn current_revision(
        &self,
        _owner: &str,
        _dataset: &str,
    ) -> Result<String, HuggingFaceError> {
        Ok("sha1".to_string())
    }

    async fn download_file_streaming(
        &self,
        _owner: &str,
        _dataset: &str,
        _revision: &str,
        _path: &str,
    ) -> Result<BoxStream<'static, Result<Bytes, HuggingFaceError>>, HuggingFaceError> {
        self.downloads.fetch_add(1, Ordering::SeqCst);
        Ok(Box::pin(futures_util::stream::iter(vec![
            Ok(Bytes::from_static(b"poi")),
            Ok(Bytes::from_static(b"nts")),
        ])))
    }
}

async fn test_app(dir: &tempfile::TempDir) -> (axum::Router, Arc<MockClient>) {
    let url = format!("sqlite:{}", dir.path().join("test.db").display());
    let sqlite = Arc::new(
        SqliteAnnotationRepository::connect(&url, pca_api::DEFAULT_REVISION_LIMIT)
            .await
            .expect("connect"),
    );
    let repo: Arc<dyn AnnotationRepository> = sqlite.clone();
    let auth: Arc<dyn AuthRepository> = sqlite;
    common::seed_owner(&auth).await;
    let store = CloudStore::new(dir.path().join("clouds"));
    let client = Arc::new(MockClient {
        downloads: AtomicUsize::new(0),
    });
    let service = HuggingFaceService::new(client.clone(), Arc::clone(&repo), store.clone());
    let state = pca_api::AppState {
        repo,
        auth,
        huggingface: Arc::new(service),
        cloud_store: Arc::new(store),
        security: pca_api::api::security::SecurityConfig::default(),
    };
    (pca_api::api::router(state), client)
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
        .expect("body");
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn post_download(app: &axum::Router, token: &str, path: &str) -> (StatusCode, Value) {
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/huggingface/download")
                .header("content-type", "application/json")
                .header(COOKIE, common::session_cookie(token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::from(
                    json!({ "owner": "acme", "dataset": "scans", "path": path }).to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    let status = response.status();
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body");
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

#[tokio::test]
async fn search_and_tree_are_proxied() {
    let dir = tempdir().expect("tempdir");
    let (app, _client) = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (status, body) = get_json(&app, &token, "/api/huggingface/search?q=lidar&limit=5").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body[0]["id"], "acme/scans");
    assert_eq!(body[0]["downloads"], 7);

    let (status, body) = get_json(
        &app,
        &token,
        "/api/huggingface/datasets/acme/scans/tree?path=data",
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body[0]["path"], "data/scene.pcd");
    assert_eq!(body[0]["importable"], true);
}

#[tokio::test]
async fn download_registers_scene_and_cloud_endpoint_serves_bytes() {
    let dir = tempdir().expect("tempdir");
    let (app, _client) = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (status, summary) = post_download(&app, &token, "data/scene.pcd").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(summary["source"], "huggingface");
    assert_eq!(summary["sceneKey"], "huggingface/acme/scans/data/scene.pcd");
    let scene_id = summary["id"].as_i64().expect("id");

    let (status, scenes) = get_json(&app, &token, "/api/scenes").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(scenes.as_array().expect("array").len(), 1);

    let response = app
        .clone()
        .oneshot(
            Request::get(format!("/api/scenes/{scene_id}/cloud"))
                .header(COOKIE, common::session_cookie(&token))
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
    assert_eq!(&bytes[..], b"points");
}

#[tokio::test]
async fn repeated_download_is_idempotent() {
    let dir = tempdir().expect("tempdir");
    let (app, client) = test_app(&dir).await;
    let token = common::login_token(&app).await;

    post_download(&app, &token, "data/scene.pcd").await;
    let (status, _body) = post_download(&app, &token, "data/scene.pcd").await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(client.downloads.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn invalid_extension_oversized_and_missing_map_to_422_413_404() {
    let dir = tempdir().expect("tempdir");
    let (app, _client) = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (status, body) = post_download(&app, &token, "README.md").await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(body["error"].as_str().expect("error").contains("формат"));

    let (status, body) = post_download(&app, &token, "data/big.pcd").await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    assert!(body["error"].as_str().expect("error").contains("лимит"));

    let (status, _body) = post_download(&app, &token, "data/missing.pcd").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn delete_scene_removes_cached_cloud_file() {
    let dir = tempdir().expect("tempdir");
    let (app, _client) = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (_status, summary) = post_download(&app, &token, "data/scene.pcd").await;
    let scene_id = summary["id"].as_i64().expect("id");
    let cached = dir.path().join("clouds/acme/scans/data/scene.pcd");
    assert!(cached.exists());

    let response = app
        .clone()
        .oneshot(
            Request::delete(format!("/api/scenes/{scene_id}"))
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    assert!(!cached.exists(), "файл кеша удалён вместе со сценой");

    let (status, _body) = get_json(&app, &token, &format!("/api/scenes/{scene_id}/cloud")).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn upstream_errors_do_not_leak_hf_token() {
    let server = wiremock::MockServer::start().await;
    wiremock::Mock::given(wiremock::matchers::method("GET"))
        .respond_with(wiremock::ResponseTemplate::new(500).set_body_string("secret-token leaked"))
        .mount(&server)
        .await;

    let dir = tempdir().expect("tempdir");
    let url = format!("sqlite:{}", dir.path().join("test.db").display());
    let sqlite = Arc::new(
        SqliteAnnotationRepository::connect(&url, pca_api::DEFAULT_REVISION_LIMIT)
            .await
            .expect("connect"),
    );
    let repo: Arc<dyn AnnotationRepository> = sqlite.clone();
    let auth: Arc<dyn AuthRepository> = sqlite;
    common::seed_owner(&auth).await;
    let store = CloudStore::new(dir.path().join("clouds"));
    let client: Arc<dyn HuggingFaceClient> = Arc::new(HuggingFaceApiClient::with_base_url(
        server.uri(),
        Some("secret-token".to_string()),
    ));
    let service = HuggingFaceService::new(client, Arc::clone(&repo), store.clone());
    let state = pca_api::AppState {
        repo,
        auth,
        huggingface: Arc::new(service),
        cloud_store: Arc::new(store),
        security: pca_api::api::security::SecurityConfig::default(),
    };
    let app = pca_api::api::router(state);
    let token = common::login_token(&app).await;

    let (status, body) = get_json(&app, &token, "/api/huggingface/search?q=lidar").await;

    assert_eq!(status, StatusCode::BAD_GATEWAY);
    let payload = body.to_string();
    assert!(
        !payload.contains("secret-token"),
        "токен не должен попадать в ответы API: {payload}"
    );
}

async fn post_import(
    app: &axum::Router,
    token: &str,
    paths: Vec<&str>,
) -> (StatusCode, Vec<Value>) {
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/huggingface/import")
                .header("content-type", "application/json")
                .header(COOKIE, common::session_cookie(token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::from(
                    json!({ "owner": "acme", "dataset": "scans", "paths": paths }).to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    let status = response.status();
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body");
    let text = String::from_utf8(bytes.to_vec()).expect("utf8");
    let events = text
        .lines()
        .filter_map(|line| line.strip_prefix("data: "))
        .filter(|data| *data != "keep-alive")
        .map(|data| serde_json::from_str::<Value>(data).expect("event json"))
        .collect();
    (status, events)
}

#[tokio::test]
async fn import_streams_sse_events_in_spec_format() {
    let dir = tempdir().expect("tempdir");
    let (app, _client) = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (status, events) = post_import(&app, &token, vec!["data/scene.pcd"]).await;

    assert_eq!(status, StatusCode::OK);
    let types: Vec<&str> = events
        .iter()
        .map(|event| event["type"].as_str().expect("type"))
        .collect();
    assert_eq!(
        types,
        vec![
            "file_started",
            "file_progress",
            "file_progress",
            "file_completed",
            "import_done"
        ]
    );
    assert_eq!(events[0]["filename"], "data/scene.pcd");
    assert_eq!(events[0]["size"], 100);
    assert_eq!(events[1]["bytes"], 3);
    assert_eq!(events[2]["bytes"], 6);
    assert!(events[3]["sceneId"].is_i64());
    assert_eq!(events[4]["total"], 1);

    let cached = dir.path().join("clouds/acme/scans/data/scene.pcd");
    assert_eq!(
        tokio::fs::read(&cached).await.expect("cached"),
        b"points",
        "чанки собраны в файл"
    );
}

#[tokio::test]
async fn import_empty_paths_is_400() {
    let dir = tempdir().expect("tempdir");
    let (app, _client) = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let response = app
        .clone()
        .oneshot(
            Request::post("/api/huggingface/import")
                .header("content-type", "application/json")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::from(
                    json!({ "owner": "acme", "dataset": "scans", "paths": [] }).to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");

    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn import_file_error_does_not_stop_others() {
    let dir = tempdir().expect("tempdir");
    let (app, _client) = test_app(&dir).await;
    let token = common::login_token(&app).await;

    let (status, events) =
        post_import(&app, &token, vec!["data/missing.pcd", "data/scene.pcd"]).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(events[0]["type"], "error");
    assert_eq!(events[0]["filename"], "data/missing.pcd");
    assert!(
        events
            .iter()
            .any(|event| event["type"] == "file_completed"
                && event["filename"] == "data/scene.pcd"),
        "второй файл импортирован: {events:?}"
    );
    assert_eq!(events.last().expect("done")["total"], 1);
}

#[tokio::test]
async fn import_cached_file_skips_progress_events() {
    let dir = tempdir().expect("tempdir");
    let (app, client) = test_app(&dir).await;
    let token = common::login_token(&app).await;
    post_import(&app, &token, vec!["data/scene.pcd"]).await;

    let (status, events) = post_import(&app, &token, vec!["data/scene.pcd"]).await;

    assert_eq!(status, StatusCode::OK);
    let types: Vec<&str> = events
        .iter()
        .map(|event| event["type"].as_str().expect("type"))
        .collect();
    assert_eq!(types, vec!["file_started", "file_completed", "import_done"]);
    assert_eq!(
        client.downloads.load(Ordering::SeqCst),
        1,
        "кеш-хит не качает файл повторно"
    );
}
