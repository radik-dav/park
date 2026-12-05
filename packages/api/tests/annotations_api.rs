// Интеграционные тесты: unwrap/expect допустимы (workspace-lints запрещают их в прод-коде).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use axum::{
    body::{Body, to_bytes},
    http::{
        Request, StatusCode,
        header::{ACCESS_CONTROL_ALLOW_ORIGIN, ACCESS_CONTROL_REQUEST_METHOD, COOKIE, ORIGIN},
    },
};
use serde_json::{Value, json};
use tempfile::tempdir;
use tower::ServiceExt;

async fn test_app(dir: &tempfile::TempDir) -> axum::Router {
    common::test_app(dir).await
}

/// Приложение + валидная сессионная cookie bootstrap owner.
async fn test_app_authed(dir: &tempfile::TempDir) -> (axum::Router, String) {
    let app = test_app(dir).await;
    let token = common::login_token(&app).await;
    (app, token)
}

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
    let (app, token) = test_app_authed(&dir).await;

    let payload = sample_document("scene-a.pcd");
    // Сервер перезаписывает export.annotator из сессии (ADR-020).
    let mut expected = payload.clone();
    expected["export"] = json!({ "annotator": "owner" });
    // POST-ответ дополнительно несёт sceneStatus (автосброс review, issue #59).
    let mut expected_post = expected.clone();
    expected_post["sceneStatus"] = json!("draft");

    let post_response = app
        .clone()
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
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
        &expected_post,
        "POST /api/annotations should return the saved annotation document",
    );

    let get_response = app
        .oneshot(
            Request::get("/api/annotations/scene-a.pcd")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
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
        &expected,
        "GET /api/annotations/:scene_id should return the stored annotation document",
    );
}

#[tokio::test]
async fn post_without_relative_path_returns_bad_request() {
    let dir = tempdir().expect("tempdir");
    let (app, token) = test_app_authed(&dir).await;

    // Ветка uri схемно-валидна: документ проходит валидацию и падает на извлечении scene_id.
    let payload = json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": "broken",
            "sourcePointCloud": { "uri": "s3://bucket/scene-a.pcd", "format": "pcd" }
        },
        "objects": []
    });

    let response = app
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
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
            "error": "Отсутствует scene.sourcePointCloud.relativePath или scene.sourceImage.relativePath",
        }),
        "POST /api/annotations should return validation error payload",
    );
}

#[tokio::test]
async fn get_unknown_scene_returns_not_found() {
    let dir = tempdir().expect("tempdir");
    let (app, token) = test_app_authed(&dir).await;

    let response = app
        .oneshot(
            Request::get("/api/annotations/missing.pcd")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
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
    let (app, token) = test_app_authed(&dir).await;

    let response = app
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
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
    let (app, token) = test_app_authed(&dir).await;
    let payload = sample_document("scene-a.pcd");

    let response = app
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "text/plain")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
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
    struct FailingRepository;

    #[async_trait::async_trait]
    impl pca_api::application::repository::AnnotationRepository for FailingRepository {
        async fn save(
            &self,
            _document: &Value,
            _actor_id: Option<i64>,
        ) -> Result<Value, pca_api::application::repository::RepositoryError> {
            Err(
                pca_api::application::repository::RepositoryError::Serialize(
                    serde_json::from_str::<i32>("\"строка вместо числа\"").unwrap_err(),
                ),
            )
        }

        async fn load(
            &self,
            _scene_key: &str,
        ) -> Result<Value, pca_api::application::repository::RepositoryError> {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn list_scenes(
            &self,
        ) -> Result<
            Vec<pca_api::domain::scene::SceneSummary>,
            pca_api::application::repository::RepositoryError,
        > {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn delete_scene(
            &self,
            _id: i64,
        ) -> Result<Option<String>, pca_api::application::repository::RepositoryError> {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn save_scene_cloud(
            &self,
            _scene_key: &str,
            _file_name: &str,
            _format: &str,
            _cloud_path: &str,
            _hf_revision: &str,
        ) -> Result<
            pca_api::domain::scene::SceneSummary,
            pca_api::application::repository::RepositoryError,
        > {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn find_scene_by_key(
            &self,
            _scene_key: &str,
        ) -> Result<
            Option<pca_api::domain::scene::SceneSummary>,
            pca_api::application::repository::RepositoryError,
        > {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn scene_cloud_path(
            &self,
            _id: i64,
        ) -> Result<Option<String>, pca_api::application::repository::RepositoryError> {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn list_revisions(
            &self,
            _scene_key: &str,
        ) -> Result<
            Vec<pca_api::domain::scene::RevisionSummary>,
            pca_api::application::repository::RepositoryError,
        > {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn load_revision(
            &self,
            _scene_key: &str,
            _revision: i64,
        ) -> Result<Value, pca_api::application::repository::RepositoryError> {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn list_classes(
            &self,
        ) -> Result<
            Vec<pca_api::domain::class_definition::ClassDefinition>,
            pca_api::application::repository::RepositoryError,
        > {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn create_class(
            &self,
            _class: &pca_api::domain::class_definition::ClassDefinition,
        ) -> Result<(), pca_api::application::repository::RepositoryError> {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn update_class(
            &self,
            _id: &str,
            _label: &str,
            _color: &str,
        ) -> Result<(), pca_api::application::repository::RepositoryError> {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn delete_class(
            &self,
            _id: &str,
        ) -> Result<(), pca_api::application::repository::RepositoryError> {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn scene_status(
            &self,
            _scene_id: i64,
        ) -> Result<
            pca_api::domain::review::SceneStatus,
            pca_api::application::repository::RepositoryError,
        > {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn transition_scene_status(
            &self,
            _scene_id: i64,
            _to: pca_api::domain::review::SceneStatus,
            _actor_id: i64,
            _comment: Option<String>,
        ) -> Result<
            pca_api::domain::review::ReviewEvent,
            pca_api::application::repository::RepositoryError,
        > {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn list_review_events(
            &self,
            _scene_id: i64,
        ) -> Result<
            Vec<pca_api::domain::review::ReviewEvent>,
            pca_api::application::repository::RepositoryError,
        > {
            unreachable!("в этом тесте вызывается только save")
        }
    }

    #[async_trait::async_trait]
    impl pca_api::application::auth::AuthRepository for FailingRepository {
        async fn count_users(&self) -> Result<i64, pca_api::application::auth::AuthError> {
            unreachable!("в этом тесте вызывается только find_session")
        }

        async fn create_user(
            &self,
            _username: &str,
            _password_hash: Option<&str>,
            _role: pca_api::domain::user::Role,
        ) -> Result<pca_api::domain::user::User, pca_api::application::auth::AuthError> {
            unreachable!("в этом тесте вызывается только find_session")
        }

        async fn find_user_with_hash(
            &self,
            _username: &str,
        ) -> Result<
            Option<(pca_api::domain::user::User, Option<String>)>,
            pca_api::application::auth::AuthError,
        > {
            unreachable!("в этом тесте вызывается только find_session")
        }

        async fn insert_session(
            &self,
            _token_sha256: &str,
            _user_id: i64,
            _expires_at: &str,
        ) -> Result<(), pca_api::application::auth::AuthError> {
            unreachable!("в этом тесте вызывается только find_session")
        }

        async fn find_session(
            &self,
            _token_sha256: &str,
        ) -> Result<Option<pca_api::domain::user::User>, pca_api::application::auth::AuthError>
        {
            Ok(Some(pca_api::domain::user::User {
                id: 1,
                username: "owner".to_string(),
                role: pca_api::domain::user::Role::Owner,
            }))
        }

        async fn delete_session(
            &self,
            _token_sha256: &str,
        ) -> Result<(), pca_api::application::auth::AuthError> {
            unreachable!("в этом тесте вызывается только find_session")
        }

        async fn list_users(
            &self,
        ) -> Result<Vec<pca_api::domain::user::User>, pca_api::application::auth::AuthError>
        {
            unreachable!("в этом тесте вызывается только find_session")
        }
    }

    let dir = tempdir().expect("tempdir");
    let repo: std::sync::Arc<dyn pca_api::application::repository::AnnotationRepository> =
        std::sync::Arc::new(FailingRepository);
    // Auth-заглушка: любой токен авторизует фиксированного owner (issue #58).
    let auth: std::sync::Arc<dyn pca_api::application::auth::AuthRepository> =
        std::sync::Arc::new(FailingRepository);
    let cloud_store = std::sync::Arc::new(pca_api::infrastructure::cloud_store::CloudStore::new(
        dir.path().join("clouds"),
    ));
    let hf_client: std::sync::Arc<dyn pca_api::infrastructure::huggingface::HuggingFaceClient> =
        std::sync::Arc::new(pca_api::infrastructure::huggingface::HuggingFaceApiClient::new(None));
    let state = pca_api::AppState {
        repo: std::sync::Arc::clone(&repo),
        auth,
        huggingface: std::sync::Arc::new(
            pca_api::application::huggingface::HuggingFaceService::new(
                hf_client,
                repo,
                (*cloud_store).clone(),
            ),
        ),
        cloud_store,
        security: pca_api::api::security::SecurityConfig::default(),
    };
    let app = pca_api::api::router(state);
    let payload = sample_document("scene-a.pcd");

    let response = app
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .header(COOKIE, common::session_cookie("stub-token"))
                .header(ORIGIN, common::TEST_ORIGIN)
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
        !body.contains("строка вместо числа"),
        "response body should not leak internal error details: {body}"
    );
}

#[tokio::test]
async fn post_twice_increments_revision() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;
    let token = common::login_token(&app).await;
    let payload = sample_document("scene-a.pcd");

    for attempt in 1..=2 {
        let response = app
            .clone()
            .oneshot(
                Request::post("/api/annotations")
                    .header("content-type", "application/json")
                    .header(COOKIE, common::session_cookie(&token))
                    .header(ORIGIN, common::TEST_ORIGIN)
                    .body(Body::from(payload.to_string()))
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(
            response.status(),
            StatusCode::OK,
            "attempt {attempt}: expected POST to succeed"
        );
    }

    let response = app
        .oneshot(
            Request::get("/api/annotations/scene-a.pcd/revisions")
                .header(COOKIE, common::session_cookie(&token))
                .body(Body::empty())
                .expect("revisions request"),
        )
        .await
        .expect("revisions response");
    assert_eq!(response.status(), StatusCode::OK);
    let body = response_body_text(response).await;
    let revisions: Value = serde_json::from_str(&body).expect("revisions JSON");
    assert_eq!(revisions.as_array().expect("revisions array").len(), 2);
    assert_eq!(
        revisions[0]["revision"], 2,
        "каждый POST инкрементирует revision"
    );
}

#[tokio::test]
async fn cors_preflight_allows_dev_frontend_origin() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;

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
    let app = test_app(&dir).await;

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

#[tokio::test]
async fn post_schema_invalid_document_returns_unprocessable_entity() {
    let dir = tempdir().expect("tempdir");
    let (app, token) = test_app_authed(&dir).await;

    // shape без обязательного cuboid — JSON валиден, схема нарушена.
    let payload = json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": "scene-a.pcd",
            "sourcePointCloud": { "relativePath": "scene-a.pcd", "format": "pcd" }
        },
        "objects": [
            { "id": "obj-1", "class": { "label": "Объект" }, "shape": { "type": "cuboid" } }
        ]
    });

    let response = app
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::from(payload.to_string()))
                .expect("request"),
        )
        .await
        .expect("response");

    let status = response.status();
    let body = response_body_text(response).await;

    assert_eq!(
        status,
        StatusCode::UNPROCESSABLE_ENTITY,
        "expected schema-invalid document to return 422, got {status} with body: {body}"
    );

    let parsed: Value = serde_json::from_str(&body).expect("error payload is JSON");
    let message = parsed["error"].as_str().expect("error message is string");
    assert!(
        message.starts_with("Документ не соответствует схеме аннотаций ("),
        "русский заголовок со счётчиком: {message}"
    );
    assert!(
        message.contains("/objects/0/shape"),
        "перечень содержит путь нарушения: {message}"
    );
    assert!(
        message.contains("cuboid"),
        "перечень содержит причину: {message}"
    );
}

#[tokio::test]
async fn post_example_v1_annotation_document_roundtrips() {
    let dir = tempdir().expect("tempdir");
    let (app, token) = test_app_authed(&dir).await;

    let mut payload: Value =
        serde_json::from_str(include_str!("../../../examples/annotation-v1.json"))
            .expect("example doc parses");
    // HTTP-маршрут принимает один path-сегмент, поэтому для roundtrip используем плоский ключ.
    payload["scene"]["sourcePointCloud"]["relativePath"] = json!("scan.ply");
    let scene_key = payload["scene"]["sourcePointCloud"]["relativePath"]
        .as_str()
        .expect("point cloud relativePath")
        .to_string();
    // Сервер перезаписывает export.annotator из сессии (ADR-020).
    let mut expected = payload.clone();
    expected["export"]["annotator"] = json!("owner");
    // POST-ответ дополнительно несёт sceneStatus (автосброс review, issue #59).
    let mut expected_post = expected.clone();
    expected_post["sceneStatus"] = json!("draft");

    let post_response = app
        .clone()
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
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
        "example document must pass schema validation, got {post_status} with body: {post_body}"
    );
    assert_json_body(
        &post_body,
        &expected_post,
        "POST should echo the saved example document and sceneStatus",
    );

    let get_response = app
        .oneshot(
            Request::get(format!("/api/annotations/{scene_key}"))
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    let get_status = get_response.status();
    let get_body = response_body_text(get_response).await;
    assert_eq!(get_status, StatusCode::OK, "{get_body}");
    assert_json_body(
        &get_body,
        &expected,
        "GET should return the complete stored v1 document without POST-only fields",
    );
}

#[tokio::test]
async fn post_v2_image_document_roundtrips_and_lists_image_kind() {
    let dir = tempdir().expect("tempdir");
    let (app, token) = test_app_authed(&dir).await;
    let mut payload: Value =
        serde_json::from_str(include_str!("../../../examples/annotation-v2.json"))
            .expect("v2 example doc parses");
    // HTTP-маршрут принимает один path-сегмент, поэтому для roundtrip используем плоский ключ.
    payload["scene"]["sourceImage"]["relativePath"] = json!("street-001.jpg");
    let scene_key = payload["scene"]["sourceImage"]["relativePath"]
        .as_str()
        .expect("image relativePath")
        .to_string();
    let mut expected = payload.clone();
    expected["export"]["annotator"] = json!("owner");
    let mut expected_post = expected.clone();
    expected_post["sceneStatus"] = json!("draft");

    let post_response = app
        .clone()
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::from(payload.to_string()))
                .expect("request"),
        )
        .await
        .expect("response");
    let post_status = post_response.status();
    let post_body = response_body_text(post_response).await;
    assert_eq!(post_status, StatusCode::OK, "{post_body}");
    assert_json_body(
        &post_body,
        &expected_post,
        "POST should return the complete v2 document and sceneStatus",
    );

    let get_response = app
        .clone()
        .oneshot(
            Request::get(format!("/api/annotations/{scene_key}"))
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    let get_status = get_response.status();
    let get_body = response_body_text(get_response).await;
    assert_eq!(get_status, StatusCode::OK, "{get_body}");
    assert_json_body(
        &get_body,
        &expected,
        "GET should return the complete stored v2 document without POST-only fields",
    );

    let scenes_response = app
        .oneshot(
            Request::get("/api/scenes")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(scenes_response.status(), StatusCode::OK);
    let scenes_body = response_body_text(scenes_response).await;
    let scenes: Value = serde_json::from_str(&scenes_body).expect("scenes JSON");
    assert_eq!(scenes[0]["sceneKey"], scene_key);
    assert_eq!(scenes[0]["kind"], "image");
    assert_eq!(scenes[0]["format"], "jpg");
    assert_eq!(scenes[0]["objectCount"], 4);
}

#[tokio::test]
async fn post_v2_invalid_geometry_returns_unprocessable_entity() {
    let dir = tempdir().expect("tempdir");
    let (app, token) = test_app_authed(&dir).await;
    let mut payload: Value =
        serde_json::from_str(include_str!("../../../examples/annotation-v2.json"))
            .expect("v2 example doc parses");
    payload["objects"][1]["shape"]["polygon"]["points"] = json!([
        { "x": 0.0, "y": 0.0 },
        { "x": 1.0, "y": 1.0 }
    ]);

    let response = app
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::from(payload.to_string()))
                .expect("request"),
        )
        .await
        .expect("response");

    let status = response.status();
    let body = response_body_text(response).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{body}");
    assert!(body.contains("/objects/1/shape"), "{body}");
}

#[tokio::test]
async fn post_v2_mixed_geometry_returns_unprocessable_entity() {
    let dir = tempdir().expect("tempdir");
    let (app, token) = test_app_authed(&dir).await;
    let mut payload: Value =
        serde_json::from_str(include_str!("../../../examples/annotation-v2.json"))
            .expect("v2 example doc parses");
    payload["objects"][0]["shape"]["polygon"] = json!({
        "points": [
            { "x": 0.0, "y": 0.0 },
            { "x": 1.0, "y": 0.0 },
            { "x": 1.0, "y": 1.0 }
        ]
    });

    let response = app
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::from(payload.to_string()))
                .expect("request"),
        )
        .await
        .expect("response");

    let status = response.status();
    let body = response_body_text(response).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{body}");
    assert!(body.contains("/objects/0/shape"), "{body}");
}

#[tokio::test]
async fn post_unknown_format_version_returns_unprocessable_entity() {
    let dir = tempdir().expect("tempdir");
    let (app, token) = test_app_authed(&dir).await;
    let mut payload = sample_document("scene-a.pcd");
    payload["formatVersion"] = json!("3.0.0");

    let response = app
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .header(COOKIE, common::session_cookie(&token))
                .header(ORIGIN, common::TEST_ORIGIN)
                .body(Body::from(payload.to_string()))
                .expect("request"),
        )
        .await
        .expect("response");

    let status = response.status();
    let body = response_body_text(response).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{body}");
    assert!(body.contains("Неподдерживаемая версия формата"), "{body}");
}
